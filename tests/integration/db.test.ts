import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Database from 'better-sqlite3';
import type { IDbClient, SqlParam } from '../../backend/src/infrastructure/db/IDbClient.js';
import { MonthlySpendingService } from '../../backend/src/features/MonthlySpending/service.js';

class InMemoryDbClient implements IDbClient {
  private db: Database.Database;

  constructor() {
    this.db = new Database(':memory:');
  }

  public query<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    try {
      const normalizedParams = params.map(p => typeof p === 'boolean' ? (p ? 1 : 0) : p);
      return Promise.resolve(this.db.prepare(sql).all(...normalizedParams) as T[]);
    } catch (err) {
      return Promise.reject(err);
    }
  }

  public run(sql: string, params: SqlParam[] = []): Promise<void> {
    try {
      const normalizedParams = params.map(p => typeof p === 'boolean' ? (p ? 1 : 0) : p);
      this.db.prepare(sql).run(...normalizedParams);
      return Promise.resolve();
    } catch (err) {
      return Promise.reject(err);
    }
  }

  public close() {
    this.db.close();
  }
}

describe('Database Integration Tests', () => {
  let dbClient: InMemoryDbClient;

  beforeAll(async () => {
    dbClient = new InMemoryDbClient();
    
    // Create necessary schema for v_transactions, accounts, payees, categories
    await dbClient.run(`
      CREATE TABLE accounts (
        id TEXT PRIMARY KEY,
        name TEXT,
        offbudget INTEGER,
        closed INTEGER,
        tombstone INTEGER
      )
    `);

    await dbClient.run(`
      CREATE TABLE payees (
        id TEXT PRIMARY KEY,
        name TEXT,
        transfer_acct TEXT,
        tombstone INTEGER
      )
    `);

    await dbClient.run(`
      CREATE TABLE categories (
        id TEXT PRIMARY KEY,
        name TEXT,
        is_income INTEGER,
        tombstone INTEGER
      )
    `);

    await dbClient.run(`
      CREATE TABLE v_transactions (
        id TEXT PRIMARY KEY,
        date TEXT,
        amount INTEGER,
        account TEXT,
        payee TEXT,
        category TEXT,
        is_parent INTEGER,
        tombstone INTEGER
      )
    `);

    // Insert dummy data
    await dbClient.run(`INSERT INTO accounts (id, name, offbudget, closed, tombstone) VALUES ('acc1', 'Checking', 0, 0, 0)`);
    await dbClient.run(`INSERT INTO categories (id, name, is_income, tombstone) VALUES ('cat1', 'Salary', 1, 0)`);
    await dbClient.run(`INSERT INTO categories (id, name, is_income, tombstone) VALUES ('cat2', 'Groceries', 0, 0)`);
    
    await dbClient.run(`
      INSERT INTO v_transactions (id, date, amount, account, payee, category, is_parent, tombstone) 
      VALUES ('tx1', '20240615', 100000, 'acc1', null, 'cat1', 0, 0)
    `); // $1000 income
    await dbClient.run(`
      INSERT INTO v_transactions (id, date, amount, account, payee, category, is_parent, tombstone) 
      VALUES ('tx2', '20240616', -5000, 'acc1', null, 'cat2', 0, 0)
    `); // $50 expense
  });

  afterAll(() => {
    dbClient.close();
  });

  it('MonthlySpendingService should correctly query and calculate totals from real SQLite memory db', async () => {
    const service = new MonthlySpendingService(dbClient);
    
    const result = await service.getMonthlySpending('2024-06');
    
    // Should correctly join tables and aggregate $1000 income and $50 expense
    expect(result.totalIncome).toBe(1000);
    expect(result.totalSpent).toBe(50);
    expect(result.netIncome).toBe(950);
    
    expect(result.income).toHaveLength(1);
    expect(result.income[0].categoryName).toBe('Salary');
    expect(result.income[0].amount).toBe(1000);
    
    expect(result.expenses).toHaveLength(1);
    expect(result.expenses[0].categoryName).toBe('Groceries');
    expect(result.expenses[0].amount).toBe(50);
  });
});
