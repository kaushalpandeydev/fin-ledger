import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { getActiveVaultKey, getDbPath } from "@/lib/security/crypto";
import * as schema from "./schema";
import { runMigrations } from "./migrate";

export type AppDb = BetterSQLite3Database<typeof schema>;

const globalDb = globalThis as typeof globalThis & {
  __finledgerSqlite?: Database.Database;
  __finledgerDb?: AppDb;
  __finledgerDbKey?: string;
};

export function openEncryptedDbWithKey(vaultKeyHex: string): { sqlite: Database.Database; db: AppDb } {
  if (
    globalDb.__finledgerSqlite &&
    globalDb.__finledgerDb &&
    globalDb.__finledgerDbKey === vaultKeyHex
  ) {
    return { sqlite: globalDb.__finledgerSqlite, db: globalDb.__finledgerDb };
  }

  if (globalDb.__finledgerSqlite) {
    try {
      globalDb.__finledgerSqlite.close();
    } catch {
    }
  }

  const dbPath = getDbPath();
  const sqlite = new Database(dbPath);
  sqlite.pragma(`key='${vaultKeyHex}'`);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");

  runMigrations(sqlite);

  const db = drizzle(sqlite, { schema });
  globalDb.__finledgerSqlite = sqlite;
  globalDb.__finledgerDb = db;
  globalDb.__finledgerDbKey = vaultKeyHex;
  return { sqlite, db };
}

export function getDb(): AppDb {
  const vaultKey = getActiveVaultKey();
  if (!vaultKey) {
    throw new Error("Vault is locked");
  }
  return openEncryptedDbWithKey(vaultKey).db;
}

export function closeEncryptedDb(): void {
  if (globalDb.__finledgerSqlite) {
    try {
      globalDb.__finledgerSqlite.close();
    } catch {
    }
  }
  delete globalDb.__finledgerSqlite;
  delete globalDb.__finledgerDb;
  delete globalDb.__finledgerDbKey;
}
