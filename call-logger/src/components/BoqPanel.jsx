import React, { useEffect, useState } from 'react';
import { updateJob, readBoq, fetchBoq } from '../api/api.js';
import { parseSolar } from '../jobTypes.js';

// Solar installation job card: the BOQ and the install checklist.
//  1. The office pastes the BOQ (copied from the quote or sales order) and presses Read BOQ.
//  2. They check the lines, fix a quantity or remove a line, and press Save BOQ.
//  3. Once the team signs off, each line shows planned vs used stock; overs and unders are flagged.
const CHECKS = [
  ['coc', 'COC issued'],
  ['sseg', 'SSEG / NERSA application'],
  ['photos', 'Commissioning photos'],
  ['handover', 'Handover to customer'],
];
const when = (iso) => new Date(iso).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' });
const qtyText = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

function DiffCell({ diff }) {
  if (diff === 0) return <td className="boq-ok">OK</td>;
  if (diff > 0) return <td className="boq-over">{qtyText(diff)} over</td>;
  return <td className="boq-under">{qtyText(-diff)} under</td>;
}

export default function BoqPanel({ job, locked, onChanged }) {
  const saved = parseSolar(job);
  const boq = saved.boq || [];
  const checks = saved.checklist || {};
  const [text, setText] = useState('');
  const [draft, setDraft] = useState(null);       // rows read from the paste, not saved yet
  const [pasting, setPasting] = useState(boq.length === 0);
  const [compare, setCompare] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (boq.length) fetchBoq(job.id).then(setCompare).catch(() => setCompare(null));
  }, [job.id, job.updated_at]);

  const run = async (fn) => {
    setBusy(true); setError('');
    try { await fn(); } catch (e) { setError(e.message); }
    setBusy(false);
  };
  const read = () => run(async () => {
    const rows = await readBoq(job.id, text);
    if (!rows.length) throw new Error('No items found in the pasted text. Copy the item lines from the quote or sales order.');
    setDraft(rows);
  });
  const saveBoq = () => run(async () => {
    await updateJob(job.id, { solar: { boq: draft } });
    setDraft(null); setText(''); setPasting(false); onChanged();
  });
  const tick = (k) => run(async () => {
    await updateJob(job.id, { solar: { checklist: { [k]: !checks[k] } } });
    onChanged();
  });
  const setQty = (i, v) => setDraft(d => d.map((r, j) => (j === i ? { ...r, qty: v } : r)));
  const drop = (i) => setDraft(d => d.filter((_, j) => j !== i));

  return (
    <div className="boq">
      <p className="solar-label">BOQ (bill of quantities)</p>

      {/* Step 1 and 2: paste, check, save */}
      {!locked && pasting && !draft && (
        <>
          <textarea className="boq-paste" rows={6} value={text} onChange={e => setText(e.target.value)}
            placeholder={'Paste the BOQ here: copy the item lines from the quote or sales order.\nOne item per line, e.g.  SOLAR41  Solar splice joiner  12'} />
          <div className="solar-actions">
            <button className="pill pill-yellow" onClick={read} disabled={busy || !text.trim()}>{busy ? 'Reading...' : 'Read BOQ'}</button>
            {boq.length > 0 && <button className="pill pill-glass" onClick={() => setPasting(false)}>Cancel</button>}
          </div>
        </>
      )}

      {draft && (
        <>
          <p className="glass-note">Check the lines below. Fix a quantity or remove a line, then press Save BOQ.</p>
          <table className="boq-table">
            <thead><tr><th>Item</th><th>Code</th><th>Qty</th><th /></tr></thead>
            <tbody>
              {draft.map((r, i) => (
                <tr key={i}>
                  <td>{r.description}</td>
                  <td>{r.code || <span className="boq-nocode">Not in stock list</span>}</td>
                  <td><input className="boq-qty" type="number" min="0" step="any" value={r.qty} onChange={e => setQty(i, e.target.value)} /></td>
                  <td><button className="pill pill-glass boq-x" onClick={() => drop(i)} aria-label="Remove line">Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="solar-actions">
            <button className="pill pill-yellow" onClick={saveBoq} disabled={busy || !draft.length}>{busy ? 'Saving...' : `Save BOQ (${draft.length} items)`}</button>
            <button className="pill pill-glass" onClick={() => setDraft(null)}>Back</button>
          </div>
        </>
      )}

      {/* Step 3: planned vs used */}
      {!pasting && !draft && boq.length > 0 && (
        <>
          <table className="boq-table">
            <thead><tr><th>Item</th><th>Code</th><th>Planned</th><th>Used</th><th>Difference</th></tr></thead>
            <tbody>
              {(compare?.rows || boq.map(b => ({ ...b, planned: b.qty, used: 0, diff: -b.qty }))).map((r, i) => (
                <tr key={i}>
                  <td>{r.description}</td><td>{r.code}</td>
                  <td>{qtyText(r.planned)}</td><td>{qtyText(r.used)}</td><DiffCell diff={r.diff} />
                </tr>
              ))}
              {(compare?.extra || []).map((r, i) => (
                <tr key={`x${i}`} className="boq-extra">
                  <td>{r.description}</td><td>{r.code}</td>
                  <td>-</td><td>{qtyText(r.used)}</td><td className="boq-over">Not on BOQ</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!job.finished_at && <p className="glass-note">"Used" fills in when the team signs the job off.</p>}
          {!locked && <div className="solar-actions"><button className="pill pill-glass" onClick={() => setPasting(true)}>Paste a new BOQ</button></div>}
        </>
      )}

      <p className="solar-label">Install checklist</p>
      <div className="boq-checks">
        {CHECKS.map(([k, label]) => (
          <button key={k} className={`boq-check ${checks[k] ? 'done' : ''}`} disabled={locked || busy} aria-pressed={Boolean(checks[k])} onClick={() => tick(k)}>
            <span className="boq-box">{checks[k] ? '✓' : ''}</span>
            <span>{label}{checks[k] && <small> · {when(checks[k])}</small>}</span>
          </button>
        ))}
      </div>
      {error && <div className="form-error">{error}</div>}
    </div>
  );
}
