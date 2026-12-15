// The five job card types and the colour square each one gets on the board.
export const JOB_TYPES = [
  { id: 'electrical',  label: 'Electrical' },
  { id: 'solar',       label: 'Solar' },
  { id: 'workshop',    label: 'Workshop' },
  { id: 'third_party', label: '3rd Party' },
  { id: 'breakdown',   label: 'Break Downs' },
];

export const typeLabel = (id) => JOB_TYPES.find(t => t.id === id)?.label || 'Electrical';

export const STATUS_LABEL = {
  unassigned: 'Unassigned', assigned: 'Assigned', in_progress: 'In progress',
  complete: 'Complete', incomplete: 'Incomplete',
  waiting: 'Not finished yet', done: 'Done, waiting for office',
};

// "Not finished yet" reasons: icon name (see components/Icon.jsx) + words (the team taps one)
export const WAITING_REASONS = [
  { id: 'need_stock',  icon: 'box', label: 'Need stock' },
  { id: 'tomorrow',    icon: 'moon', label: 'Carry on tomorrow' },
  { id: 'no_customer', icon: 'door', label: 'Customer not there' },
  { id: 'other',       icon: 'help', label: 'Other' },
];
export const waitingLabel = (id) => WAITING_REASONS.find(r => r.id === id)?.label || '';

// "What was done" tiles on sign-off (the team may tick more than one)
export const WORK_DONE = [
  { id: 'repaired',   icon: 'wrench', label: 'Fault found and repaired' },
  { id: 'installed',  icon: 'plug', label: 'Installed' },
  { id: 'service',    icon: 'clipboard', label: 'Service' },
  { id: 'inspected',  icon: 'search', label: 'Inspected / tested' },
  { id: 'solar',      icon: 'sun', label: 'Solar / inverter work' },
  { id: 'made_safe',  icon: 'alert', label: 'Made safe, more work needed' },
  { id: 'other',      icon: 'help', label: 'Other (write a short note)' },
];
export const workDoneLabel = (id) => WORK_DONE.find(w => w.id === id)?.label || id;

// Where stock used on a job came from (the three tiles on the stock step)
export const STOCK_SOURCES = [
  { id: 'pulled', icon: 'box', label: 'Stock pulled', hint: 'Taken from the store for this job' },
  { id: 'boot',   icon: 'truck', label: 'Boot stock',   hint: 'From the bakkie: put it back' },
  { id: 'other',  icon: 'cart', label: 'Other',        hint: 'Bought in town or from the customer' },
];
export const stockSourceLabel = (id) => STOCK_SOURCES.find(s => s.id === id)?.label || 'Stock pulled';

// Trip step blocks. 'labour' is worked out, not picked.
//   to    = trips that END at the customer (labour counts from each arrival until the bakkie drives off)
//   home  = back to the office after the last job (travel only)
//   stock = to the office or a supplier to fetch stock (travel only)
export const TRIP_BLOCKS = [
  { id: 'to',     icon: 'truck', label: 'Travel to customer', hint: 'Trips that end here' },
  { id: 'labour', icon: 'clock', label: 'At customer',        hint: 'Labour, worked out' },
  { id: 'home',   icon: 'home', label: 'Back to office',     hint: 'Only after the last job' },
  { id: 'stock',  icon: 'box', label: 'Fetch stock',        hint: 'Office or supplier' },
  { id: 'private', icon: 'cup', label: 'Private stop',      hint: 'Shop, food: stop time on no job' },
];
export const tripBlockOf = (role) => TRIP_BLOCKS.find(b => b.id === (role || 'to')) || TRIP_BLOCKS[0];

// Same rule as the server (server/src/services/tripTotals.js): every trip is travel (the drive to a
// private stop too); only the time stopped at a private stop is on no job. Only 'to' trips add labour. (Lunch is taken off labour on the server, from the team's lunch log.)
export function tripTotals(trips) {
  const r1 = (n) => Math.round(n * 10) / 10;
  const part = (list) => ({ km: r1(list.reduce((n, t) => n + (t.distance_km || 0), 0)), travel_min: list.reduce((n, t) => n + (t.travel_min || 0), 0) });
  const role = (t) => (['to', 'stock', 'home', 'private'].includes(t.role) ? t.role : 'to');
  const priv = trips.filter(t => role(t) === 'private');
  return {
    ...part(trips),
    labour_min: trips.filter(t => role(t) === 'to').reduce((n, t) => n + (t.labour_min || 0), 0),
    // The drive to a private stop is on the way to the customer: show it under Travel to customer
    to: part(trips.filter(t => role(t) === 'to' || role(t) === 'private')),
    stock: part(trips.filter(t => role(t) === 'stock')),
    home: part(trips.filter(t => role(t) === 'home')),
    private: { count: priv.length, stop_min: priv.reduce((n, t) => n + (t.labour_min || 0), 0) },
  };
}

// A short stop (under 30 min) after a trip might be a private stop (shop, food): the app asks
export const SHORT_STOP_MIN = 30;
export const looksLikePrivateStop = (t) => t.labour_min != null && t.labour_min > 0 && t.labour_min < SHORT_STOP_MIN;

// Minutes as "2 h 15 min"
export const hoursText = (min) => {
  if (min == null) return '-';
  const h = Math.floor(min / 60), m = min % 60;
  return h ? `${h} h ${m} min` : `${m} min`;
};

// "Open" = someone is busy with it (assigned or in progress)
// "Not finished yet" (waiting) is still open: it stays with the team
export const isOpen = (job) => ['assigned', 'in_progress', 'waiting'].includes(job.status);

// Which board square a job card belongs to.
// teamNames: everyone in an active team (leads and helpers).
//  - Break Downs job type (urgent)              -> Break Downs, even before a team is picked
//  - Solar RMA / ticket                          -> Solar (no team needed)
//  - no electrician yet                         -> Unassigned Jobs
//  - given to the old "Breakdown" name          -> Break Downs
//  - electrical, but its electrician has no team -> Unassigned Jobs
//  - signed off by the team                      -> Ready to invoice
//  - otherwise                                   -> its own job type
export function pageOf(job, teamNames) {
  if (job.status === 'done') return 'ready';
  const who = (job.assigned_to || '').trim();
  if (job.job_type === 'breakdown') return 'breakdown';
  // Solar RMA tickets are office work (with the supplier): they stay on the Solar page without a team
  if (job.job_type === 'solar' && job.solar_kind === 'rma') return 'solar';
  if (job.status === 'unassigned' || !who) return 'unallocated';
  if (who.toLowerCase() === 'breakdown') return 'breakdown';
  const type = job.job_type || 'electrical';
  if (type === 'electrical' && !teamNames.has(who)) return 'unallocated';
  return type;
}

export const teamNamesOf = (teams) => new Set(teams.flatMap(t => [t.lead, ...t.helpers]));

// Google Maps link that shows the trip as a route from where it started to where it ended.
// Uses GPS points from Car Track when there are any, otherwise the addresses.
export function tripMapUrl(t) {
  const point = (lat, lng, addr) => (lat && lng) ? `${lat},${lng}` : (addr || '');
  const from = point(t.start_lat, t.start_lng, t.start_address);
  const to = point(t.end_lat, t.end_lng, t.end_address);
  if (!from || !to) return null;
  return `https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=${encodeURIComponent(from)}&destination=${encodeURIComponent(to)}`;
}

// ---- Solar sub-types (same rules as server/src/services/solar.js) ----
export const SOLAR_KINDS = [
  { id: 'fault',   label: 'Faults / issues' },
  { id: 'install', label: 'Installations' },
  { id: 'rma',     label: 'RMA / tickets' },
];
export const solarKindOf = (job) => job.solar_kind || 'fault';
export const solarKindLabel = (id) => SOLAR_KINDS.find(k => k.id === id)?.label || 'Faults / issues';
export const FAULT_TYPES = [
  { id: 'no_output', label: 'No output' },
  { id: 'battery',   label: 'Battery' },
  { id: 'comms',     label: 'Comms / app' },
  { id: 'tripping',  label: 'Tripping' },
  { id: 'other',     label: 'Other' },
];
export const RMA_STEPS = [
  { id: 'logged',   label: 'Logged' },
  { id: 'sent',     label: 'Sent' },
  { id: 'awaiting', label: 'Awaiting replacement' },
  { id: 'received', label: 'Received' },
  { id: 'fitted',   label: 'Fitted' },
  { id: 'closed',   label: 'Closed' },
];
export const rmaStepLabel = (id) => RMA_STEPS.find(s => s.id === id)?.label || 'Logged';
export const RMA_WAIT_DAYS = 14; // flag RMAs with the supplier longer than this
export const parseSolar = (job) => { try { return JSON.parse(job.solar_json || '{}') || {}; } catch { return {}; } };
export function rmaDaysWaiting(s, now = Date.now()) {
  if (!['sent', 'awaiting'].includes(s.rma_status) || !s.rma_status_at) return null;
  return Math.floor((now - Date.parse(s.rma_status_at)) / 86400000);
}

// Where the team drove from to get to this customer (asked on the trip step)
export const TRAVEL_FROM = [
  { id: 'office',   icon: 'home', label: 'From Electrical Pro' },
  { id: 'customer', icon: 'pin',  label: 'From previous customer' },
];
export const travelFromLabel = (id) => TRAVEL_FROM.find(t => t.id === id)?.label || '';
