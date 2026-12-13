// Activity log: records who changed what, and when.
// The database itself refuses to edit or delete entries (triggers below).
import db from '../db.js';

db.exec(`
  CREATE TABLE IF NOT EXISTS activity_log (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    at         TEXT NOT NULL,
    user_id    INTEGER,
    user_name  TEXT NOT NULL,
    action     TEXT NOT NULL,
    entity     TEXT,
    entity_id  TEXT,
    old_value  TEXT,
    new_value  TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_activity_entity ON activity_log(entity, entity_id);
  CREATE TRIGGER IF NOT EXISTS activity_log_no_update BEFORE UPDATE ON activity_log
    BEGIN SELECT RAISE(ABORT, 'activity log is read-only'); END;
  CREATE TRIGGER IF NOT EXISTS activity_log_no_delete BEFORE DELETE ON activity_log
    BEGIN SELECT RAISE(ABORT, 'activity log is read-only'); END;
`);

const insert = db.prepare(`
  INSERT INTO activity_log (at, user_id, user_name, action, entity, entity_id, old_value, new_value)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
`);

// URL section -> database table and its key column
const ENTITIES = [
  [/^\/api\/jobs(?:\/([^/]+))?/, 'job', 'jobs', 'id'],
  [/^\/api\/field\/jobs(?:\/([^/]+))?/, 'job', 'jobs', 'id'],
  [/^\/api\/trips(?:\/(\d+))?/, 'trip', 'trips', 'id'],
  [/^\/api\/customers(?:\/([^/]+))?/, 'customer', 'customers', 'id'],
  [/^\/api\/locations(?:\/([^/]+))?/, 'location', 'locations', 'id'],
  [/^\/api\/vehicles(?:\/(?!sync)([^/]+))?/, 'vehicle', 'vehicles', 'registration'],
  [/^\/api\/admin\/users(?:\/([^/]+))?/, 'user', 'users', 'id'],
  [/^\/api\/teams(?:\/(\d+))?/, 'team', 'teams', 'id'],
  [/^\/api\/microsoft\/electricians(?:\/([^/]+))?/, 'electrician', 'electricians', 'id'],
];

// Never write these into the log
const HIDDEN = new Set(['password', 'raw_json', 'merge_snapshot', 'token', 'updated_at', 'pin', 'pin_hash']);

function clean(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return obj;
  return Object.fromEntries(Object.entries(obj).filter(([k]) => !HIDDEN.has(k)));
}

const text = (v) => (v == null ? null : JSON.stringify(v));

export function logActivity({ user, actor, action, entity, entityId, before, after }) {
  try {
    insert.run(
      new Date().toISOString(),
      user?.id ?? null,
      actor || user?.display_name || user?.username || 'system',
      action,
      entity ?? null,
      entityId == null ? null : String(entityId),
      text(before),
      text(after)
    );
  } catch (err) {
    console.error('[activity] Could not write log entry:', err.message);
  }
}

// Plain-language name, e.g. "changed job" or "created trip: claim"
function describe(method, entity, path) {
  const verb = { POST: 'created', PUT: 'changed', PATCH: 'changed', DELETE: 'removed' }[method] || method;
  const rest = path.replace(/^\/api\/(admin\/|microsoft\/|field\/)?[^/]+\/?/, '').replace(/^\d+\/?/, '');
  if (!entity) return `${verb} ${path.replace('/api/', '')}`;
  if (!rest) return `${verb} ${entity}`;
  return method === 'DELETE' ? `removed from ${entity}: ${rest}` : `${entity}: ${rest}`;
}

// Runs for every request. Logs each successful change (POST, PATCH, DELETE).
export function auditMiddleware(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();

  const path = req.originalUrl.split('?')[0].replace(/\/+$/, '');
  const match = ENTITIES.find(([re]) => re.test(path));
  const [re, entity, table, key] = match || [];
  let entityId = match ? path.match(re)[1] : undefined;
  if (entityId === 'merge') entityId = undefined;

  const readRow = () => (table && entityId != null
    ? clean(db.prepare(`SELECT * FROM ${table} WHERE ${key} = ?`).get(entityId))
    : undefined);
  const before = readRow();
  const body = clean({ ...req.body });
  const passwordChanged = Boolean(req.body?.password);

  // Keep a copy of the reply so new records can be logged with their ID
  let reply;
  const sendJson = res.json.bind(res);
  res.json = (data) => { reply = data; return sendJson(data); };

  res.on('finish', () => {
    if (res.statusCode >= 400 || res.locals.audited) return;
    const after = readRow();
    let oldValue = res.locals.before ?? before;
    let newValue = Object.keys(body).length ? body : undefined;

    // For edits, store only the fields that actually changed
    if (before && after) {
      const changed = Object.keys(after).filter(k => before[k] !== after[k]);
      if (changed.length) {
        oldValue = Object.fromEntries(changed.map(k => [k, before[k]]));
        newValue = Object.fromEntries(changed.map(k => [k, after[k]]));
      }
    }
    if (passwordChanged) newValue = { ...newValue, password: 'changed' };

    logActivity({
      user: req.user,
      actor: path.startsWith('/api/webhooks') ? 'Make.com' : undefined,
      action: res.locals.action || describe(req.method, entity, path),
      entity,
      entityId: entityId ?? reply?.id ?? body?.reference_number,
      before: oldValue,
      after: newValue,
    });
  });
  next();
}
