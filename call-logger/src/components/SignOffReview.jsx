import React, { useEffect, useState } from 'react';
import { fetchSignoff, markInvoiced, sendBack, reopenJob, addLunch, removeLunch } from '../api/api.js';
import { printJobCards } from '../printCards.js';
import SignOffEdit from './SignOffEdit.jsx';
import { travelFromLabel, workDoneLabel, waitingLabel, hoursText, STOCK_SOURCES, tripBlockOf, tripMapUrl } from '../jobTypes.js';

// The office side of sign-off, shown inside the job card details.
//  - "Not finished yet": shows the team's reason
//  - Done: what the team did, stock, trips with travel/labour, then
//    "Invoiced, close card" or "Send back"
//  - Invoiced: the same summary, read-only (admin can reopen)
const toDate = (t) => new Date(String(t).replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00'));
const hhmm = (t) => (t ? toDate(t).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' }) : '');
const when = (iso) => (iso ? new Date(iso).toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'short' }) : '');

export default function SignOffReview({ job, isAdmin, onChanged }) {
  const [data, setData] = useState(null);
  const [backReason, setBackReason] = useState('');
  const [showBack, setShowBack] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [lunchForm, setLunchForm] = useState(null);
  const [editing, setEditing] = useState(false); // office correcting work done / stock // { date, start, end } while adding a lunch

  const signedOff = Boolean(job.finished_at) && ['done', 'complete'].includes(job.status);
  useEffect(() => {
    if (signedOff) fetchSignoff(job.id).then(setData).catch(e => setError(e.message));
  }, [job.id, job.status, signedOff]);

  const run = async (fn) => {
    setBusy(true); setError('');
    try { await fn(); onChanged(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  // Lunch add/remove: the server sends back the new totals
  const runLunch = async (fn) => {
    setBusy(true); setError('');
    try { setData(await fn()); return true; } catch (e) { setError(e.message); return false; } finally { setBusy(false); }
  };

  if (job.status === 'waiting') {
    return (
      <div className="detail-section">
        <h3>Sign-off</h3>
        <p><strong>Not finished yet:</strong> {waitingLabel(job.waiting_reason)}{job.waiting_note ? ` (${job.waiting_note})` : ''}</p>
      </div>
    );
  }
  if (!signedOff) return null;

  let work = [];
  try { work = JSON.parse(job.work_done || '[]'); } catch { /* ignore */ }

  const print = () => printJobCards([{ job, data }]);

  return (
    <div className="detail-section signoff-review">
      <div className="detail-section-header">
        <h3>Sign-off</h3>
        <span>
          {job.status === 'done' && !job.invoiced_at && data && !editing && (
            <button className="btn-text" onClick={() => setEditing(true)}>Edit work done / stock</button>
          )}
          <button className="btn-text" onClick={print} disabled={!data}>🖨 Print job card</button>
        </span>
      </div>
      <p className="glass-note">
        Signed off by <strong>{job.finished_by}</strong> on {when(job.finished_at)}
        {job.invoiced_at && <> · Invoiced by <strong>{job.invoiced_by}</strong> on {when(job.invoiced_at)}</>}
      </p>

      {editing && data && (
        <SignOffEdit job={job} stock={data.stock} onCancel={() => setEditing(false)}
          onSaved={(d) => { setData(d); setEditing(false); onChanged(); }} />
      )}

      <div className="so-review-grid">
        <div><span>Work done</span><strong>{work.map(workDoneLabel).join(', ') || '-'}</strong></div>
        {job.work_note && <div><span>Note</span><strong>{job.work_note}</strong></div>}
        {data && <>
          {/* The day split: what is billed (travel, labour) and what is not (lunch, private stops) */}
          <div><span>Travel</span><strong>{hoursText(data.totals.travel_min)}{job.travel_from ? ` · ${travelFromLabel(job.travel_from)}` : ''}</strong></div>
          <div><span>Labour</span><strong>{hoursText(data.totals.labour_min)}{data.totals.lunch_min ? ' (lunch taken off)' : ''}</strong></div>
          <div><span>Kilometres</span><strong>{data.totals.km} km</strong></div>
          <div><span>Lunch</span><strong>{data.totals.lunch_min ? `${hoursText(data.totals.lunch_min)}, not billed` : '-'}</strong></div>
          <div><span>Private stops</span><strong>{data.totals.private.count || data.totals.private.stop_min
            ? `${hoursText(data.totals.private.stop_min)} stopped, not billed (drive counted as travel)` : '-'}</strong></div>
        </>}
      </div>

      {data && (
        <>
          <h4>Stock used</h4>
          {data.stock.length === 0 && <p className="glass-note">None</p>}
          {/* Grouped: Stock pulled / Boot stock (put back in the bakkie) / Other (bought, typed) */}
          {STOCK_SOURCES.map(src => {
            const rows = data.stock.filter(s => (s.source || 'pulled') === src.id);
            if (!rows.length) return null;
            return (
              <div key={src.id}>
                <p className="so-review-group">{src.label}{src.id === 'boot' ? ' (put back in the bakkie)' : ''}</p>
                <table className="so-table">
                  <thead><tr><th>Code</th><th>Description</th><th>Qty</th>{src.id === 'other' && <th>Price</th>}</tr></thead>
                  <tbody>{rows.map((s, i) => (
                    <tr key={i}><td>{s.code}</td><td>{s.description}</td><td>{s.qty}</td>
                      {src.id === 'other' && <td>{s.price ? `R ${Number(s.price).toFixed(2)}` : '-'}</td>}</tr>
                  ))}</tbody>
                </table>
              </div>
            );
          })}
          <h4>Trips</h4>
          {data.trips.length === 0 ? <p className="glass-note">No trip picked</p> : (
            <table className="so-table">
              <thead><tr><th>Kind</th><th>Date</th><th>Bakkie</th><th>Time</th><th>From</th><th>To</th><th>km</th><th>Travel</th><th>Labour</th><th></th></tr></thead>
              <tbody>{data.trips.map(t => (
                <tr key={t.id}>
                  <td>{tripBlockOf(t.role).label}</td>
                  <td>{t.trip_date}</td><td>{t.vehicle_name || t.registration}</td>
                  <td>{hhmm(t.start_time)}–{hhmm(t.end_time)}</td><td>{t.start_address}</td><td>{t.end_address}</td>
                  <td>{(t.distance_km || 0).toFixed(1)}</td><td>{hoursText(t.travel_min)}</td>
                  <td>{(t.role || 'to') === 'to' ? hoursText(t.labour_min) : '-'}</td>
                  <td>{tripMapUrl(t) && <a href={tripMapUrl(t)} target="_blank" rel="noopener noreferrer">Map</a>}</td>
                </tr>
              ))}</tbody>
            </table>
          )}

          {/* Lunch breaks the team logged on these days. The office can add one they forgot, or remove a wrong one. */}
          <h4>Lunch ({data.team_lead ? `${data.team_lead}'s team` : 'no team'})</h4>
          {data.lunches.length === 0 && <p className="glass-note">No lunch logged on these days.</p>}
          {data.lunches.length > 0 && (
            <table className="so-table">
              <thead><tr><th>Date</th><th>From</th><th>To</th><th>Logged by</th><th></th></tr></thead>
              <tbody>{data.lunches.map(l => (
                <tr key={l.id}>
                  <td>{l.day}</td><td>{l.start_at.slice(11, 16)}</td><td>{l.end_at ? l.end_at.slice(11, 16) : 'still on lunch'}</td>
                  <td>{l.created_by}</td>
                  <td>{!job.invoiced_at && <button className="btn-text" disabled={busy}
                    onClick={() => runLunch(() => removeLunch(job.id, l.id))}>Remove</button>}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
          {!job.invoiced_at && data.team_lead && !lunchForm && (
            <button className="btn-text" onClick={() => setLunchForm({ date: data.trips[0]?.trip_date || '', start: '12:00', end: '12:30' })}>+ Add lunch</button>
          )}
          {lunchForm && (
            <div className="so-back">
              <input type="date" value={lunchForm.date} onChange={e => setLunchForm(f => ({ ...f, date: e.target.value }))} aria-label="Lunch day" />
              <input type="time" value={lunchForm.start} onChange={e => setLunchForm(f => ({ ...f, start: e.target.value }))} aria-label="Lunch from" />
              <input type="time" value={lunchForm.end} onChange={e => setLunchForm(f => ({ ...f, end: e.target.value }))} aria-label="Lunch to" />
              <button className="pill pill-glass" disabled={busy}
                onClick={() => runLunch(() => addLunch(job.id, lunchForm)).then(ok => ok && setLunchForm(null))}>Save lunch</button>
              <button className="btn-text" onClick={() => setLunchForm(null)}>Cancel</button>
            </div>
          )}
        </>
      )}

      {error && <div className="form-error">{error}</div>}

      {job.status === 'done' && !job.archived_at && !job.deleted_at && (
        <div className="so-office-actions">
          <button className="pill pill-yellow" disabled={busy}
            onClick={() => run(() => markInvoiced(job.id))}>Invoiced in Pastel, close card</button>
          {!showBack && <button className="pill pill-glass" onClick={() => setShowBack(true)}>↩ Send back to team</button>}
          {showBack && (
            <div className="so-back">
              <input value={backReason} onChange={e => setBackReason(e.target.value)} placeholder="Why? e.g. photo missing, stock wrong" />
              <button className="pill pill-glass" disabled={busy || !backReason.trim()}
                onClick={() => run(() => sendBack(job.id, backReason))}>Send back</button>
              <button className="btn-text" onClick={() => setShowBack(false)}>Cancel</button>
            </div>
          )}
        </div>
      )}
      {job.invoiced_at && isAdmin && (
        <div className="so-office-actions">
          <button className="pill pill-glass" disabled={busy} onClick={() => run(() => reopenJob(job.id))}>Reopen (undo invoiced)</button>
        </div>
      )}
    </div>
  );
}
