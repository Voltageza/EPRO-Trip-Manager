import React, { useState } from 'react';
import { fetchDoneReport, deleteJob } from '../api/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { printJobCards } from '../printCards.js';
import { hoursText } from '../jobTypes.js';

// Office: print the job cards a team signed off between two dates
// (like the paper weekly job card report). First page = one line per job with totals,
// then each job card in full.
const isoDay = (d) => d.toLocaleDateString('en-CA'); // 2026-12-13
function lastWeek() {
  const end = new Date(), start = new Date();
  start.setDate(end.getDate() - 6);
  return { from: isoDay(start), to: isoDay(end) };
}

export default function PrintReport({ teams, onBack }) {
  const [team, setTeam] = useState(teams[0]?.lead || '');
  const [{ from, to }, setRange] = useState(lastWeek);
  const [onePerPage, setOnePerPage] = useState(true);
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Ticked job cards (by id). All ticked when the list loads.
  const [picked, setPicked] = useState(new Set());
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';

  const load = async () => {
    setBusy(true); setError('');
    try {
      const r = await fetchDoneReport(team, from, to);
      setReport(r);
      setPicked(new Set(r.cards.map(c => c.job.id)));
    } catch (e) { setError(e.message); setReport(null); }
    setBusy(false);
  };
  const dayText = (d) => new Date(d + 'T12:00:00').toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' });
  const chosen = report ? report.cards.filter(c => picked.has(c.job.id)) : [];
  const allPicked = report && report.cards.length > 0 && chosen.length === report.cards.length;
  const toggle = (id) => setPicked(p => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleAll = () => setPicked(allPicked ? new Set() : new Set(report.cards.map(c => c.job.id)));

  // Admin: delete ticked practice cards. Nothing is removed for good: an admin can restore
  // them from the Deleted list, and each delete goes into the activity log.
  const removePicked = async () => {
    const refs = chosen.map(c => c.job.reference_number).join(', ');
    if (!confirm(`Delete ${chosen.length} job card${chosen.length === 1 ? '' : 's'}?\n${refs}\n\nAn admin can restore them later.`)) return;
    setBusy(true); setError('');
    try {
      for (const c of chosen) await deleteJob(c.job.id);
      await load();
    } catch (e) { setError(e.message); setBusy(false); }
  };

  const print = () => printJobCards(chosen, {
    title: `${report.team.lead}'s team: job cards signed off ${dayText(report.from)} to ${dayText(report.to)}`,
    onePerPage,
  });

  return (
    <div className="glass-page">
      <button className="link-back" onClick={onBack}>&larr; Back to job cards</button>
      <h1 className="glass-h1">Print job cards</h1>
      <p className="glass-note">Job cards the team signed off between the two dates.</p>

      <div className="glass-panel pr-form">
        <label>Team
          <select value={team} onChange={e => { setTeam(e.target.value); setReport(null); }}>
            {teams.map(t => <option key={t.id} value={t.lead}>{t.lead}{t.helpers.length ? ` (with ${t.helpers.join(', ')})` : ''}</option>)}
          </select>
        </label>
        <label>From
          <input type="date" value={from} onChange={e => { setRange(r => ({ ...r, from: e.target.value })); setReport(null); }} />
        </label>
        <label>To
          <input type="date" value={to} onChange={e => { setRange(r => ({ ...r, to: e.target.value })); setReport(null); }} />
        </label>
        <button className="pill pill-yellow" onClick={load} disabled={busy || !team || !from || !to}>{busy ? 'Finding...' : 'Show job cards'}</button>
      </div>
      {error && <div className="form-error">{error}</div>}

      {report && (
        <>
          <table className="so-table pr-table">
            <thead><tr><th className="pr-tick"><input type="checkbox" title="Tick all" checked={!!allPicked} onChange={toggleAll} /></th><th>Job card</th><th>Customer</th><th>Signed off</th><th>Travel</th><th>km</th><th>Labour</th><th>Lunch</th><th>Status</th></tr></thead>
            <tbody>
              {report.cards.map(({ job, data }) => (
                <tr key={job.id} className={picked.has(job.id) ? '' : 'pr-off'} onClick={() => toggle(job.id)}>
                  <td className="pr-tick"><input type="checkbox" checked={picked.has(job.id)} onChange={() => toggle(job.id)} onClick={e => e.stopPropagation()} /></td>
                  <td>{job.reference_number}</td><td>{job.customer_name || 'No customer'}</td>
                  <td>{new Date(job.finished_at).toLocaleDateString('en-ZA')}</td>
                  <td>{hoursText(data.totals.travel_min)}</td><td>{data.totals.km}</td>
                  <td>{hoursText(data.totals.labour_min)}</td><td>{hoursText(data.totals.lunch_min || 0)}</td>
                  <td>{job.invoiced_at ? 'Invoiced' : 'Ready to invoice'}</td>
                </tr>
              ))}
              {report.cards.length === 0 && <tr><td colSpan="9">No signed-off job cards for {report.team.lead}'s team in these dates.</td></tr>}
            </tbody>
          </table>
          {report.cards.length > 0 && (
            <div className="pr-actions">
              <label className="pr-check">
                <input type="checkbox" checked={onePerPage} onChange={e => setOnePerPage(e.target.checked)} /> Each job card on its own page
              </label>
              <div className="pr-buttons">
                {isAdmin && (
                  <button className="pill pr-delete" onClick={removePicked} disabled={busy || chosen.length === 0}>Delete ticked</button>
                )}
                <button className="pill pill-yellow" onClick={print} disabled={chosen.length === 0}>
                  Print {chosen.length} job card{chosen.length === 1 ? '' : 's'}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
