// The electricians' field app (/field): tap your name, type your 4-digit PIN,
// then see and sign off ONLY your own team's jobs.
// Field sign-ins get their own kind of token, which the office screens do not accept.
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import db from '../db.js';
import config from '../config.js';
import jobsRouter from './jobs.js';
import stockRouter from './stock.js';
import { getVehicles } from '../services/vehicleSync.js';
import { logActivity } from '../services/activityLog.js';
import { activeTeams, saNow, lunchesFor, openLunch } from '../services/lunch.js';
import { createPinGuard, isValidPin, teamOf, jobBelongsToTeam, TEAM_STATUSES } from '../services/pinGuard.js';

const router = Router();
const guard = createPinGuard();       // 5 wrong PINs -> that name is locked for 5 minutes
const TOKEN_HOURS = '16h';            // one working day; then sign in again

const findElectrician = (name) =>
  db.prepare('SELECT id, name, pin_hash FROM electricians WHERE name = ? AND is_active = 1').get(name);

// GET /api/field/people — the name tiles on the sign-in screen:
// electricians who have a PIN and are in a team (names only)
router.get('/people', (req, res) => {
  const teams = activeTeams();
  const withPin = db.prepare('SELECT name FROM electricians WHERE is_active = 1 AND pin_hash IS NOT NULL ORDER BY name').all();
  res.json(withPin
    .map(e => ({ name: e.name, team: teamOf(e.name, teams)?.lead || null }))
    .filter(p => p.team));
});

// POST /api/field/login  { name, pin }
router.post('/login', async (req, res) => {
  res.locals.audited = true; // logged by hand below (never with the PIN)
  const name = String(req.body.name || '');
  const pin = String(req.body.pin || '');

  const wait = guard.lockedFor(name);
  if (wait) return res.status(429).json({ error: `Too many wrong PINs. Wait ${Math.ceil(wait / 60000)} min.` });

  const elec = findElectrician(name);
  const team = elec && teamOf(elec.name, activeTeams());
  const ok = elec?.pin_hash && team && isValidPin(pin) && await bcrypt.compare(pin, elec.pin_hash);
  if (!ok) {
    const locked = guard.fail(name);
    logActivity({ actor: name || 'unknown', action: locked ? 'field app: wrong PIN, locked 5 min' : 'field app: wrong PIN', entity: 'electrician', entityId: elec?.id });
    return res.status(401).json({ error: 'Wrong PIN' });
  }
  guard.success(name);
  logActivity({ actor: elec.name, action: 'signed in on the field app', entity: 'electrician', entityId: elec.id });
  const token = jwt.sign({ field: true, name: elec.name }, config.jwt.secret, { expiresIn: TOKEN_HOURS });
  res.json({ token, name: elec.name, team });
});

// Everything below needs a field sign-in
function requireField(req, res, next) {
  const header = req.headers.authorization || '';
  try {
    const payload = jwt.verify(header.replace(/^Bearer /, ''), config.jwt.secret);
    if (!payload.field) throw new Error('not a field token');
    const elec = findElectrician(payload.name);
    const team = elec?.pin_hash && teamOf(elec.name, activeTeams());
    if (!team) throw new Error('no longer allowed');
    req.user = { id: null, username: elec.name, display_name: elec.name, role: 'field' };
    req.fieldTeam = team;
    next();
  } catch {
    res.status(401).json({ error: 'Please sign in again' });
  }
}
router.use(requireField);

// GET /api/field/my-jobs — my team and its open jobs
router.get('/my-jobs', (req, res) => {
  const team = req.fieldTeam;
  const names = [team.lead, ...team.helpers];
  const jobs = db.prepare(`
    SELECT j.*, c.name AS customer_name, c.phone AS customer_phone, c.address AS customer_address
    FROM jobs j LEFT JOIN customers c ON c.id = j.customer_id
    WHERE j.deleted_at IS NULL AND j.archived_at IS NULL
      AND j.status IN (${TEAM_STATUSES.map(() => '?').join(',')})
      AND j.assigned_to IN (${names.map(() => '?').join(',')})
    ORDER BY j.created_at
  `).all(...TEAM_STATUSES, ...names);
  res.json({ name: req.user.display_name, team, jobs });
});

// Lunch for my team today. GET -> { open, today: [...] }
router.get('/lunch', (req, res) => {
  const lead = req.fieldTeam.lead;
  res.json({ open: openLunch(lead) || null, today: lunchesFor(lead, [saNow().day]) });
});

// POST /api/field/lunch/start and /lunch/end — the big Lunch button on the home screen
router.post('/lunch/start', (req, res) => {
  const lead = req.fieldTeam.lead;
  if (openLunch(lead)) return res.status(409).json({ error: 'Lunch already started' });
  const now = saNow();
  db.prepare('INSERT INTO team_breaks (team_lead, day, start_at, created_by) VALUES (?, ?, ?, ?)')
    .run(lead, now.day, now.at, req.user.display_name);
  res.locals.action = `lunch started (${lead}'s team)`;
  res.json({ open: openLunch(lead), today: lunchesFor(lead, [now.day]) });
});
router.post('/lunch/end', (req, res) => {
  const lead = req.fieldTeam.lead;
  const open = openLunch(lead);
  if (!open) return res.status(409).json({ error: 'No lunch started' });
  db.prepare('UPDATE team_breaks SET end_at = ? WHERE id = ?').run(saNow().at, open.id);
  res.locals.action = `lunch ended (${lead}'s team)`;
  res.json({ open: null, today: lunchesFor(lead, [saNow().day]) });
});

// Stock list and bakkies, for the sign-off steps
router.use('/stock', stockRouter);
router.get('/vehicles', (req, res) => res.json(
  getVehicles().map(({ registration, description, is_active }) => ({ registration, description, is_active }))));

// Job card actions the field app may use. Anything else is refused.
const ALLOWED = [
  ['GET', /^\/\d+$/], ['GET', /^\/\d+\/signoff$/], ['GET', /^\/\d+\/day-trips$/],
  ['POST', /^\/\d+\/photos$/], ['POST', /^\/\d+\/not-finished$/], ['POST', /^\/\d+\/finish$/],
];
router.use('/jobs', (req, res, next) => {
  if (!ALLOWED.some(([m, re]) => m === req.method && re.test(req.path))) {
    return res.status(403).json({ error: 'Not allowed from the field app' });
  }
  const id = req.path.split('/')[1];
  const job = db.prepare('SELECT assigned_to FROM jobs WHERE id = ?').get(id);
  if (!jobBelongsToTeam(job, req.fieldTeam)) {
    return res.status(403).json({ error: 'This job is not for your team' });
  }
  next();
}, jobsRouter);

export default router;
