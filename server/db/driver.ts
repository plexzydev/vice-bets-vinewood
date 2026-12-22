import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';

export type Param = string | number | bigint | null | Uint8Array;
export type Row = Record<string, unknown>;

/**
 * Capa de acceso a datos. Todo el código usa esta interfaz (asíncrona) con SQL portable
 * (placeholders `?`, RETURNING, índices parciales), así que pasar a Postgres es escribir otra
 * implementación de SqlDriver; las reglas de dinero no dependen del motor (ver README).
 */
export interface SqlDriver {
  all<T = Row>(sql: string, params?: Param[]): Promise<T[]>;
  get<T = Row>(sql: string, params?: Param[]): Promise<T | undefined>;
  run(sql: string, params?: Param[]): Promise<{ changes: number; lastId: number }>;
  /** Ejecuta fn dentro de una transacción. Si fn falla, se deshace todo. */
  transaction<T>(fn: (tx: SqlDriver) => Promise<T>): Promise<T>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

/** Cola simple: SQLite admite un solo escritor, así que las transacciones van de a una. */
class Mutex {
  private tail: Promise<void> = Promise.resolve();
  lock(): Promise<() => void> {
    let release!: () => void;
    const next = new Promise<void>((r) => (release = r));
    const prev = this.tail;
    this.tail = prev.then(() => next);
    return prev.then(() => release);
  }
}

export class SqliteDriver implements SqlDriver {
  private db: DatabaseSync;
  private mutex = new Mutex();
  private stmts = new Map<string, ReturnType<DatabaseSync['prepare']>>();

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;');
  }

  private stmt(sql: string) {
    let s = this.stmts.get(sql);
    if (!s) {
      s = this.db.prepare(sql);
      this.stmts.set(sql, s);
    }
    return s;
  }

  /**
   * Hay una sola conexión: si hay una transacción abierta (esperando algo), un pedido de afuera no puede
   * escribir en el medio, porque quedaría adentro y se desharía con ella. Espera su turno.
   */
  private txOpen = false;
  private inTx = new AsyncLocalStorage<boolean>();
  private async outside<T>(f: () => T): Promise<T> {
    if (!this.txOpen || this.inTx.getStore()) return f();
    const release = await this.mutex.lock();
    try { return f(); } finally { release(); }
  }
  async all<T>(sql: string, params: Param[] = []): Promise<T[]> {
    return this.outside(() => this.stmt(sql).all(...params) as T[]);
  }
  async get<T>(sql: string, params: Param[] = []): Promise<T | undefined> {
    return this.outside(() => this.stmt(sql).get(...params) as T | undefined);
  }
  async run(sql: string, params: Param[] = []) {
    return this.outside(() => {
      const r = this.stmt(sql).run(...params);
      return { changes: Number(r.changes), lastId: Number(r.lastInsertRowid) };
    });
  }
  async exec(sql: string) {
    this.db.exec(sql);
  }

  async transaction<T>(fn: (tx: SqlDriver) => Promise<T>): Promise<T> {
    const release = await this.mutex.lock();
    try {
      // IMMEDIATE toma el bloqueo de escritura al empezar: otro proceso que use el mismo archivo espera.
      this.db.exec('BEGIN IMMEDIATE');
      this.txOpen = true;
      try {
        const out = await this.inTx.run(true, () => fn(this.txView()));
        this.db.exec('COMMIT');
        return out;
      } catch (err) {
        this.db.exec('ROLLBACK');
        throw err;
      } finally {
        this.txOpen = false;
      }
    } finally {
      release();
    }
  }

  /** Dentro de una transacción no se puede abrir otra. */
  private txView(): SqlDriver {
    return {
      all: (s, p) => this.all(s, p),
      get: (s, p) => this.get(s, p),
      run: (s, p) => this.run(s, p),
      exec: (s) => this.exec(s),
      transaction: () => Promise.reject(new Error('Transacción anidada')),
      close: () => Promise.reject(new Error('No se cierra dentro de una transacción')),
    };
  }

  async close() {
    const release = await this.mutex.lock();
    this.db.close();
    release();
  }
}
