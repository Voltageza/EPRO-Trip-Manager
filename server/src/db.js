import Database from 'better-sqlite3';
import config from './config.js';

const db = new Database(config.dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS trips (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    registration     TEXT NOT NULL,
    trip_date        TEXT NOT NULL,
    start_time       TEXT NOT NULL,
    end_time         TEXT NOT NULL,
    start_address    TEXT,
    end_address      TEXT,
    start_lat        REAL,
    start_lng        REAL,
    end_lat          REAL,
    end_lng          REAL,
    distance_km      REAL,
    duration_minutes REAL,
    max_speed        REAL,
    avg_speed        REAL,
    idle_time_minutes REAL,
    trip_type        TEXT,
    cartrack_title   TEXT,
    cartrack_notes   TEXT,
    user_description TEXT DEFAULT '',
    raw_json         TEXT,
    synced_at        TEXT NOT NULL,
    updated_at       TEXT,
    UNIQUE(registration, start_time)
  );
`);

// Migration: add is_business column if missing
const tripsColumns = db.prepare("PRAGMA table_info(trips)").all();
if (!tripsColumns.find(c => c.name === 'is_business')) {
  db.exec(`ALTER TABLE trips ADD COLUMN is_business INTEGER DEFAULT 1`);
}

// Migration: add merged_into column if missing
if (!tripsColumns.find(c => c.name === 'merged_into')) {
  db.exec(`ALTER TABLE trips ADD COLUMN merged_into INTEGER`);
}

// Migration: add merge_snapshot column if missing
if (!tripsColumns.find(c => c.name === 'merge_snapshot')) {
  db.exec(`ALTER TABLE trips ADD COLUMN merge_snapshot TEXT`);
}

// Migration: add customer_name column if missing
if (!tripsColumns.find(c => c.name === 'customer_name')) {
  db.exec(`ALTER TABLE trips ADD COLUMN customer_name TEXT DEFAULT ''`);
}

// Migration: add claimed_by_user_id and claimed_at columns if missing
if (!tripsColumns.find(c => c.name === 'claimed_by_user_id')) {
  db.exec(`ALTER TABLE trips ADD COLUMN claimed_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL`);
}
if (!tripsColumns.find(c => c.name === 'claimed_at')) {
  db.exec(`ALTER TABLE trips ADD COLUMN claimed_at TEXT`);
}

// Vehicles table
db.exec(`
  CREATE TABLE IF NOT EXISTS vehicles (
    registration TEXT PRIMARY KEY,
    description  TEXT,
    make         TEXT,
    model        TEXT,
    year         TEXT,
    is_active    INTEGER DEFAULT 1,
    raw_json     TEXT,
    last_synced  TEXT
  );
`);

// New table: trip_spares
db.exec(`
  CREATE TABLE IF NOT EXISTS trip_spares (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    trip_id     INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    spare_name  TEXT NOT NULL,
    quantity    INTEGER NOT NULL DEFAULT 1,
    created_at  TEXT NOT NULL
  );
`);

// New table: daily_reports
db.exec(`
  CREATE TABLE IF NOT EXISTS daily_reports (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    report_date     TEXT NOT NULL UNIQUE,
    total_trips     INTEGER NOT NULL DEFAULT 0,
    business_trips  INTEGER NOT NULL DEFAULT 0,
    private_trips   INTEGER NOT NULL DEFAULT 0,
    total_km        REAL NOT NULL DEFAULT 0,
    notes           TEXT DEFAULT '',
    created_at      TEXT NOT NULL
  );
`);

// Locations table (custom GPS-based names)
db.exec(`
  CREATE TABLE IF NOT EXISTS locations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    created_at TEXT NOT NULL
  );
`);

// Users table
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password TEXT NOT NULL,
    display_name TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT 'user',
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT
  );
`);

// Migration: add default_vehicle column to users if missing
const usersColumns = db.prepare("PRAGMA table_info(users)").all();
if (!usersColumns.find(c => c.name === 'default_vehicle')) {
  db.exec(`ALTER TABLE users ADD COLUMN default_vehicle TEXT`);
}

// Customers table
db.exec(`
  CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    phone TEXT,
    email TEXT,
    address TEXT,
    location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT
  );
`);

// Jobs table
db.exec(`
  CREATE TABLE IF NOT EXISTS jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reference_number TEXT NOT NULL UNIQUE,
    customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
    assigned_to TEXT,
    description TEXT,
    special_instructions TEXT,
    status TEXT NOT NULL DEFAULT 'unassigned',
    priority TEXT NOT NULL DEFAULT 'normal',
    created_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL,
    updated_at TEXT,
    completed_at TEXT
  );
`);

// Migration: remove FK on assigned_to (was vehicles.registration, now plain text for electrician names)
const jobsFKInfo = db.prepare("PRAGMA foreign_key_list(jobs)").all();
if (jobsFKInfo.some(fk => fk.from === 'assigned_to' && fk.table === 'vehicles')) {
  db.exec(`
    CREATE TABLE jobs_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reference_number TEXT NOT NULL UNIQUE,
      customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
      assigned_to TEXT,
      description TEXT,
      special_instructions TEXT,
      status TEXT NOT NULL DEFAULT 'unassigned',
      priority TEXT NOT NULL DEFAULT 'normal',
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL,
      updated_at TEXT,
      completed_at TEXT
    );
    INSERT INTO jobs_new SELECT * FROM jobs;
    DROP TABLE jobs;
    ALTER TABLE jobs_new RENAME TO jobs;
  `);
}

// Job photos table
db.exec(`
  CREATE TABLE IF NOT EXISTS job_photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    filename TEXT NOT NULL,
    original_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );
`);

// Job-trip linking table (for future use)
db.exec(`
  CREATE TABLE IF NOT EXISTS job_trips (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    UNIQUE(job_id, trip_id)
  );
`);

// Electricians table
db.exec(`
  CREATE TABLE IF NOT EXISTS electricians (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    phone TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );
`);

// Migration: archive / safe-delete columns (cards and photos are hidden, never removed)
function addColumn(table, column, type) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.find(c => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}
addColumn('jobs', 'archived_at', 'TEXT');
addColumn('jobs', 'deleted_at', 'TEXT');
addColumn('job_photos', 'deleted_at', 'TEXT');

// Job card type: electrical, solar, workshop, third_party, breakdown (existing cards become electrical)
addColumn('jobs', 'job_type', "TEXT NOT NULL DEFAULT 'electrical'");

// Electrical teams: named after the lead electrician; removed teams are archived, never deleted
db.exec(`
  CREATE TABLE IF NOT EXISTS teams (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lead TEXT NOT NULL,
    created_at TEXT NOT NULL,
    archived_at TEXT
  );
  CREATE TABLE IF NOT EXISTS team_members (
    team_id INTEGER NOT NULL REFERENCES teams(id),
    name TEXT NOT NULL,
    PRIMARY KEY (team_id, name)
  );
`);

// Job card sign-off (13 Dec 2026)
//  status 'waiting'  = team says "not finished yet" (reason in waiting_reason)
//  status 'done'     = team signed it off, waiting for the office ("Ready to invoice")
//  status 'complete' = office typed it into Pastel and closed the card (invoiced_at set)
addColumn('jobs', 'waiting_reason', 'TEXT');   // need_stock | tomorrow | no_customer | other
addColumn('jobs', 'waiting_note', 'TEXT');
addColumn('jobs', 'work_done', 'TEXT');        // JSON list of the tiles that were ticked
addColumn('jobs', 'work_note', 'TEXT');
addColumn('jobs', 'vehicle_reg', 'TEXT');      // bakkie used for the job
addColumn('jobs', 'finished_at', 'TEXT');
addColumn('jobs', 'finished_by', 'TEXT');
addColumn('jobs', 'invoiced_at', 'TEXT');
addColumn('jobs', 'invoiced_by', 'TEXT');
addColumn('jobs', 'sent_back_reason', 'TEXT');

// Stock used on a job, picked from the Pastel stock list
db.exec(`
  CREATE TABLE IF NOT EXISTS job_stock (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id      INTEGER NOT NULL REFERENCES jobs(id),
    code        TEXT NOT NULL,
    description TEXT NOT NULL,
    qty         REAL NOT NULL
  );
`);

// Where each stock item came from: pulled (from the store for this job), boot (kept in the bakkie,
// must be put back), other (bought locally / from the customer; typed, with an optional price)
addColumn('job_stock', 'source', "TEXT NOT NULL DEFAULT 'pulled'");
addColumn('job_stock', 'price', 'REAL');

// Which part of the job a linked trip is: to (ends at the customer), stock (fetch stock), home (back to office)
addColumn('job_trips', 'role', "TEXT NOT NULL DEFAULT 'to'");

// Electricians' field app: 4-digit PIN (stored scrambled, never as the PIN itself)
addColumn('electricians', 'pin_hash', 'TEXT');

// Solar job cards: sub-type (fault | install | rma) and its details as JSON (see services/solar.js)
addColumn('jobs', 'solar_kind', 'TEXT');
addColumn('jobs', 'travel_from', 'TEXT');    // where the team drove from: office (Electrical Pro) | customer (previous customer)
addColumn('jobs', 'solar_json', 'TEXT');

// Lunch breaks, per team per day (team = its lead's name). Times are ISO with the SA offset.
// The field app starts/ends them; the office can add one the team forgot, or remove a wrong one.
db.exec(`
  CREATE TABLE IF NOT EXISTS team_breaks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    team_lead TEXT NOT NULL,
    day TEXT NOT NULL,
    start_at TEXT NOT NULL,
    end_at TEXT,
    created_by TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_team_breaks_day ON team_breaks(team_lead, day);
`);

export default db;
