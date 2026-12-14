import React from 'react';
import JobSquares from './JobSquares.jsx';
import Icon from './Icon.jsx';
import { JOB_TYPES, isOpen, typeLabel, STATUS_LABEL, pageOf, teamNamesOf } from '../jobTypes.js';

// Every word typed must appear somewhere on the card (any order, any case)
function matches(job, query) {
  const text = [job.reference_number, job.customer_name, job.customer_phone, job.customer_address,
    job.description, job.special_instructions, job.assigned_to, typeLabel(job.job_type),
    STATUS_LABEL[job.status]].filter(Boolean).join(' ').toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every(word => text.includes(word));
}

// Line icon for each square
const BOARD_ICONS = { electrical: 'bolt', solar: 'panel', workshop: 'wrench', third_party: 'users',
  breakdown: 'alert', unallocated: 'inbox', ready: 'receipt' };

// The front page: seven coloured squares (six job types + Ready to invoice). Each shows how many jobs are open.
export default function Board({ jobs, teams, onOpen, onNewJob, onAllCards, onSelectJob, query, setQuery }) {
  const searching = query.trim().length > 0;
  const found = searching ? jobs.filter(j => matches(j, query)) : [];
  const names = teamNamesOf(teams);
  const squares = [
    ...JOB_TYPES.map(t => ({
      id: t.id, label: t.label,
      // Break Downs also counts the ones that still need a team
      count: jobs.filter(j => pageOf(j, names) === t.id && (isOpen(j) || (t.id === 'breakdown' && j.status === 'unassigned'))).length,
    })),
    { id: 'unallocated', label: 'Unassigned Jobs',
      count: jobs.filter(j => pageOf(j, names) === 'unallocated' && (j.status === 'unassigned' || isOpen(j))).length },
    // Signed off by the team, waiting for the office to type it into Pastel
    { id: 'ready', label: 'Ready to invoice', unit: 'to check',
      count: jobs.filter(j => j.status === 'done').length },
  ];
  return (
    <div className="glass-page">
      <div className="glass-title-row">
        <h1 className="glass-h1">Job cards</h1>
        <div className="glass-actions">
          <button className="pill pill-glass" onClick={onAllCards}>All cards / archive</button>
          <button className="pill pill-yellow" onClick={onNewJob}>+ New job card</button>
        </div>
      </div>
      <div className="search-row">
        <label htmlFor="job-search" className="search-label">Search job cards</label>
        <input id="job-search" type="search" className="search-input" value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Job number, client, phone, address, job, electrician..." />
        {searching && <button className="pill pill-glass" onClick={() => setQuery('')}>Clear</button>}
      </div>

      {searching && (
        <>
          <p className="glass-note">{found.length} job card{found.length === 1 ? '' : 's'} found
            (archived cards are under All cards / archive)</p>
          <JobSquares jobs={found} onSelectJob={onSelectJob} emptyText="No job cards match." />
        </>
      )}

      {!searching && (
      <div className="sq-grid sq-grid--board">
        {squares.map(s => (
          <button key={s.id} className={`sq sq-board sq--${s.id}`} onClick={() => onOpen(s.id)}>
            <span className="sq-board-icon"><Icon name={BOARD_ICONS[s.id] || 'box'} size={40} /></span>
            <span className="sq-board-name">{s.label}</span>
            <span className="sq-board-count">
              <span className="sq-board-number">{s.count}</span>
              <span>{s.unit || 'open jobs'}</span>
            </span>
          </button>
        ))}
      </div>
      )}
    </div>
  );
}
