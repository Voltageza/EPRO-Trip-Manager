// Electrical teams. A team is named after the electrician who leads it.
// Anyone signed in can see teams; only an admin can change them.
// Removing a team archives it, so old job cards still show who did the work.
import { Router } from 'express';
import db from '../db.js';
import { requireAdmin } from '../middleware/auth.js';

const router = Router();
const now = () => new Date().toISOString();

// Everyone already in an active team (as lead or helper)
function busyNames() {
  const leads = db.prepare('SELECT lead FROM teams WHERE archived_at IS NULL').all().map(r => r.lead);
  const helpers = db.prepare(`SELECT m.name FROM team_members m JOIN teams t ON t.id = m.team_id
                              WHERE t.archived_at IS NULL`).all().map(r => r.name);
  return new Set([...leads, ...helpers]);
}

function isElectrician(name) {
  return !!db.prepare('SELECT 1 FROM electricians WHERE name = ? AND is_active = 1').get(name);
}

function teamWithHelpers(id) {
  const team = db.prepare('SELECT * FROM teams WHERE id = ?').get(id);
  if (!team) return null;
  team.helpers = db.prepare('SELECT name FROM team_members WHERE team_id = ? ORDER BY name').all(id).map(r => r.name);
  return team;
}

// GET /api/teams — active teams with their helpers
router.get('/', (req, res) => {
  const ids = db.prepare('SELECT id FROM teams WHERE archived_at IS NULL ORDER BY lead').all();
  res.json(ids.map(r => teamWithHelpers(r.id)));
});

// POST /api/teams { lead } — new team named after the chosen electrician
router.post('/', requireAdmin, (req, res) => {
  const lead = String(req.body.lead || '').trim();
  if (!isElectrician(lead)) return res.status(400).json({ error: 'Choose an electrician from the list' });
  if (busyNames().has(lead)) return res.status(409).json({ error: `${lead} is already in a team` });
  const result = db.prepare('INSERT INTO teams (lead, created_at) VALUES (?, ?)').run(lead, now());
  res.locals.action = `created team ${lead}`;
  res.status(201).json(teamWithHelpers(result.lastInsertRowid));
});

// POST /api/teams/:id/helpers { name } — add a helper
router.post('/:id/helpers', requireAdmin, (req, res) => {
  const team = teamWithHelpers(req.params.id);
  if (!team || team.archived_at) return res.status(404).json({ error: 'Team not found' });
  const name = String(req.body.name || '').trim();
  if (!isElectrician(name)) return res.status(400).json({ error: 'Choose an electrician from the list' });
  if (busyNames().has(name)) return res.status(409).json({ error: `${name} is already in a team` });
  db.prepare('INSERT INTO team_members (team_id, name) VALUES (?, ?)').run(team.id, name);
  res.locals.action = `added ${name} to team ${team.lead}`;
  res.json(teamWithHelpers(team.id));
});

// DELETE /api/teams/:id/helpers/:name — remove a helper
router.delete('/:id/helpers/:name', requireAdmin, (req, res) => {
  const team = teamWithHelpers(req.params.id);
  if (!team || team.archived_at) return res.status(404).json({ error: 'Team not found' });
  const result = db.prepare('DELETE FROM team_members WHERE team_id = ? AND name = ?').run(team.id, req.params.name);
  if (result.changes === 0) return res.status(404).json({ error: 'Not a helper in this team' });
  res.locals.action = `removed ${req.params.name} from team ${team.lead}`;
  res.json(teamWithHelpers(team.id));
});

// POST /api/teams/:id/archive — remove a team from the list (kept in the database)
router.post('/:id/archive', requireAdmin, (req, res) => {
  const team = teamWithHelpers(req.params.id);
  if (!team || team.archived_at) return res.status(404).json({ error: 'Team not found' });
  db.prepare('UPDATE teams SET archived_at = ? WHERE id = ?').run(now(), team.id);
  res.locals.action = `removed team ${team.lead}`;
  res.json({ ok: true });
});

export default router;
