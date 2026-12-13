// Lunch breaks per team per day, and the list of active teams.
import db from '../db.js';
import { teamOf } from './pinGuard.js';

// Active teams with their helpers: [{ id, lead, helpers: [...] }]
export function activeTeams() {
  const teams = db.prepare('SELECT id, lead FROM teams WHERE archived_at IS NULL ORDER BY lead').all();
  const members = db.prepare('SELECT team_id, name FROM team_members').all();
  return teams.map(t => ({ ...t, helpers: members.filter(m => m.team_id === t.id).map(m => m.name) }));
}

// The team lead for whoever a job is assigned to (lead or helper), or null
export const leadFor = (name) => (name ? teamOf(name, activeTeams())?.lead || null : null);

// Now, as South African local time "2026-12-13T12:05:00+02:00", and today's date "2026-12-13"
export function saNow(d = new Date()) {
  const local = new Date(d.getTime() + 2 * 3600 * 1000).toISOString().slice(0, 19);
  return { at: `${local}+02:00`, day: local.slice(0, 10) };
}

export const lunchesFor = (lead, days) => (!lead || !days.length) ? [] : db.prepare(`
  SELECT id, team_lead, day, start_at, end_at, created_by FROM team_breaks
  WHERE team_lead = ? AND day IN (${days.map(() => '?').join(',')}) ORDER BY start_at
`).all(lead, ...days);

export const openLunch = (lead) =>
  db.prepare('SELECT * FROM team_breaks WHERE team_lead = ? AND end_at IS NULL ORDER BY id DESC LIMIT 1').get(lead);
