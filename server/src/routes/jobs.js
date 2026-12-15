import { Router } from 'express';
import multer from 'multer';
import { randomUUID } from 'crypto';
import { resolve, dirname, extname } from 'path';
import { fileURLToPath } from 'url';
import { existsSync, mkdirSync } from 'fs';
import db from '../db.js';
import config from '../config.js';
import { fireWebhook } from '../services/webhookService.js';
import { requireAdmin } from '../middleware/auth.js';
import { tripTotals, TRIP_ROLES } from '../services/tripTotals.js';
import { leadFor, lunchesFor, activeTeams } from '../services/lunch.js';
import { SOLAR_KINDS, mergeSolar } from '../services/solar.js';
import { readBoq, compareBoq } from '../services/boq.js';
import { loadStock } from './stock.js';
import { syncTrips } from '../services/tripSync.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const uploadsDir = config.uploadDir;
if (!existsSync(uploadsDir)) mkdirSync(uploadsDir, { recursive: true });

const storage = multer.diskStorage({
  destination: uploadsDir,
  filename: (req, file, cb) => {
    const ext = extname(file.originalname).toLowerCase();
    cb(null, `${randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed'));
    }
  },
});

const router = Router();

// Helper: generate next reference number EP-YYYY-NNNN
function generateRefNumber() {
  const year = new Date().getFullYear();
  const prefix = `EP-${year}-`;
  const last = db.prepare(
    `SELECT reference_number FROM jobs
     WHERE reference_number LIKE ?
     ORDER BY reference_number DESC LIMIT 1`
  ).get(`${prefix}%`);

  let seq = 1;
  if (last) {
    const num = parseInt(last.reference_number.split('-')[2], 10);
    if (!isNaN(num)) seq = num + 1;
  }
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

// Job card types (the colour squares on the board)
const JOB_TYPES = ['electrical', 'solar', 'workshop', 'third_party', 'breakdown'];

// Change one flag column and label the log entry ('column' is always fixed in code)
function setFlag(req, res, column, value, action) {
  const result = db.prepare(`UPDATE jobs SET ${column} = ?, updated_at = ? WHERE id = ?`)
    .run(value, new Date().toISOString(), req.params.id);
  if (result.changes === 0) return res.status(404).json({ error: 'Job not found' });
  res.locals.action = action;
  res.json({ ok: true });
}

// GET /api/jobs?status=&assigned_to=&from=&to=&search= — list with filters
router.get('/', (req, res) => {
  try {
    const { status, assigned_to, from, to, search, job_type } = req.query;
    const conditions = [];
    const params = [];

    // view = active (default), archived, or deleted (admin only)
    const view = req.query.view;
    if (view === 'deleted') {
      if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
      conditions.push('j.deleted_at IS NOT NULL');
    } else {
      conditions.push('j.deleted_at IS NULL');
      conditions.push(view === 'archived' ? 'j.archived_at IS NOT NULL' : 'j.archived_at IS NULL');
    }

    if (status) {
      conditions.push('j.status = ?');
      params.push(status);
    }
    if (job_type) {
      conditions.push('j.job_type = ?');
      params.push(job_type);
    }
    if (assigned_to) {
      conditions.push('j.assigned_to = ?');
      params.push(assigned_to);
    }
    if (from) {
      conditions.push('j.created_at >= ?');
      params.push(from);
    }
    if (to) {
      conditions.push('j.created_at <= ?');
      params.push(to + 'T23:59:59');
    }
    if (search && search.trim()) {
      const term = `%${search.trim()}%`;
      conditions.push('(j.reference_number LIKE ? OR j.description LIKE ? OR c.name LIKE ?)');
      params.push(term, term, term);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const jobs = db.prepare(`
      SELECT j.*,
             c.name as customer_name, c.phone as customer_phone, c.address as customer_address,
             v.description as vehicle_name,
             u.display_name as created_by_name
      FROM jobs j
      LEFT JOIN customers c ON j.customer_id = c.id
      LEFT JOIN vehicles v ON j.assigned_to = v.registration
      LEFT JOIN users u ON j.created_by = u.id
      ${where}
      ORDER BY j.created_at DESC
    `).all(...params);

    res.json(jobs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/jobs/open/list — list open (non-complete) jobs for linking UI
// Must be before /:id to avoid matching "open" as an id
// GET /api/jobs/report/done?team=Rodney&from=2026-07-01&to=2026-07-31
// Signed-off job cards of one team, signed off between two dates (SA time), each with its
// stock, trips and time split, for printing (like the paper weekly job card report).
router.get('/report/done', (req, res) => {
  try {
    const { team, from, to } = req.query;
    const day = /^\d{4}-\d\d-\d\d$/;
    if (!team || !day.test(from || '') || !day.test(to || '') || to < from) {
      return res.status(400).json({ error: 'Pick a team and a from and to date' });
    }
    const t = activeTeams().find(x => x.lead === team);
    const names = t ? [t.lead, ...t.helpers] : [team];
    const ids = db.prepare(`
      SELECT id FROM jobs
      WHERE deleted_at IS NULL AND finished_at IS NOT NULL AND status IN ('done', 'complete')
        AND assigned_to IN (${names.map(() => '?').join(',')})
        AND date(finished_at, '+2 hours') BETWEEN ? AND ?
      ORDER BY finished_at
    `).all(...names, from, to).map(r => r.id);
    const cards = ids.map(id => ({ job: jobWithCustomer(id), data: signoffSummary(id) }));
    res.json({ team: t || { lead: team, helpers: [] }, from, to, cards });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/open/list', (req, res) => {
  try {
    const jobs = db.prepare(`
      SELECT j.id, j.reference_number, j.description, j.status, j.assigned_to,
             c.name as customer_name
      FROM jobs j
      LEFT JOIN customers c ON j.customer_id = c.id
      WHERE j.status NOT IN ('complete', 'incomplete', 'done')
        AND j.deleted_at IS NULL AND j.archived_at IS NULL
      ORDER BY j.created_at DESC
    `).all();
    res.json(jobs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/jobs/:id — single job with photos
router.get('/:id', (req, res) => {
  try {
    const job = db.prepare(`
      SELECT j.*,
             c.name as customer_name, c.phone as customer_phone,
             c.email as customer_email, c.address as customer_address,
             v.description as vehicle_name,
             u.display_name as created_by_name
      FROM jobs j
      LEFT JOIN customers c ON j.customer_id = c.id
      LEFT JOIN vehicles v ON j.assigned_to = v.registration
      LEFT JOIN users u ON j.created_by = u.id
      WHERE j.id = ?
    `).get(req.params.id);

    if (!job || (job.deleted_at && req.user.role !== 'admin')) {
      return res.status(404).json({ error: 'Job not found' });
    }

    const photos = db.prepare(
      'SELECT * FROM job_photos WHERE job_id = ? AND deleted_at IS NULL ORDER BY created_at'
    ).all(req.params.id);

    res.json({ ...job, photos });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Archived and deleted cards are read-only until restored
function blockIfClosed(req, res, next) {
  const job = db.prepare('SELECT archived_at, deleted_at FROM jobs WHERE id = ?').get(req.params.id);
  if (job && (job.archived_at || job.deleted_at)) {
    return res.status(409).json({ error: 'This job card is archived or deleted. Restore it first.' });
  }
  next();
}

// Invoiced cards are closed: nobody can change them (an admin can reopen one)
function blockIfInvoiced(req, res, next) {
  const job = db.prepare('SELECT invoiced_at FROM jobs WHERE id = ?').get(req.params.id);
  if (job?.invoiced_at) {
    return res.status(409).json({ error: 'This job card is invoiced and closed.' });
  }
  next();
}

// ===== Sign-off helpers =====

// Car Track times look like "2026-07-31 23:36:23+02". Turn them into milliseconds.
function toMs(t) {
  if (!t) return NaN;
  return Date.parse(String(t).replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00'));
}
const minutesBetween = (a, b) => {
  const m = Math.round((toMs(b) - toMs(a)) / 60000);
  return Number.isFinite(m) && m >= 0 ? m : null;
};

// Travel = the trip itself (driving to the customer).
// Labour = from arriving at the customer until the same bakkie leaves again (same day).
// Same rule as the paper weekly job card report.
// Car Track also records tiny "trips" when the bakkie is only moved on site (engine on, a few metres).
// Those do not count as leaving: the bakkie has left when it drives SHORT_KM or more.
const SHORT_KM = 0.5;
const nextTripStmt = db.prepare(`
  SELECT start_time FROM trips
  WHERE registration = ? AND trip_date = ? AND start_time > ? AND merged_into IS NULL
    AND COALESCE(distance_km, 0) >= ${SHORT_KM}
  ORDER BY start_time LIMIT 1
`);
function withTimes(trip) {
  const next = nextTripStmt.get(trip.registration, trip.trip_date, trip.end_time);
  return {
    ...trip,
    travel_min: minutesBetween(trip.start_time, trip.end_time),
    labour_min: next ? minutesBetween(trip.end_time, next.start_time) : null,
    next_start: next?.start_time || null,
  };
}

// Everything the office needs to invoice: stock, trips with travel/labour, totals
function signoffSummary(jobId) {
  const stock = db.prepare('SELECT code, description, qty, source, price FROM job_stock WHERE job_id = ? ORDER BY id').all(jobId);
  const trips = db.prepare(`
    SELECT t.id, t.registration, t.trip_date, t.start_time, t.end_time,
           t.start_address, t.end_address, t.start_lat, t.start_lng, t.end_lat, t.end_lng,
           t.distance_km, v.description AS vehicle_name, jt.role
    FROM job_trips jt
    JOIN trips t ON jt.trip_id = t.id
    LEFT JOIN vehicles v ON v.registration = t.registration
    WHERE jt.job_id = ?
    ORDER BY t.start_time
  `).all(jobId).map(withTimes);
  // Labour only from trips that end at the customer; see services/tripTotals.js
  // Lunch breaks of this job's team on the days of these trips (taken off labour)
  const job = db.prepare('SELECT assigned_to FROM jobs WHERE id = ?').get(jobId);
  const team_lead = leadFor(job?.assigned_to);
  const lunches = lunchesFor(team_lead, [...new Set(trips.map(t => t.trip_date))]);
  return { stock, trips, lunches, team_lead, totals: tripTotals(trips, lunches) };
}

// Job card with customer details, as the webhook and the screens expect it
function jobWithCustomer(id) {
  return db.prepare(`
    SELECT j.*, c.name as customer_name, c.phone as customer_phone, c.address as customer_address,
           u.display_name as created_by_name
    FROM jobs j
    LEFT JOIN customers c ON j.customer_id = c.id
    LEFT JOIN users u ON j.created_by = u.id
    WHERE j.id = ?
  `).get(id);
}

const STOCK_SOURCES = ['pulled', 'boot', 'other'];

const WAITING_REASONS = {
  need_stock: 'Need stock',
  tomorrow: 'Carry on tomorrow',
  no_customer: 'Customer not there',
  other: 'Other',
};

// POST /api/jobs — create job
router.post('/', (req, res) => {
  try {
    const { customer_id, assigned_to, description, special_instructions, priority } = req.body;
    const job_type = req.body.job_type || 'electrical';
    if (!JOB_TYPES.includes(job_type)) return res.status(400).json({ error: 'Unknown job type' });
    const now = new Date().toISOString();
    const reference_number = generateRefNumber();
    const status = assigned_to ? 'assigned' : 'unassigned';
    // Solar cards have a sub-type: fault (default), install or rma
    const solar_kind = job_type === 'solar' ? (SOLAR_KINDS.includes(req.body.solar_kind) ? req.body.solar_kind : 'fault') : null;

    const result = db.prepare(`
      INSERT INTO jobs (reference_number, customer_id, assigned_to, description,
                        special_instructions, status, priority, created_by, created_at, updated_at, job_type, solar_kind)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      reference_number,
      customer_id || null,
      assigned_to || null,
      description || null,
      special_instructions || null,
      status,
      priority || 'normal',
      req.user.id,
      now,
      now,
      job_type,
      solar_kind
    );

    const job = db.prepare(`
      SELECT j.*,
             c.name as customer_name, c.phone as customer_phone, c.address as customer_address,
             v.description as vehicle_name,
             u.display_name as created_by_name
      FROM jobs j
      LEFT JOIN customers c ON j.customer_id = c.id
      LEFT JOIN vehicles v ON j.assigned_to = v.registration
      LEFT JOIN users u ON j.created_by = u.id
      WHERE j.id = ?
    `).get(result.lastInsertRowid);

    res.status(201).json(job);

    // Fire webhook: job_assigned creates a To-Do task
    // Only fire job_created if unassigned (avoids duplicate To-Do tasks)
    if (job.assigned_to) {
      fireWebhook('job_assigned', job);
    } else {
      fireWebhook('job_created', job);
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/jobs/:id/boq/read  { text } -> BOQ rows read from pasted text (nothing saved yet)
router.post('/:id/boq/read', (req, res) => {
  try {
    res.locals.audited = true; // only reads, nothing changes
    res.json(readBoq(String(req.body.text || '').slice(0, 50000), loadStock()));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/jobs/:id/boq -> the BOQ next to the stock the team used: { rows, extra }
router.get('/:id/boq', (req, res) => {
  try {
    const job = db.prepare('SELECT solar_json FROM jobs WHERE id = ?').get(req.params.id);
    if (!job) return res.status(404).json({ error: 'Job not found' });
    const used = db.prepare('SELECT code, description, qty FROM job_stock WHERE job_id = ?').all(req.params.id);
    res.json(compareBoq(parseSolarSafe(job.solar_json).boq || [], used));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/jobs/:id/make-rma — a solar fault needs a part back to the supplier:
// make an RMA/ticket card for the same customer, linked to this job, with the inverter details copied.
router.post('/:id/make-rma', blockIfClosed, (req, res) => {
  try {
    const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(req.params.id);
    if (!job) return res.status(404).json({ error: 'Job not found' });
    const from = parseSolarSafe(job.solar_json);
    const now = new Date().toISOString();
    const solar = mergeSolar('{}', {
      item: [from.make, from.model].filter(Boolean).join(' '), rma_serial: from.serial || '', rma_status: 'logged',
    }, now);
    solar.from_job_id = job.id;
    solar.from_ref = job.reference_number;
    const ref = generateRefNumber();
    const r = db.prepare(`
      INSERT INTO jobs (reference_number, customer_id, description, status, priority, created_by, created_at, updated_at,
                        job_type, solar_kind, solar_json)
      VALUES (?, ?, ?, 'in_progress', 'normal', ?, ?, ?, 'solar', 'rma', ?)
    `).run(ref, job.customer_id, `RMA for ${job.reference_number}: ${job.description || ''}`.trim(), req.user.id, now, now, JSON.stringify(solar));
    res.locals.action = `made RMA ticket ${ref} from ${job.reference_number}`;
    res.status(201).json(jobWithCustomer(r.lastInsertRowid));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
const parseSolarSafe = (j) => { try { return JSON.parse(j || '{}') || {}; } catch { return {}; } };

// PATCH /api/jobs/:id — update job
router.patch('/:id', blockIfClosed, blockIfInvoiced, (req, res) => {
  try {
    const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(req.params.id);
    if (!job) return res.status(404).json({ error: 'Job not found' });

    if (req.body.job_type !== undefined && !JOB_TYPES.includes(req.body.job_type)) {
      return res.status(400).json({ error: 'Unknown job type' });
    }
    if (req.body.solar_kind !== undefined && req.body.solar_kind !== null && !SOLAR_KINDS.includes(req.body.solar_kind)) {
      return res.status(400).json({ error: 'Unknown solar sub-type' });
    }
    const fields = ['customer_id', 'assigned_to', 'description', 'special_instructions', 'status', 'priority', 'job_type', 'solar_kind'];
    const updates = [];
    const values = [];

    // Solar details (inverter, fault types, RMA ticket): merged into the stored JSON
    if (req.body.solar && typeof req.body.solar === 'object') {
      let merged;
      try { merged = mergeSolar(job.solar_json, req.body.solar); } catch (e) { return res.status(400).json({ error: e.message }); }
      updates.push('solar_json = ?');
      values.push(JSON.stringify(merged));
      if (req.body.solar.boq !== undefined) res.locals.action = `saved BOQ (${merged.boq.length} items) on ${job.reference_number}`;
      if (req.body.solar.checklist) {
        const names = { coc: 'COC', sseg: 'SSEG / NERSA', photos: 'commissioning photos', handover: 'handover' };
        const ticks = Object.entries(req.body.solar.checklist).map(([k, v]) => `${v ? 'ticked' : 'unticked'} ${names[k] || k}`).join(', ');
        res.locals.action = `${ticks} on install checklist ${job.reference_number}`;
      }
      // RMA tickets: open while with the supplier, complete when closed
      if (req.body.solar.rma_status && req.body.status === undefined) {
        const closed = req.body.solar.rma_status === 'closed';
        if (closed && job.status !== 'complete') {
          updates.push('status = ?', 'completed_at = ?'); values.push('complete', new Date().toISOString());
        } else if (!closed && ['unassigned', 'complete'].includes(job.status)) {
          updates.push('status = ?', 'completed_at = ?'); values.push('in_progress', null);
        }
      }
    }

    for (const field of fields) {
      if (req.body[field] !== undefined) {
        updates.push(`${field} = ?`);
        values.push(req.body[field]);
      }
    }

    // Auto-set status when assigning
    if (req.body.assigned_to && !req.body.status && job.status === 'unassigned') {
      updates.push('status = ?');
      values.push('assigned');
    }

    // Set completed_at when marking complete/incomplete
    if (req.body.status === 'complete' || req.body.status === 'incomplete') {
      updates.push('completed_at = ?');
      values.push(new Date().toISOString());
    }

    if (updates.length === 0) return res.json(job);

    updates.push('updated_at = ?');
    values.push(new Date().toISOString());
    values.push(req.params.id);

    db.prepare(`UPDATE jobs SET ${updates.join(', ')} WHERE id = ?`).run(...values);

    const updated = db.prepare(`
      SELECT j.*,
             c.name as customer_name, c.phone as customer_phone, c.address as customer_address,
             v.description as vehicle_name,
             u.display_name as created_by_name
      FROM jobs j
      LEFT JOIN customers c ON j.customer_id = c.id
      LEFT JOIN vehicles v ON j.assigned_to = v.registration
      LEFT JOIN users u ON j.created_by = u.id
      WHERE j.id = ?
    `).get(req.params.id);

    res.json(updated);

    // Fire webhooks on relevant status changes
    if (req.body.assigned_to && req.body.assigned_to !== job.assigned_to) {
      fireWebhook('job_assigned', updated);
    }
    if (req.body.status === 'complete' && job.status !== 'complete') {
      fireWebhook('job_completed', updated);
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/jobs/:id — admin only. Hides the card; nothing is removed.
router.delete('/:id', requireAdmin, (req, res) => {
  setFlag(req, res, 'deleted_at', new Date().toISOString(), 'deleted job card');
});

// POST /api/jobs/:id/archive — put a card away
router.post('/:id/archive', blockIfClosed, (req, res) => {
  setFlag(req, res, 'archived_at', new Date().toISOString(), 'archived job card');
});

// POST /api/jobs/:id/restore — bring back an archived card (deleted ones: admin only)
router.post('/:id/restore', (req, res) => {
  const job = db.prepare('SELECT deleted_at FROM jobs WHERE id = ?').get(req.params.id);
  if (job?.deleted_at && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  setFlag(req, res, job?.deleted_at ? 'deleted_at' : 'archived_at', null, 'restored job card');
});

// GET /api/jobs/:id/history — who did what on this card
router.get('/:id/history', (req, res) => {
  const rows = db.prepare(
    `SELECT id, at, user_name, action, old_value, new_value FROM activity_log
     WHERE entity = 'job' AND entity_id = ? ORDER BY id DESC`
  ).all(req.params.id);
  res.json(rows);
});

// POST /api/jobs/:id/photos — upload photos
router.post('/:id/photos', blockIfClosed, blockIfInvoiced, upload.array('photos', 5), (req, res) => {
  try {
    const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(req.params.id);
    if (!job) return res.status(404).json({ error: 'Job not found' });

    const now = new Date().toISOString();
    const insertStmt = db.prepare(
      `INSERT INTO job_photos (job_id, filename, original_name, mime_type, size_bytes, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    );

    const photos = [];
    for (const file of req.files) {
      const result = insertStmt.run(
        req.params.id, file.filename, file.originalname, file.mimetype, file.size, now
      );
      photos.push(db.prepare('SELECT * FROM job_photos WHERE id = ?').get(result.lastInsertRowid));
    }

    res.status(201).json(photos);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/jobs/:id/photos/:photoId — delete single photo
router.delete('/:id/photos/:photoId', blockIfClosed, blockIfInvoiced, (req, res) => {
  try {
    const photo = db.prepare(
      'SELECT * FROM job_photos WHERE id = ? AND job_id = ? AND deleted_at IS NULL'
    ).get(req.params.photoId, req.params.id);

    if (!photo) return res.status(404).json({ error: 'Photo not found' });

    db.prepare('UPDATE job_photos SET deleted_at = ? WHERE id = ?')
      .run(new Date().toISOString(), req.params.photoId);
    res.locals.action = `removed photo ${photo.original_name}`;
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/jobs/:id/link-trip — link a trip to a job (and optionally complete it)
router.post('/:id/link-trip', blockIfClosed, blockIfInvoiced, (req, res) => {
  try {
    const { trip_id, complete } = req.body;
    if (!trip_id) return res.status(400).json({ error: 'trip_id is required' });

    const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(req.params.id);
    if (!job) return res.status(404).json({ error: 'Job not found' });

    const trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(trip_id);
    if (!trip) return res.status(404).json({ error: 'Trip not found' });

    // Check not already linked
    const existing = db.prepare(
      'SELECT * FROM job_trips WHERE job_id = ? AND trip_id = ?'
    ).get(req.params.id, trip_id);
    if (existing) return res.status(409).json({ error: 'Trip already linked to this job' });

    // Link the trip
    db.prepare(
      'INSERT INTO job_trips (job_id, trip_id) VALUES (?, ?)'
    ).run(req.params.id, trip_id);

    // Optionally mark job as complete
    const now = new Date().toISOString();
    if (complete) {
      db.prepare(
        'UPDATE jobs SET status = ?, completed_at = ?, updated_at = ? WHERE id = ?'
      ).run('complete', now, now, req.params.id);
    }

    // Fetch updated job for response + webhook
    const updated = db.prepare(`
      SELECT j.*,
             c.name as customer_name, c.phone as customer_phone, c.address as customer_address,
             u.display_name as created_by_name
      FROM jobs j
      LEFT JOIN customers c ON j.customer_id = c.id
      LEFT JOIN users u ON j.created_by = u.id
      WHERE j.id = ?
    `).get(req.params.id);

    // Auto-populate trip description from job details if currently empty
    if (!trip.user_description) {
      const parts = [updated.customer_name, job.description].filter(Boolean);
      const autoDesc = `${job.reference_number}: ${parts.join(' — ')}`;
      db.prepare('UPDATE trips SET user_description = ?, updated_at = ? WHERE id = ?')
        .run(autoDesc, now, trip_id);
    }

    // Fetch linked trips
    const linkedTrips = db.prepare(`
      SELECT t.id, t.trip_date, t.start_time, t.end_time,
             t.start_address, t.end_address, t.distance_km,
             t.registration
      FROM job_trips jt
      JOIN trips t ON jt.trip_id = t.id
      WHERE jt.job_id = ?
      ORDER BY t.start_time
    `).all(req.params.id);

    res.json({ ...updated, linked_trips: linkedTrips });

    // Fire webhook if job was completed
    if (complete && job.status !== 'complete') {
      fireWebhook('job_completed', updated);
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/jobs/:id/unlink-trip/:tripId — unlink a trip from a job
router.delete('/:id/unlink-trip/:tripId', blockIfClosed, blockIfInvoiced, (req, res) => {
  try {
    const link = db.prepare(
      'SELECT * FROM job_trips WHERE job_id = ? AND trip_id = ?'
    ).get(req.params.id, req.params.tripId);
    if (!link) return res.status(404).json({ error: 'Link not found' });

    db.prepare(
      'DELETE FROM job_trips WHERE job_id = ? AND trip_id = ?'
    ).run(req.params.id, req.params.tripId);

    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/jobs/:id/linked-trips — get trips linked to a job
router.get('/:id/linked-trips', (req, res) => {
  try {
    const trips = db.prepare(`
      SELECT t.id, t.trip_date, t.start_time, t.end_time,
             t.start_address, t.end_address, t.distance_km,
             t.registration, t.user_description
      FROM job_trips jt
      JOIN trips t ON jt.trip_id = t.id
      WHERE jt.job_id = ?
      ORDER BY t.start_time
    `).all(req.params.id);
    res.json(trips);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/jobs/:id/resend-webhook — manually re-fire n8n webhook for a job
router.post('/:id/resend-webhook', async (req, res) => {
  try {
    const job = db.prepare(`
      SELECT j.*,
             c.name as customer_name, c.phone as customer_phone,
             c.email as customer_email, c.address as customer_address
      FROM jobs j
      LEFT JOIN customers c ON j.customer_id = c.id
      WHERE j.id = ?
    `).get(req.params.id);

    if (!job) return res.status(404).json({ error: 'Job not found' });

    // Pick the most appropriate event for current job state
    let event;
    if (job.status === 'complete' || job.status === 'incomplete') {
      event = 'job_completed';
    } else if (job.assigned_to) {
      event = 'job_assigned';
    } else {
      event = 'job_created';
    }

    await fireWebhook(event, job);
    res.json({ ok: true, event, reference_number: job.reference_number });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ===== Job card sign-off =====

// GET /api/jobs/:id/day-trips?reg=CAW62064&date=2026-07-31 — one bakkie's trips that day, to pick from
//   -> { trips, prev_day, next_day }
router.get('/:id/day-trips', async (req, res) => {
  try {
    const { reg, date } = req.query;
    if (!reg || !date) return res.status(400).json({ error: 'reg and date are required' });
    // Car Track trips are normally fetched once a day (yesterday's). For today and yesterday,
    // fetch this bakkie's trips now so a job can be signed off the same day. Max 8 seconds;
    // if Car Track can't be reached, carry on with what is already saved.
    const yesterday = new Date(Date.now() - 86400000).toLocaleDateString('en-CA');
    if (date >= yesterday) {
      await Promise.race([
        syncTrips(date, date, [reg]).catch(() => {}),
        new Promise(r => setTimeout(r, 8000)),
      ]);
    }
    const linked = new Set(db.prepare('SELECT trip_id FROM job_trips WHERE job_id = ?')
      .all(req.params.id).map(r => r.trip_id));
    const trips = db.prepare(`
      SELECT id, registration, trip_date, start_time, end_time, start_address, end_address,
             start_lat, start_lng, end_lat, end_lng, distance_km
      FROM trips
      WHERE registration = ? AND trip_date = ? AND merged_into IS NULL
        AND (COALESCE(distance_km, 0) >= ${SHORT_KM} OR id IN (SELECT trip_id FROM job_trips WHERE job_id = ?))
      ORDER BY start_time
    `).all(reg, date, req.params.id).map(t => ({ ...withTimes(t), linked: linked.has(t.id) }));
    // Nearest days before/after that have real trips, so the arrows skip empty days
    const near = (op, order) => db.prepare(`
      SELECT trip_date FROM trips WHERE registration = ? AND trip_date ${op} ? AND merged_into IS NULL
        AND COALESCE(distance_km, 0) >= ${SHORT_KM}
      ORDER BY trip_date ${order} LIMIT 1`).get(reg, date)?.trip_date || null;
    res.json({ trips, prev_day: near('<', 'DESC'), next_day: near('>', 'ASC') });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/jobs/:id/signoff — stock, trips, travel/labour totals
router.get('/:id/signoff', (req, res) => {
  try {
    res.json(signoffSummary(req.params.id));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/jobs/:id/not-finished  { reason, note } — job stays open with a reason
router.post('/:id/not-finished', blockIfClosed, blockIfInvoiced, (req, res) => {
  try {
    const { reason, note } = req.body;
    if (!WAITING_REASONS[reason]) return res.status(400).json({ error: 'Pick a reason' });
    const job = db.prepare('SELECT status FROM jobs WHERE id = ?').get(req.params.id);
    if (!job) return res.status(404).json({ error: 'Job not found' });
    if (['unassigned', 'done', 'complete'].includes(job.status)) {
      return res.status(409).json({ error: 'This job is not with a team right now.' });
    }
    db.prepare(`UPDATE jobs SET status = 'waiting', waiting_reason = ?, waiting_note = ?, updated_at = ? WHERE id = ?`)
      .run(reason, note || null, new Date().toISOString(), req.params.id);
    res.locals.action = `not finished: ${WAITING_REASONS[reason]}`;
    res.json(jobWithCustomer(req.params.id));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Replace a job's stock list. Pulled and boot stock come from the Pastel list (have a code),
// or from a BOQ line that is not in the Pastel list (no code); Other is typed (code OTHER, optional price).
function saveStock(jobId, stock) {
  db.prepare('DELETE FROM job_stock WHERE job_id = ?').run(jobId);
  const add = db.prepare('INSERT INTO job_stock (job_id, code, description, qty, source, price) VALUES (?, ?, ?, ?, ?, ?)');
  for (const s of Array.isArray(stock) ? stock : []) {
    const qty = Number(s.qty);
    const source = STOCK_SOURCES.includes(s.source) ? s.source : 'pulled';
    const description = String(s.description || '').trim();
    const code = source === 'other' ? 'OTHER' : String(s.code || '');
    const price = source === 'other' && Number(s.price) > 0 ? Number(s.price) : null;
    if (description && qty > 0) add.run(jobId, code, description, qty, source, price);
  }
}

// POST /api/jobs/:id/finish  { work_done: [...], work_note, stock: [{code, description, qty, source, price}],
//                              trips: [{ id, role }], vehicle_reg, travel_from }   (role: to | stock | home | private; old trip_ids still work)
//   travel_from: office (from Electrical Pro) | customer (from the previous customer)
//   stock source: pulled | boot | other (other: typed description, optional price)
// The team signs the job off. It moves to "Ready to invoice" for the office.
router.post('/:id/finish', blockIfClosed, blockIfInvoiced, (req, res) => {
  try {
    const { work_done, work_note, stock = [], trip_ids = [], vehicle_reg } = req.body;
    const travel_from = ['office', 'customer'].includes(req.body.travel_from) ? req.body.travel_from : null;
    const trips = Array.isArray(req.body.trips) ? req.body.trips : trip_ids.map(id => ({ id, role: 'to' }));
    const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(req.params.id);
    if (!job) return res.status(404).json({ error: 'Job not found' });
    if (['unassigned', 'done', 'complete'].includes(job.status)) {
      return res.status(409).json({ error: 'This job is not with a team right now.' });
    }
    if (!Array.isArray(work_done) || work_done.length === 0) {
      return res.status(400).json({ error: 'Tick at least one "what was done" picture' });
    }
    if (work_done.includes('other') && !String(work_note || '').trim()) {
      return res.status(400).json({ error: 'You picked Other: write a short note about the work' });
    }
    const photos = db.prepare('SELECT COUNT(*) AS n FROM job_photos WHERE job_id = ? AND deleted_at IS NULL')
      .get(req.params.id).n;
    if (photos === 0) return res.status(400).json({ error: 'Take at least one photo of the finished work' });

    const now = new Date().toISOString();
    const saveAll = db.transaction(() => {
      // Stock: replace the list with what the team picked now
      saveStock(req.params.id, stock);
      // Trips: replace the links with what the team picked now, each with its role
      db.prepare('DELETE FROM job_trips WHERE job_id = ?').run(req.params.id);
      const link = db.prepare('INSERT OR IGNORE INTO job_trips (job_id, trip_id, role) VALUES (?, ?, ?)');
      for (const t of trips) link.run(req.params.id, t.id, TRIP_ROLES.includes(t.role) ? t.role : 'to');

      db.prepare(`
        UPDATE jobs SET status = 'done', work_done = ?, work_note = ?, vehicle_reg = ?, travel_from = ?,
               finished_at = ?, finished_by = ?, waiting_reason = NULL, waiting_note = NULL,
               sent_back_reason = NULL, updated_at = ?
        WHERE id = ?
      `).run(JSON.stringify(work_done), work_note || null, vehicle_reg || null, travel_from,
        now, req.user.display_name || req.user.username, now, req.params.id);
    });
    saveAll();

    res.locals.action = `signed off as finished (${stock.length} stock items, ${trips.length} trips)`;
    const updated = jobWithCustomer(req.params.id);
    res.json(updated);
    // n8n: put "DONE" in front of the To Do task title (task is NOT ticked yet)
    fireWebhook('job_done', updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/jobs/:id/invoiced — office typed it into Pastel: close the card and tick the To Do task
router.post('/:id/invoiced', blockIfClosed, blockIfInvoiced, (req, res) => {
  try {
    const job = db.prepare('SELECT status FROM jobs WHERE id = ?').get(req.params.id);
    if (!job) return res.status(404).json({ error: 'Job not found' });
    if (job.status !== 'done') return res.status(409).json({ error: 'Only signed-off jobs can be invoiced' });
    const now = new Date().toISOString();
    db.prepare(`UPDATE jobs SET status = 'complete', completed_at = ?, invoiced_at = ?, invoiced_by = ?, updated_at = ? WHERE id = ?`)
      .run(now, now, req.user.display_name || req.user.username, now, req.params.id);
    res.locals.action = 'invoiced and closed';
    const updated = jobWithCustomer(req.params.id);
    res.json(updated);
    fireWebhook('job_completed', updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/jobs/:id/signoff-edit  { work_done: [...], work_note, stock: [...] }
// The office corrects what the team signed off (wrong tile, typo, wrong stock) before invoicing.
router.post('/:id/signoff-edit', blockIfClosed, blockIfInvoiced, (req, res) => {
  try {
    const job = db.prepare('SELECT status, finished_at FROM jobs WHERE id = ?').get(req.params.id);
    if (!job) return res.status(404).json({ error: 'Job not found' });
    if (!job.finished_at || job.status !== 'done') return res.status(409).json({ error: 'Only signed-off jobs can be corrected' });
    const { work_done, work_note, stock } = req.body;
    if (!Array.isArray(work_done) || work_done.length === 0) return res.status(400).json({ error: 'Tick at least one "what was done"' });
    if (work_done.includes('other') && !String(work_note || '').trim()) return res.status(400).json({ error: 'Other needs a short note' });
    const before = db.prepare('SELECT COUNT(*) AS n FROM job_stock WHERE job_id = ?').get(req.params.id).n;
    db.transaction(() => {
      db.prepare('UPDATE jobs SET work_done = ?, work_note = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(work_done), String(work_note || '').trim() || null, new Date().toISOString(), req.params.id);
      if (Array.isArray(stock)) saveStock(req.params.id, stock);
    })();
    res.locals.action = `office corrected sign-off (work done${Array.isArray(stock) ? `, stock ${before} -> ${stock.length} items` : ''})`;
    res.json(signoffSummary(req.params.id));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/jobs/:id/send-back  { reason } — office sends a signed-off job back to the team
router.post('/:id/send-back', blockIfClosed, blockIfInvoiced, (req, res) => {
  try {
    const reason = String(req.body.reason || '').trim();
    if (!reason) return res.status(400).json({ error: 'Say why it is sent back' });
    const job = db.prepare('SELECT status FROM jobs WHERE id = ?').get(req.params.id);
    if (!job) return res.status(404).json({ error: 'Job not found' });
    if (job.status !== 'done') return res.status(409).json({ error: 'Only signed-off jobs can be sent back' });
    db.prepare(`UPDATE jobs SET status = 'in_progress', sent_back_reason = ?, updated_at = ? WHERE id = ?`)
      .run(reason, new Date().toISOString(), req.params.id);
    res.locals.action = `sent back to team: ${reason}`;
    res.json(jobWithCustomer(req.params.id));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/jobs/:id/lunch  { date: '2026-07-31', start: '12:00', end: '12:30' }
// Office adds a lunch the team forgot to log (for this job's team)
router.post('/:id/lunch', blockIfClosed, blockIfInvoiced, (req, res) => {
  try {
    const job = db.prepare('SELECT assigned_to FROM jobs WHERE id = ?').get(req.params.id);
    const lead = leadFor(job?.assigned_to);
    if (!lead) return res.status(409).json({ error: 'This job has no team' });
    const { date, start, end } = req.body;
    const hm = /^\d\d:\d\d$/;
    if (!/^\d{4}-\d\d-\d\d$/.test(date || '') || !hm.test(start || '') || !hm.test(end || '') || end <= start) {
      return res.status(400).json({ error: 'Give a day, a start time and a later end time' });
    }
    db.prepare('INSERT INTO team_breaks (team_lead, day, start_at, end_at, created_by) VALUES (?, ?, ?, ?, ?)')
      .run(lead, date, `${date}T${start}:00+02:00`, `${date}T${end}:00+02:00`, req.user.display_name || req.user.username);
    res.locals.action = `lunch added for ${lead}'s team: ${date} ${start}-${end}`;
    res.json(signoffSummary(req.params.id));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/jobs/:id/lunch/:lunchId — office removes a wrong lunch entry
router.delete('/:id/lunch/:lunchId', blockIfClosed, blockIfInvoiced, (req, res) => {
  try {
    const job = db.prepare('SELECT assigned_to FROM jobs WHERE id = ?').get(req.params.id);
    const b = db.prepare('SELECT * FROM team_breaks WHERE id = ? AND team_lead = ?').get(req.params.lunchId, leadFor(job?.assigned_to));
    if (!b) return res.status(404).json({ error: 'Lunch not found' });
    db.prepare('DELETE FROM team_breaks WHERE id = ?').run(b.id);
    res.locals.action = `lunch removed for ${b.team_lead}'s team: ${b.start_at.slice(0, 16)} to ${(b.end_at || 'open').slice(0, 16)}`;
    res.json(signoffSummary(req.params.id));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/jobs/:id/reopen — admin only: undo "invoiced", the card goes back to Ready to invoice
router.post('/:id/reopen', requireAdmin, blockIfClosed, (req, res) => {
  try {
    const job = db.prepare('SELECT invoiced_at FROM jobs WHERE id = ?').get(req.params.id);
    if (!job?.invoiced_at) return res.status(409).json({ error: 'This card is not invoiced' });
    db.prepare(`UPDATE jobs SET status = 'done', invoiced_at = NULL, invoiced_by = NULL, completed_at = NULL, updated_at = ? WHERE id = ?`)
      .run(new Date().toISOString(), req.params.id);
    res.locals.action = 'reopened invoiced card';
    res.json(jobWithCustomer(req.params.id));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Multer error handler
router.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'File too large (max 10MB)' });
    }
    if (err.code === 'LIMIT_FILE_COUNT') {
      return res.status(400).json({ error: 'Too many files (max 5)' });
    }
    return res.status(400).json({ error: err.message });
  }
  if (err.message === 'Only image files are allowed') {
    return res.status(400).json({ error: err.message });
  }
  next(err);
});

export default router;
