// Small rules for the electricians' field app, kept apart so they can be tested on their own.

// A PIN is exactly 4 digits
export const isValidPin = (pin) => /^\d{4}$/.test(String(pin ?? ''));

// Stops someone guessing PINs: after `maxTries` wrong PINs for one name,
// that name is locked for `lockMs` (default 5 minutes). A right PIN clears the count.
export function createPinGuard({ maxTries = 5, lockMs = 5 * 60 * 1000, now = () => Date.now() } = {}) {
  const tries = new Map(); // name -> { count, lockedUntil }
  const key = (name) => String(name).toLowerCase();
  return {
    // milliseconds left on the lock, 0 if not locked
    lockedFor(name) {
      const t = tries.get(key(name));
      if (!t?.lockedUntil) return 0;
      const left = t.lockedUntil - now();
      if (left <= 0) { tries.delete(key(name)); return 0; }
      return left;
    },
    // record a wrong PIN; returns true when this try locked the name
    fail(name) {
      const t = tries.get(key(name)) || { count: 0, lockedUntil: 0 };
      t.count += 1;
      if (t.count >= maxTries) { t.lockedUntil = now() + lockMs; t.count = 0; }
      tries.set(key(name), t);
      return t.lockedUntil > now();
    },
    success(name) { tries.delete(key(name)); },
  };
}

// The team a person belongs to (as lead or helper). teams = [{ id, lead, helpers: [...] }]
export function teamOf(name, teams) {
  return teams.find(t => t.lead === name || t.helpers.includes(name)) || null;
}

// May this team see / sign off this job? Only jobs given to someone in the team.
export function jobBelongsToTeam(job, team) {
  if (!job || !team || !job.assigned_to) return false;
  return job.assigned_to === team.lead || team.helpers.includes(job.assigned_to);
}

// Job statuses a team works on (not unassigned, not already signed off)
export const TEAM_STATUSES = ['assigned', 'in_progress', 'waiting'];
