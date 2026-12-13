// Turns one activity log entry into one short line for the job card History.
// The full before/after detail stays in the activity log; the screen only shows the summary,
// e.g. "Status: Assigned → In progress" or "RMA: Sent → Fitted".
import { STATUS_LABEL, typeLabel, solarKindLabel, rmaStepLabel } from './jobTypes.js';

const CHECK_LABEL = { coc: 'COC', sseg: 'SSEG / NERSA', photos: 'Commissioning photos', handover: 'Handover' };
const SKIP = new Set(['updated_at', 'completed_at', 'finished_at', 'invoiced_at', 'archived_at', 'deleted_at',
  'todo_task_id', 'webhook_sent_at', 'status_changed_at']);
const NAMES = {
  description: 'Job description', special_instructions: 'Instructions', customer_id: 'Customer',
  priority: 'Priority', waiting_reason: 'Waiting reason', waiting_note: 'Waiting note', work_done: 'Work done',
  work_note: 'Work note', vehicle_reg: 'Bakkie', sent_back_reason: 'Sent back reason',
};

const parse = (v) => { try { return typeof v === 'string' ? JSON.parse(v) : (v || {}); } catch { return {}; } };
const arrow = (label, a, b) => `${label}: ${a || 'none'} → ${b || 'none'}`;

// What changed inside the solar details
function solarChanges(oldJson, newJson) {
  const a = parse(oldJson), b = parse(newJson), out = [];
  if (a.rma_status !== b.rma_status) out.push(arrow('RMA', a.rma_status && rmaStepLabel(a.rma_status), rmaStepLabel(b.rma_status)));
  if (JSON.stringify(a.boq || []) !== JSON.stringify(b.boq || [])) out.push(`BOQ saved (${(b.boq || []).length} items)`);
  const ca = a.checklist || {}, cb = b.checklist || {};
  for (const k of Object.keys(CHECK_LABEL)) {
    if (Boolean(ca[k]) !== Boolean(cb[k])) out.push(`${CHECK_LABEL[k]} ${cb[k] ? 'ticked' : 'unticked'}`);
  }
  if (JSON.stringify(a.fault_types || []) !== JSON.stringify(b.fault_types || [])) out.push('Fault type changed');
  const other = ['supplier', 'item', 'rma_serial', 'ticket_no', 'sent_date', 'courier', 'fault_note'].filter(k => (a[k] || '') !== (b[k] || ''));
  if (other.length) out.push('Solar details changed');
  return out;
}

export function historyLine(h) {
  const action = String(h.action || '');
  // Entries that already say what happened: drop the job number at the end (it's this card)
  if (!/^changed job$/.test(action)) {
    return action.replace(/\s+(on|of|from)?\s*(install checklist\s+)?EP-\d{4}-\d+$/i, '').replace(/^./, c => c.toUpperCase());
  }
  const before = parse(h.old_value), after = parse(h.new_value), parts = [];
  for (const k of Object.keys(after)) {
    if (SKIP.has(k)) continue;
    if (k === 'status') parts.push(arrow('Status', STATUS_LABEL[before[k]] || before[k], STATUS_LABEL[after[k]] || after[k]));
    else if (k === 'assigned_to') parts.push(arrow('Team', before[k], after[k]));
    else if (k === 'job_type') parts.push(arrow('Type', before[k] && typeLabel(before[k]), typeLabel(after[k])));
    else if (k === 'solar_kind') parts.push(arrow('Solar type', before[k] && solarKindLabel(before[k]), solarKindLabel(after[k])));
    else if (k === 'solar_json') parts.push(...solarChanges(before[k], after[k]));
    else parts.push(`${NAMES[k] || k.replace(/_/g, ' ')} changed`);
  }
  return parts.length ? parts.join(' · ') : 'Changed job';
}
