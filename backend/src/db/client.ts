import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';

const DATA_DIR = process.env.ACTUAL_DATA_DIR || path.join(process.cwd(), '.actual-data');

let dbPathCache: string | null = null;
let _db: Database.Database | null = null;

// Resolve SQLite Database Path optimally
export function getDbPath(): string {
  if (dbPathCache && fs.existsSync(dbPathCache)) {
    return dbPathCache;
  }

  const t0 = performance.now();

  if (!fs.existsSync(DATA_DIR)) {
    throw new Error(`Data directory ${DATA_DIR} does not exist. Please run sync first.`);
  }

  const syncId = process.env.ACTUAL_SYNC_ID;
  let foundPath: string | null = null;

  // Actual Budget data structure: db.sqlite is either at DATA_DIR/db.sqlite (legacy)
  // or in DATA_DIR/<budget-id>/db.sqlite.
  // We perform a shallow scan and match against metadata.json's groupId to guarantee correctness
  // without recursively scanning huge backup directories.
  
  const files = fs.readdirSync(DATA_DIR);
  for (const file of files) {
    if (file === 'budget-backup') continue;
    
    const fullDir = path.join(DATA_DIR, file);
    if (fs.statSync(fullDir).isDirectory()) {
      const potentialDb = path.join(fullDir, 'db.sqlite');
      const metadataPath = path.join(fullDir, 'metadata.json');
      
      if (fs.existsSync(potentialDb)) {
        if (syncId && fs.existsSync(metadataPath)) {
          try {
            const meta = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
            if (meta.groupId === syncId) {
              foundPath = potentialDb;
              break;
            }
          } catch {
            // Ignore invalid metadata
          }
        } else if (!syncId) {
          // Fallback if no syncId configured
          foundPath = potentialDb;
          break;
        }
      }
    }
  }

  // Fallback to legacy root db.sqlite if no syncId-matched folder was found
  if (!foundPath && fs.existsSync(path.join(DATA_DIR, 'db.sqlite'))) {
    foundPath = path.join(DATA_DIR, 'db.sqlite');
  }

  const t1 = performance.now();
  console.log(`[getDbPath] Resolved DB path in ${(t1 - t0).toFixed(2)}ms`);

  if (!foundPath) {
    throw new Error('Local Actual database (db.sqlite) not found in data directory.');
  }

  dbPathCache = foundPath;
  return foundPath;
}

export function getDb(): Database.Database {
  if (!_db) {
    _db = new Database(getDbPath(), { readonly: true });
  }
  return _db;
}

export function resetDbConnection() {
  if (_db) {
    _db.close();
    _db = null;
  }
  dbPathCache = null;
}

import type { IDbClient, SqlParam } from '../infrastructure/db/IDbClient.js';

export class LocalDbClient implements IDbClient {
  public query<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    return new Promise((resolve, reject) => {
      try {
        const db = getDb();
        const normalizedParams = params.map(p => typeof p === 'boolean' ? (p ? 1 : 0) : p);
        const rows = db.prepare(sql).all(...normalizedParams);
        resolve(rows as T[]);
      } catch (e) {
        reject(e);
      }
    });
  }
}

export const defaultDbClient = new LocalDbClient();

// Run a read-only query against local SQLite DB (Legacy wrapper)
export function queryLocalDb<T = Record<string, unknown>>(query: string, params: SqlParam[] = []): Promise<T[]> {
  return defaultDbClient.query(query, params);
}
