import { cleanBoq } from './boq.js';
// Solar job cards: sub-types (Faults, Installations, RMA/tickets) and their details.
// The details are kept as JSON on the job (jobs.solar_json). Kept apart so it can be tested.

export const SOLAR_KINDS = ['fault', 'install', 'rma'];

// RMA / supplier ticket steps, in order
export const RMA_STEPS = ['logged', 'sent', 'awaiting', 'received', 'fitted', 'closed'];

// An RMA that has been with the supplier longer than this is flagged
export const RMA_WAIT_DAYS = 14;

// Fields the office may fill in (anything else sent is ignored)
const TEXT_FIELDS = [
  // fault: what is installed
  'make', 'model', 'serial', 'battery', 'panels', 'fault_note',
  // RMA ticket
  'supplier', 'item', 'rma_serial', 'ticket_no', 'sent_date', 'courier',
];
export const FAULT_TYPES = ['no_output', 'battery', 'comms', 'tripping', 'other'];

// Installation checklist: each item stores when it was ticked (null = not done)
export const INSTALL_CHECKS = ['coc', 'sseg', 'photos', 'handover'];

export function parseSolar(json) {
  try { return JSON.parse(json || '{}') || {}; } catch { return {}; }
}

// Merge a change into the stored details. A new RMA status records when it happened.
export function mergeSolar(oldJson, patch = {}, now = new Date().toISOString()) {
  const s = parseSolar(oldJson);
  for (const f of TEXT_FIELDS) {
    if (patch[f] !== undefined) s[f] = String(patch[f] ?? '').trim();
  }
  if (Array.isArray(patch.fault_types)) {
    s.fault_types = patch.fault_types.filter(t => FAULT_TYPES.includes(t));
  }
  // Installations: BOQ rows and checklist ticks
  if (patch.boq !== undefined) s.boq = cleanBoq(patch.boq);
  if (patch.checklist && typeof patch.checklist === 'object') {
    s.checklist = { ...(s.checklist || {}) };
    for (const k of INSTALL_CHECKS) {
      if (patch.checklist[k] !== undefined) s.checklist[k] = patch.checklist[k] ? (s.checklist[k] || now) : null;
    }
  }
  if (patch.rma_status !== undefined) {
    if (!RMA_STEPS.includes(patch.rma_status)) throw new Error('Unknown RMA step');
    if (patch.rma_status !== s.rma_status) {
      s.rma_status = patch.rma_status;
      s.rma_status_at = now;
      s.rma_history = [...(s.rma_history || []), { status: patch.rma_status, at: now }];
    }
  }
  return s;
}

// Days an RMA has been waiting on the supplier (sent / awaiting replacement), else null
export function rmaDaysWaiting(s, now = Date.now()) {
  if (!['sent', 'awaiting'].includes(s.rma_status) || !s.rma_status_at) return null;
  return Math.floor((now - Date.parse(s.rma_status_at)) / 86400000);
}
export const rmaOverdue = (s, now = Date.now(), days = RMA_WAIT_DAYS) => (rmaDaysWaiting(s, now) ?? -1) > days;
