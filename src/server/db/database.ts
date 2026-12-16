import Database from 'better-sqlite3';

export type DB = Database.Database;

const MIGRATIONS: string[] = [
  /* 1: initial schema */ `
  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',          -- admin | user
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_login_at TEXT
  );

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE regions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    name_en TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    color TEXT NOT NULL DEFAULT '#2E5E4E'
  );

  CREATE TABLE supervisors (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    region_id INTEGER REFERENCES regions(id) ON DELETE SET NULL,
    active INTEGER NOT NULL DEFAULT 1,
    notes TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE branches (
    code TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    name_en TEXT NOT NULL DEFAULT '',
    region_id INTEGER REFERENCES regions(id) ON DELETE SET NULL,
    supervisor_id INTEGER REFERENCES supervisors(id) ON DELETE SET NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    city TEXT NOT NULL DEFAULT '',
    oto_name TEXT NOT NULL DEFAULT '',
    in_oto INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE recipients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    jid TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'person',
    images TEXT NOT NULL DEFAULT '["summary"]',
    active INTEGER NOT NULL DEFAULT 1,
    send_caption INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE orders (
    order_id TEXT PRIMARY KEY,
    oto_id TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT '',
    pickup_location_code TEXT NOT NULL DEFAULT '',
    pickup_location_name TEXT NOT NULL DEFAULT '',
    order_date TEXT,
    modified_date TEXT,
    raw_json TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX idx_orders_code ON orders(pickup_location_code);

  CREATE TABLE order_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id TEXT NOT NULL,
    status TEXT NOT NULL,
    branch_code TEXT,
    event_at INTEGER NOT NULL,       -- epoch millis UTC
    source TEXT NOT NULL,            -- webhook | history | poll | manual
    description TEXT NOT NULL DEFAULT '',
    dedupe_key TEXT NOT NULL UNIQUE,
    raw_json TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX idx_events_order ON order_events(order_id, event_at);
  CREATE INDEX idx_events_time ON order_events(event_at);

  CREATE TABLE order_locations (
    order_id TEXT NOT NULL,
    code TEXT NOT NULL,
    seen_at INTEGER NOT NULL,
    PRIMARY KEY (order_id, code, seen_at)
  );

  CREATE TABLE report_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slot TEXT NOT NULL,
    trigger TEXT NOT NULL,
    status TEXT NOT NULL,
    template_id TEXT NOT NULL DEFAULT '',
    totals_json TEXT,
    data_json TEXT,
    image_keys TEXT NOT NULL DEFAULT '[]',
    image_dir TEXT NOT NULL DEFAULT '',
    error TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    finished_at TEXT
  );
  CREATE INDEX idx_runs_slot ON report_runs(slot);

  CREATE TABLE deliveries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id INTEGER NOT NULL REFERENCES report_runs(id) ON DELETE CASCADE,
    recipient_id INTEGER,
    recipient_name TEXT NOT NULL DEFAULT '',
    jid TEXT NOT NULL,
    image_key TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    message_id TEXT NOT NULL DEFAULT '',
    attempts INTEGER NOT NULL DEFAULT 0,
    error TEXT NOT NULL DEFAULT '',
    sent_at TEXT
  );
  CREATE INDEX idx_deliveries_run ON deliveries(run_id);

  CREATE TABLE activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    level TEXT NOT NULL,
    category TEXT NOT NULL,
    message TEXT NOT NULL,
    meta TEXT
  );
  CREATE INDEX idx_activity_at ON activity(at);

  CREATE TABLE kv_state (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  /* 2: delivery companies, shipments and their status history, carrier report runs */ `
  CREATE TABLE delivery_companies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    name_ar TEXT NOT NULL DEFAULT '',
    aliases TEXT NOT NULL DEFAULT '[]',
    color TEXT NOT NULL DEFAULT '#1D213B',
    emails TEXT NOT NULL DEFAULT '[]',
    cc TEXT NOT NULL DEFAULT '[]',
    sla_hours REAL,
    active INTEGER NOT NULL DEFAULT 1,
    send_email INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE shipments (
    order_id TEXT PRIMARY KEY,
    oto_id TEXT NOT NULL DEFAULT '',
    carrier TEXT NOT NULL DEFAULT '',
    carrier_alias TEXT NOT NULL DEFAULT '',
    dc_code TEXT NOT NULL DEFAULT '',
    service_type TEXT NOT NULL DEFAULT '',
    shipment_number TEXT NOT NULL DEFAULT '',
    tracking_url TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT '',
    status_at INTEGER,
    branch_code TEXT NOT NULL DEFAULT '',
    branch_name TEXT NOT NULL DEFAULT '',
    order_at INTEGER,
    assigned_at INTEGER,
    shipment_at INTEGER,
    picked_at INTEGER,
    picked_inferred INTEGER NOT NULL DEFAULT 0,
    out_for_delivery_at INTEGER,
    delivered_at INTEGER,
    canceled_at INTEGER,
    pickup_attempts INTEGER NOT NULL DEFAULT 0,
    amount REAL NOT NULL DEFAULT 0,
    payment_method TEXT NOT NULL DEFAULT '',
    city TEXT NOT NULL DEFAULT '',
    packages INTEGER NOT NULL DEFAULT 1,
    has_history INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX idx_shipments_alias ON shipments(carrier_alias, shipment_at);
  CREATE INDEX idx_shipments_picked ON shipments(picked_at);

  CREATE TABLE shipment_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id TEXT NOT NULL,
    at INTEGER NOT NULL,
    status TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    dc TEXT NOT NULL DEFAULT '',
    city TEXT NOT NULL DEFAULT '',
    UNIQUE(order_id, at, status, description)
  );
  CREATE INDEX idx_shipment_events_order ON shipment_events(order_id, at);

  CREATE TABLE carrier_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    report_date TEXT NOT NULL,
    trigger TEXT NOT NULL,
    status TEXT NOT NULL,
    error TEXT NOT NULL DEFAULT '',
    extract_json TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    finished_at TEXT
  );

  CREATE TABLE carrier_run_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id INTEGER NOT NULL REFERENCES carrier_runs(id) ON DELETE CASCADE,
    audience TEXT NOT NULL DEFAULT 'external',
    profile_id INTEGER,
    company_id INTEGER,
    company_name TEXT NOT NULL,
    status TEXT NOT NULL,
    email_to TEXT NOT NULL DEFAULT '[]',
    message_id TEXT NOT NULL DEFAULT '',
    error TEXT NOT NULL DEFAULT '',
    files TEXT NOT NULL DEFAULT '[]',
    kpis_json TEXT
  );
  CREATE INDEX idx_carrier_items_run ON carrier_run_items(run_id);

  CREATE TABLE carrier_profiles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    audience TEXT NOT NULL DEFAULT 'internal',
    company_ids TEXT NOT NULL DEFAULT '[]',
    design TEXT NOT NULL,
    emails TEXT NOT NULL DEFAULT '[]',
    daily INTEGER NOT NULL DEFAULT 1,
    per_company INTEGER NOT NULL DEFAULT 0,
    subject TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    last_sent_at TEXT
  );
  `,
  /* 3: delivery-side facts for analytics, and the OTO modified date for incremental extraction */ `
  ALTER TABLE shipments ADD COLUMN modified_at INTEGER;
  ALTER TABLE shipments ADD COLUMN delivery_attempts INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE shipments ADD COLUMN fail_reason TEXT NOT NULL DEFAULT '';
  ALTER TABLE shipments ADD COLUMN fail_text TEXT NOT NULL DEFAULT '';
  ALTER TABLE shipments ADD COLUMN rto_at INTEGER;
  ALTER TABLE shipments ADD COLUMN returned_at INTEGER;
  ALTER TABLE shipments ADD COLUMN reverse_at INTEGER;
  ALTER TABLE shipments ADD COLUMN not_available INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE shipments ADD COLUMN holds INTEGER NOT NULL DEFAULT 0;
  CREATE INDEX idx_shipments_order_at ON shipments(order_at);
  CREATE INDEX idx_shipments_delivered ON shipments(delivered_at);
  `,
  /* 4: screens each user may open (NULL = all) */ `
  ALTER TABLE users ADD COLUMN screens TEXT;
  `,
  /* 5: warehouse, customer-return and store-collection facts */ `
  ALTER TABLE shipments ADD COLUMN wh_assigned_at INTEGER;
  ALTER TABLE shipments ADD COLUMN splits INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE shipments ADD COLUMN wh_holds INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE shipments ADD COLUMN not_available_wh INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE shipments ADD COLUMN transfer_at INTEGER;
  ALTER TABLE shipments ADD COLUMN rev_picked_at INTEGER;
  ALTER TABLE shipments ADD COLUMN rev_attempts INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE shipments ADD COLUMN rev_returned_at INTEGER;
  ALTER TABLE shipments ADD COLUMN rev_confirmed_at INTEGER;
  ALTER TABLE shipments ADD COLUMN rev_canceled INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE shipments ADD COLUMN click_collect INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE shipments ADD COLUMN ready_collect_at INTEGER;
  `,
];

export function openDatabase(file: string): DB {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  migrate(db);
  return db;
}

export function migrate(db: DB): void {
  const version = db.pragma('user_version', { simple: true }) as number;
  for (let i = version; i < MIGRATIONS.length; i++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[i]);
      db.pragma(`user_version = ${i + 1}`);
    })();
  }
}

/** Small key/value store for runtime state (last reconcile time, cached checks…). */
export function getState<T>(db: DB, key: string, fallback: T): T {
  const row = db.prepare('SELECT value FROM kv_state WHERE key = ?').get(key) as { value: string } | undefined;
  if (!row) return fallback;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return fallback;
  }
}

export function setState(db: DB, key: string, value: unknown): void {
  db.prepare('INSERT INTO kv_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    key,
    JSON.stringify(value),
  );
}
