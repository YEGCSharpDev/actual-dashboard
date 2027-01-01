export type SqlParam = string | number | boolean | null;

export interface IDbClient {
  query<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T[]>;
}
