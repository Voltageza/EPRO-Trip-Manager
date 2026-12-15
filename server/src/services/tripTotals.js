// How the trips on a signed-off job add up. Kept apart so it can be tested on its own.
//
// Each trip linked to a job has a role:
//   'to'      = a trip that ENDS at the customer. Labour is counted from its arrival
//               until the bakkie drives off again.
//   'stock'   = a trip to the office or a supplier to fetch stock. Travel only.
//   'home'    = back to the office after the last job of the day. Travel only.
//   'private' = a trip that ends at a PRIVATE stop (shop, food, own errand).
//               Jaco's rule (Dec 15): the DRIVE still counts as travel on the customer's job;
//               only the time STOPPED there counts on no job.
// Travel (time and km) = all trips, private ones included. Only 'to' trips add labour.
// Lunch: any lunch break that falls inside customer labour time is taken off the labour.
export const TRIP_ROLES = ['to', 'stock', 'home', 'private'];

// Car Track time "2026-07-31 23:36:23+02" or an ISO time -> milliseconds
export function toMs(t) {
  if (t == null || t === '') return null;
  if (typeof t === 'number') return t;
  const iso = String(t).replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00');
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

// Minutes where two time windows overlap (0 if they don't)
export function overlapMin(aStart, aEnd, bStart, bEnd) {
  const ms = Math.min(aEnd, bEnd) - Math.max(aStart, bStart);
  return ms > 0 ? Math.round(ms / 60000) : 0;
}

// trips:   [{ role, distance_km, travel_min, labour_min, end_time, next_start }]
// lunches: [{ start_at, end_at }]  (a lunch with no end yet is ignored)
export function tripTotals(trips, lunches = []) {
  const round1 = (n) => Math.round(n * 10) / 10;
  const part = (list) => ({
    km: round1(list.reduce((n, t) => n + (t.distance_km || 0), 0)),
    travel_min: list.reduce((n, t) => n + (t.travel_min || 0), 0),
  });
  const roleOf = (t) => (TRIP_ROLES.includes(t.role) ? t.role : 'to');
  const to = trips.filter(t => roleOf(t) === 'to');
  const priv = trips.filter(t => roleOf(t) === 'private');
  const breaks = lunches
    .map(l => [toMs(l.start_at), toMs(l.end_at)])
    .filter(([s, e]) => s != null && e != null && e > s);

  // Labour per customer visit, less any lunch inside that visit
  let labour = 0, lunch = 0;
  for (const t of to) {
    const visit = t.labour_min || 0;
    const from = toMs(t.end_time), until = toMs(t.next_start);
    const eaten = (from != null && until != null)
      ? Math.min(visit, breaks.reduce((n, [s, e]) => n + overlapMin(from, until, s, e), 0))
      : 0;
    labour += visit - eaten;
    lunch += eaten;
  }

  const all = part(trips);
  return {
    km: all.km,
    travel_min: all.travel_min,
    labour_min: labour,
    lunch_min: lunch,
    // The drive to a private stop is on the way to the customer: show it under Travel to customer
    to: part([...to, ...priv]),
    stock: part(trips.filter(t => roleOf(t) === 'stock')),
    home: part(trips.filter(t => roleOf(t) === 'home')),
    private: { count: priv.length, stop_min: priv.reduce((n, t) => n + (t.labour_min || 0), 0) },
  };
}
