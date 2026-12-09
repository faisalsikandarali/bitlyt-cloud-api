import initSqlJs, { Database as SqlJsDatabase, BindParams } from "sql.js";
import path from "path";
import fs from "fs";
import { createRequire } from "module";
import { getAppRoot, getStorageDir } from "../paths.js";

const require = createRequire(import.meta.url);

export interface RunResult {
  lastInsertRowid: number;
  changes: number;
}

export interface CompatStatement {
  get(...args: unknown[]): unknown;
  all(...args: unknown[]): unknown[];
  run(...args: unknown[]): RunResult;
}

export interface CompatDatabase {
  pragma(sql: string): void;
  exec(sql: string): void;
  prepare(sql: string): CompatStatement;
}

let dbInstance: CompatDatabase | null = null;
let initPromise: Promise<CompatDatabase> | null = null;

function normalizeParams(args: unknown[]): BindParams | undefined {
  if (args.length === 0) return undefined;
  if (args.length === 1 && args[0] !== null && typeof args[0] === "object" && !Array.isArray(args[0])) {
    const obj = args[0] as Record<string, unknown>;
    const mapped: Record<string, string | number | Uint8Array | null> = {};
    for (const [k, v] of Object.entries(obj)) {
      const key = k.startsWith("@") || k.startsWith(":") || k.startsWith("$") ? k : `@${k}`;
      mapped[key] = v === undefined ? null : (v as string | number | Uint8Array | null);
    }
    return mapped;
  }
  return args.map((v) => (v === undefined ? null : v)) as Array<string | number | Uint8Array | null>;
}

function createCompatDb(rawDb: SqlJsDatabase, dbPath: string): CompatDatabase {
  const persist = () => {
    const data = rawDb.export();
    fs.writeFileSync(dbPath, Buffer.from(data));
  };

  return {
    pragma(_sql: string): void {
      // Handled by in-memory WASM + atomic file export
    },

    exec(sql: string): void {
      rawDb.exec(sql);
      persist();
    },

    prepare(sql: string): CompatStatement {
      return {
        get(...args: unknown[]): unknown {
          const stmt = rawDb.prepare(sql);
          try {
            const params = normalizeParams(args);
            if (params) stmt.bind(params);
            if (stmt.step()) {
              return stmt.getAsObject();
            }
            return undefined;
          } finally {
            stmt.free();
          }
        },

        all(...args: unknown[]): unknown[] {
          const stmt = rawDb.prepare(sql);
          try {
            const params = normalizeParams(args);
            if (params) stmt.bind(params);
            const rows: unknown[] = [];
            while (stmt.step()) {
              rows.push(stmt.getAsObject());
            }
            return rows;
          } finally {
            stmt.free();
          }
        },

        run(...args: unknown[]): RunResult {
          const stmt = rawDb.prepare(sql);
          try {
            const params = normalizeParams(args);
            if (params) stmt.bind(params);
            stmt.step();
          } finally {
            stmt.free();
          }
          const changes = rawDb.getRowsModified();
          const idRes = rawDb.exec("SELECT last_insert_rowid() AS id");
          const lastInsertRowid = Number(idRes[0]?.values?.[0]?.[0] || 0);
          persist();
          return { lastInsertRowid, changes };
        },
      };
    },
  };
}

export async function initDatabase(): Promise<CompatDatabase> {
  if (dbInstance) return dbInstance;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const baseStorageDir = getStorageDir();
    const dbDir = path.join(baseStorageDir, "database");
    const jobsDir = path.join(baseStorageDir, "jobs");
    const backupsDir = path.join(baseStorageDir, "backups");

    [dbDir, jobsDir, backupsDir].forEach((dir) => {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    });

    const wasmPath = require.resolve("sql.js/dist/sql-wasm.wasm");
    const SQL = await initSqlJs({
      locateFile: () => wasmPath,
    });

    const dbPath = path.join(dbDir, "bitlyt.sqlite");
    const fileBuffer = fs.existsSync(dbPath) ? fs.readFileSync(dbPath) : undefined;
    const rawDb = fileBuffer ? new SQL.Database(fileBuffer) : new SQL.Database();
    const db = createCompatDb(rawDb, dbPath);

    db.exec("PRAGMA foreign_keys = ON;");

    const schemaPath = path.resolve(getAppRoot(), "server/database/schema.sql");
    if (fs.existsSync(schemaPath)) {
      const schemaSql = fs.readFileSync(schemaPath, "utf-8");
      db.exec(schemaSql);
    }

    const rowCount = db.prepare("SELECT COUNT(*) as count FROM shop_settings").get() as { count: number };
    if (rowCount.count === 0) {
      db.prepare(`
        INSERT INTO shop_settings (
          id, shop_name, phone, rate_a4_bw, rate_a4_color, rate_legal_bw, rate_legal_color, rate_a3_bw, rate_a3_color, duplex_discount_percent
        ) VALUES (
          1, 'BitLyt Print Shop', '0300-1234567', 5.0, 20.0, 7.0, 25.0, 15.0, 40.0, 10.0
        )
      `).run();
    }

    const settingsCols = db.prepare("PRAGMA table_info(shop_settings)").all() as Array<{ name: string }>;
    const colNames = new Set(settingsCols.map((c) => c.name));
    if (!colNames.has("cnic_flip_mode")) {
      db.exec("ALTER TABLE shop_settings ADD COLUMN cnic_flip_mode TEXT DEFAULT 'long'");
    }
    if (!colNames.has("cnic_offset_x_mm")) {
      db.exec("ALTER TABLE shop_settings ADD COLUMN cnic_offset_x_mm REAL DEFAULT 0.0");
    }
    if (!colNames.has("cnic_offset_y_mm")) {
      db.exec("ALTER TABLE shop_settings ADD COLUMN cnic_offset_y_mm REAL DEFAULT 0.0");
    }

    const jobCols = db.prepare("PRAGMA table_info(print_jobs)").all() as Array<{ name: string }>;
    const jobColNames = new Set(jobCols.map((c) => c.name));
    if (!jobColNames.has("color_mode")) {
      db.exec("ALTER TABLE print_jobs ADD COLUMN color_mode TEXT DEFAULT 'bw'");
    }
    if (!jobColNames.has("paper_size")) {
      db.exec("ALTER TABLE print_jobs ADD COLUMN paper_size TEXT DEFAULT 'A4'");
    }

    const printerCols = db.prepare("PRAGMA table_info(printers)").all() as Array<{ name: string }>;
    const printerColNames = new Set(printerCols.map((c) => c.name));
    if (!printerColNames.has("is_enabled")) {
      db.exec("ALTER TABLE printers ADD COLUMN is_enabled INTEGER DEFAULT 1");
    }
    if (!printerColNames.has("priority")) {
      db.exec("ALTER TABLE printers ADD COLUMN priority INTEGER DEFAULT 10");
    }

    dbInstance = db;
    return dbInstance;
  })();

  return initPromise;
}

export function getDatabase(): CompatDatabase {
  if (!dbInstance) {
    throw new Error("Database not initialized. Call await initDatabase() first.");
  }
  return dbInstance;
}
