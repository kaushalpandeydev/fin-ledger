import type Database from "better-sqlite3";

export function runMigrations(sqlite: Database.Database): void {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      primary_currency TEXT NOT NULL DEFAULT 'INR',
      usd_inr_rate_minor INTEGER NOT NULL DEFAULT 8400,
      created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS users_user_id_idx ON users(user_id);

    CREATE TABLE IF NOT EXISTS partner_links (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      partner_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      share_mode TEXT NOT NULL DEFAULT 'revoked',
      permissions_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'inactive',
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS partner_links_owner_idx ON partner_links(owner_user_id);

    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      visibility TEXT NOT NULL DEFAULT 'personal',
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      institution TEXT NOT NULL DEFAULT '',
      currency TEXT NOT NULL DEFAULT 'INR',
      balance_minor INTEGER NOT NULL DEFAULT 0,
      interest_rate_bps INTEGER NOT NULL DEFAULT 0,
      maturity_date TEXT,
      is_archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS accounts_owner_cat_idx ON accounts(owner_id, category);

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      kind TEXT NOT NULL,
      monthly_budget_minor INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS categories_owner_idx ON categories(owner_id);

    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      visibility TEXT NOT NULL DEFAULT 'personal',
      entry_type TEXT NOT NULL,
      amount_minor INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'INR',
      occurred_at TEXT NOT NULL,
      source_account_id TEXT REFERENCES accounts(id) ON DELETE RESTRICT,
      destination_account_id TEXT REFERENCES accounts(id) ON DELETE RESTRICT,
      category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS tx_owner_date_idx ON transactions(owner_id, occurred_at);
    CREATE INDEX IF NOT EXISTS tx_owner_type_date_idx ON transactions(owner_id, entry_type, occurred_at);

    CREATE TABLE IF NOT EXISTS holdings (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      visibility TEXT NOT NULL DEFAULT 'personal',
      asset_class TEXT NOT NULL,
      symbol TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL,
      platform TEXT NOT NULL DEFAULT '',
      currency TEXT NOT NULL DEFAULT 'INR',
      valuation_mode TEXT NOT NULL DEFAULT 'amount',
      invested_amount_minor INTEGER NOT NULL DEFAULT 0,
      current_value_minor INTEGER,
      units_micro INTEGER NOT NULL DEFAULT 0,
      avg_buy_price_minor INTEGER NOT NULL DEFAULT 0,
      current_price_minor INTEGER NOT NULL DEFAULT 0,
      vested_units_micro INTEGER NOT NULL DEFAULT 0,
      unvested_units_micro INTEGER NOT NULL DEFAULT 0,
      linked_account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
      last_priced_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS holdings_owner_class_idx ON holdings(owner_id, asset_class);

    CREATE TABLE IF NOT EXISTS investment_contributions (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      holding_id TEXT NOT NULL REFERENCES holdings(id) ON DELETE CASCADE,
      contribution_type TEXT NOT NULL,
      amount_minor INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'INR',
      occurred_at TEXT NOT NULL,
      source_account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
      transaction_id TEXT REFERENCES transactions(id) ON DELETE SET NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS inv_contrib_owner_date_idx ON investment_contributions(owner_id, occurred_at);
    CREATE INDEX IF NOT EXISTS inv_contrib_holding_date_idx ON investment_contributions(holding_id, occurred_at);

    CREATE TABLE IF NOT EXISTS goals (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      visibility TEXT NOT NULL DEFAULT 'personal',
      name TEXT NOT NULL,
      target_amount_minor INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'INR',
      target_date TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'General',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS goals_owner_idx ON goals(owner_id);

    CREATE TABLE IF NOT EXISTS goal_links (
      id TEXT PRIMARY KEY,
      goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
      target_type TEXT NOT NULL,
      account_id TEXT REFERENCES accounts(id) ON DELETE CASCADE,
      holding_id TEXT REFERENCES holdings(id) ON DELETE CASCADE,
      allocation_pct INTEGER NOT NULL DEFAULT 100
    );
    CREATE INDEX IF NOT EXISTS goal_links_goal_idx ON goal_links(goal_id);
  `);

  const holdingCols = sqlite.prepare("PRAGMA table_info(holdings)").all() as Array<{ name: string }>;
  const colNames = new Set(holdingCols.map((c) => c.name));
  if (!colNames.has("valuation_mode")) {
    sqlite.exec("ALTER TABLE holdings ADD COLUMN valuation_mode TEXT NOT NULL DEFAULT 'units'");
  }
  if (!colNames.has("invested_amount_minor")) {
    sqlite.exec("ALTER TABLE holdings ADD COLUMN invested_amount_minor INTEGER NOT NULL DEFAULT 0");
  }
  if (!colNames.has("current_value_minor")) {
    sqlite.exec("ALTER TABLE holdings ADD COLUMN current_value_minor INTEGER");
  }
}
