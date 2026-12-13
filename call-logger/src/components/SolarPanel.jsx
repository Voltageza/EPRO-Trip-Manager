import React, { useState } from 'react';
import { updateJob, makeRma } from '../api/api.js';
import { SOLAR_KINDS, FAULT_TYPES, RMA_STEPS, RMA_WAIT_DAYS, solarKindOf, parseSolar, rmaDaysWaiting, rmaStepLabel } from '../jobTypes.js';

// Solar details on a solar job card:
//  - sub-type: Faults / Installations / RMA tickets
//  - Faults (and Installations): what is installed, fault type tiles, "Make RMA ticket"
//  - RMA tickets: supplier, item, serial, ticket no., courier, and the steps Logged > ... > Closed
const SYSTEM_FIELDS = [['make', 'Inverter make'], ['model', 'Model'], ['serial', 'Serial no.'], ['battery', 'Battery'], ['panels', 'Panels']];
const RMA_FIELDS = [['supplier', 'Supplier'], ['item', 'Item'], ['rma_serial', 'Serial no.'], ['ticket_no', 'Supplier ticket no.'], ['sent_date', 'Date sent'], ['courier', 'Courier / waybill']];
const when = (iso) => new Date(iso).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' });

export default function SolarPanel({ job, onChanged }) {
  const saved = parseSolar(job);
  const kind = solarKindOf(job);
  const locked = Boolean(job.invoiced_at || job.archived_at || job.deleted_at);
  const [form, setForm] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const save = async (data) => {
    setBusy(true); setError(''); setNote('');
    try { await updateJob(job.id, data); onChanged(); return true; } catch (e) { setError(e.message); return false; } finally { setBusy(false); }
  };
  const fields = kind === 'rma' ? RMA_FIELDS : SYSTEM_FIELDS;
  const changed = fields.some(([k]) => (form[k] || '') !== (saved[k] || ''))
    || (kind !== 'rma' && ((form.fault_note || '') !== (saved.fault_note || '')
      || JSON.stringify(form.fault_types || []) !== JSON.stringify(saved.fault_types || [])));
  const saveDetails = () => {
    const solar = Object.fromEntries(fields.map(([k]) => [k, form[k] || '']));
    if (kind !== 'rma') { solar.fault_types = form.fault_types || []; solar.fault_note = form.fault_note || ''; }
    save({ solar });
  };
  const toggleFault = (id) => setForm(f => {
    const list = f.fault_types || [];
    return { ...f, fault_types: list.includes(id) ? list.filter(x => x !== id) : [...list, id] };
  });
  const rma = async () => {
    setBusy(true); setError('');
    try { const r = await makeRma(job.id); setNote(`RMA ticket ${r.reference_number} made. Find it under Solar > RMA / tickets.`); }
    catch (e) { setError(e.message); }
    setBusy(false);
  };
  const days = rmaDaysWaiting(saved);
  const step = saved.rma_status || 'logged';

  return (
    <div className="detail-section solar-panel">
      <div className="detail-section-header"><h3>Solar</h3></div>

      <div className="pill-row">
        {SOLAR_KINDS.map(k => (
          <button key={k.id} className={`pill ${kind === k.id ? 'pill-yellow' : 'pill-glass'}`} disabled={locked || busy}
            aria-pressed={kind === k.id} onClick={() => kind !== k.id && save({ solar_kind: k.id })}>{k.label}</button>
        ))}
      </div>

      {kind === 'rma' && (
        <>
          {saved.from_ref && <p className="glass-note">From job card {saved.from_ref}</p>}
          <div className="solar-steps" role="group" aria-label="RMA step">
            {RMA_STEPS.map((s, i) => {
              const at = RMA_STEPS.findIndex(x => x.id === step);
              return (
                <button key={s.id} className={`solar-step ${i < at ? 'done' : ''} ${s.id === step ? 'on' : ''}`}
                  disabled={locked || busy} onClick={() => s.id !== step && save({ solar: { rma_status: s.id } })}>
                  <span className="solar-step-dot">{i + 1}</span>{s.label}
                </button>
              );
            })}
          </div>
          <p className={`glass-note ${days != null && days > RMA_WAIT_DAYS ? 'solar-overdue' : ''}`}>
            {rmaStepLabel(step)}{saved.rma_status_at ? ` since ${when(saved.rma_status_at)}` : ''}
            {days != null && ` · ${days} day${days === 1 ? '' : 's'} with the supplier${days > RMA_WAIT_DAYS ? ` (longer than ${RMA_WAIT_DAYS} days: follow up)` : ''}`}
          </p>
        </>
      )}

      <div className="solar-grid">
        {fields.map(([k, label]) => (
          <label key={k}>{label}
            <input type={k === 'sent_date' ? 'date' : 'text'} value={form[k] || ''} disabled={locked}
              onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))} />
          </label>
        ))}
      </div>

      {kind !== 'rma' && (
        <>
          <p className="solar-label">What is wrong?</p>
          <div className="pill-row">
            {FAULT_TYPES.map(t => (
              <button key={t.id} className={`pill ${(form.fault_types || []).includes(t.id) ? 'pill-yellow' : 'pill-glass'}`}
                disabled={locked} aria-pressed={(form.fault_types || []).includes(t.id)} onClick={() => toggleFault(t.id)}>{t.label}</button>
            ))}
          </div>
          <label className="solar-note">Fault notes
            <textarea rows={2} value={form.fault_note || ''} disabled={locked} onChange={e => setForm(f => ({ ...f, fault_note: e.target.value }))} />
          </label>
        </>
      )}

      {error && <div className="form-error">{error}</div>}
      {note && <p className="glass-note solar-made">{note}</p>}
      {!locked && (
        <div className="solar-actions">
          <button className="pill pill-yellow" onClick={saveDetails} disabled={busy || !changed}>{busy ? 'Saving...' : 'Save solar details'}</button>
          {kind === 'fault' && <button className="pill pill-glass" onClick={rma} disabled={busy}>Make RMA ticket</button>}
        </div>
      )}
      {kind === 'install' && <p className="glass-note">BOQ and install checklist: coming in the next update.</p>}
    </div>
  );
}
