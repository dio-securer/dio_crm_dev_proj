import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Pool, types } from 'pg';
import type { PoolClient } from 'pg';
import { env } from '../config/env';
import { AsyncLocalStorage } from 'node:async_hooks';
import { pgParsers, toPositional, toResult } from './pg-sql';
import type { DbResult } from './pg-sql';

// F13a-1: the CRM database is PostgreSQL. Values the services read keep their older shapes (pg-sql.ts).
for (const [oid, parse] of Object.entries(pgParsers)) types.setTypeParser(Number(oid), parse);

export type DbQuery = <T = any>(text: string, params?: Record<string, unknown>) => Promise<DbResult<T>>;
type Runner = Pick<PoolClient, 'query'>;

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  // All providers target the same configured database. Nested domain/config calls share
  // the request transaction instead of opening an independently committing connection.
  private static readonly transactionScope = new AsyncLocalStorage<{query:DbQuery;rollbackOnly:boolean;after:Array<(committed:boolean)=>Promise<void>>}>();
  private pool?: Pool;
  private readonly logger = new Logger(DatabaseService.name);

  private async getPool(): Promise<Pool> {
    if (this.pool) return this.pool;
    this.pool = new Pool({
      host: env.CRM_DB_SERVER,
      port: env.CRM_DB_PORT,
      database: env.CRM_DB_DATABASE,
      user: env.CRM_DB_USER,
      password: env.CRM_DB_PASSWORD,
      connectionTimeoutMillis: env.CRM_DB_CONNECT_TIMEOUT_MS,
      statement_timeout: env.CRM_DB_REQUEST_TIMEOUT_MS,
      // Outside production a self-signed certificate is accepted (a local or test server).
      ssl: env.CRM_DB_ENCRYPT === 'true' ? { rejectUnauthorized: env.NODE_ENV === 'production' } : false,
      max: env.CRM_DB_POOL_MAX,
      idleTimeoutMillis: 30000
    });
    // An idle connection the server closed must not take the process down; the next query opens a new one.
    this.pool.on('error', () => this.logger.warn('db_idle_connection_lost'));
    return this.pool;
  }

  async query<T = any>(text: string, params: Record<string, unknown> = {}): Promise<DbResult<T>> {
    const scope=DatabaseService.transactionScope.getStore();
    if(scope)return scope.query<T>(text,params);
    const pool = await this.getPool();
    return this.executeRequest<T>(pool, text, params);
  }

  async transaction<T>(work: (query: DbQuery) => Promise<T>): Promise<T> {
    const existing=DatabaseService.transactionScope.getStore();
    if(existing){try{return await work(existing.query);}catch(error){existing.rollbackOnly=true;throw error;}}
    const pool = await this.getPool();
    const client = await pool.connect();
    const query: DbQuery = <R = any>(text: string, params: Record<string, unknown> = {}) =>
      this.executeRequest<R>(client, text, params);
    const scope={query,rollbackOnly:false,after:[] as Array<(committed:boolean)=>Promise<void>>};let committed=false,broken=false;
    try {
      await client.query('BEGIN');
      const result = await DatabaseService.transactionScope.run(scope,()=>work(query));
      if(scope.rollbackOnly)throw new Error('NESTED_TRANSACTION_ABORTED');
      await client.query('COMMIT');
      committed=true;
      return result;
    } catch (error) {
      // A connection that cannot roll back is not returned to the pool.
      await client.query('ROLLBACK').catch(()=>{broken=true;});
      throw error;
    } finally {
      client.release(broken);
      // The transaction/locks have ended and ALS has been restored. Forensic audit hooks
      // never cause a successfully committed business transaction to be rolled back.
      for(const after of scope.after){try{await after(committed);}catch{this.logger.error('transaction_completion_audit_failed');}}
    }
  }

  afterTransaction(callback:(committed:boolean)=>Promise<void>):void {
    const scope=DatabaseService.transactionScope.getStore();
    if(!scope)throw new Error('TRANSACTION_CONTEXT_REQUIRED');
    scope.after.push(callback);
  }
  hasActiveTransaction():boolean {return DatabaseService.transactionScope.getStore()!==undefined;}

  private async executeRequest<T>(runner: Runner, text: string, params: Record<string, unknown>): Promise<DbResult<T>> {
    const statement = toPositional(text, params);
    const started = Date.now();
    try {
      return toResult<T>(await runner.query(statement.text, statement.values));
    } finally {
      const elapsed = Date.now() - started;
      if (elapsed >= env.CRM_DB_SLOW_QUERY_MS) {
        const statement = text.replace(/\s+/g, ' ').trim().slice(0, 240);
        this.logger.warn(`slow_query elapsedMs=${elapsed} sql=${statement}`);
      }
    }
  }

  async ping(): Promise<boolean> {
    const result = await this.query<{ ok: number }>('SELECT CAST(1 AS int) AS ok');
    return result.recordset[0]?.ok === 1;
  }

  async diagnostics() {
    const pool = await this.getPool();
    return {
      connected: pool.totalCount > 0,
      connecting: pool.waitingCount > 0,
      healthy: !pool.ended,
      poolMax: env.CRM_DB_POOL_MAX,
      requestTimeoutMs: env.CRM_DB_REQUEST_TIMEOUT_MS
    };
  }

  async onModuleDestroy(): Promise<void> {
    if (this.pool) await this.pool.end();
  }
}
