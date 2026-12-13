import React, { useState } from 'react';
import { fetchDoneReport } from '../api/api.js';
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

  const load = async () => {
    setBusy(true); setError('');
    try { setReport(await fetchDoneReport(team, from, to)); } catch (e) { setError(e.message); setReport(null); }
    setBusy(false);
  };
  const dayText = (d) => new Date(d + 'T12:00:00').toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' });
  const print = () => printJobCards(report.cards, {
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
            <thead><tr><th>Job card</th><th>Customer</th><th>Signed off</th><th>Travel</th><th>km</th><th>Labour</th><th>Lunch</th><th>Status</th></tr></thead>
            <tbody>
              {report.cards.map(({ job, data }) => (
                <tr key={job.id}>
                  <td>{job.reference_number}</td><td>{job.customer_name || 'No customer'}</td>
                  <td>{new Date(job.finished_at).toLocaleDateString('en-ZA')}</td>
                  <td>{hoursText(data.totals.travel_min)}</td><td>{data.totals.km}</td>
                  <td>{hoursText(data.totals.labour_min)}</td><td>{hoursText(data.totals.lunch_min || 0)}</td>
                  <td>{job.invoiced_at ? 'Invoiced' : 'Ready to invoice'}</td>
                </tr>
              ))}
              {report.cards.length === 0 && <tr><td colSpan="8">No signed-off job cards for {report.team.lead}'s team in these dates.</td></tr>}
            </tbody>
          </table>
          {report.cards.length > 0 && (
            <div className="pr-actions">
              <label className="pr-check">
                <input type="checkbox" checked={onePerPage} onChange={e => setOnePerPage(e.target.checked)} /> Each job card on its own page
              </label>
              <button className="pill pill-yellow" onClick={print}>Print {report.cards.length} job card{report.cards.length === 1 ? '' : 's'}</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
