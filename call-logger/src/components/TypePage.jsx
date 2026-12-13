import React from 'react';
import JobSquares from './JobSquares.jsx';
import { typeLabel, isOpen, pageOf, teamNamesOf } from '../jobTypes.js';

// Solar, Workshop, 3rd Party, Break Downs, Unassigned Jobs and Ready to invoice:
// a coloured title band, then the job cards as squares (open jobs first).
export default function TypePage({ type, jobs, teams, onBack, onSelectJob }) {
  const unallocated = type === 'unallocated';
  const ready = type === 'ready';
  const names = teamNamesOf(teams);
  const mine = jobs.filter(j => pageOf(j, names) === type);
  const order = (j) => (j.status === 'unassigned' ? 0 : isOpen(j) ? 1 : 2);
  // Ready to invoice: oldest sign-off first, so nothing waits too long
  const sorted = ready
    ? [...mine].sort((a, b) => (a.finished_at || '').localeCompare(b.finished_at || ''))
    : [...mine].sort((a, b) => order(a) - order(b));
  const count = ready ? mine.length : mine.filter(j => j.status === 'unassigned' || isOpen(j)).length;

  return (
    <div className="glass-page">
      <button className="link-back" onClick={onBack}>&larr; Back to job cards</button>
      <div className={`band sq--${type}`}>
        <h1>{unallocated ? 'Unassigned Jobs' : ready ? 'Ready to invoice' : typeLabel(type)}</h1>
        <span>{count} {ready ? 'to check and type into Pastel' : 'open jobs'}</span>
      </div>
      <JobSquares jobs={sorted} onSelectJob={onSelectJob} unallocated={unallocated} />
    </div>
  );
}
