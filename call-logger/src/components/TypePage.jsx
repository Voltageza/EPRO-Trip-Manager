import React, { useState } from 'react';
import JobSquares from './JobSquares.jsx';
import { typeLabel, isOpen, pageOf, teamNamesOf, SOLAR_KINDS, solarKindOf } from '../jobTypes.js';

// Solar, Workshop, 3rd Party, Break Downs, Unassigned Jobs and Ready to invoice:
// a coloured title band, then the job cards as squares (open jobs first).
export default function TypePage({ type, jobs, teams, onBack, onSelectJob }) {
  const [sub, setSub] = useState(null); // Solar: which sub-type square is open (null = all)
  const unallocated = type === 'unallocated';
  const ready = type === 'ready';
  const names = teamNamesOf(teams);
  const onPage = jobs.filter(j => pageOf(j, names) === type);
  const isLive = (j) => j.status === 'unassigned' || isOpen(j);
  const mine = sub ? onPage.filter(j => solarKindOf(j) === sub) : onPage;
  const order = (j) => (j.status === 'unassigned' ? 0 : isOpen(j) ? 1 : 2);
  // Ready to invoice: oldest sign-off first, so nothing waits too long
  const sorted = ready
    ? [...mine].sort((a, b) => (a.finished_at || '').localeCompare(b.finished_at || ''))
    : [...mine].sort((a, b) => order(a) - order(b));
  const count = ready ? mine.length : mine.filter(isLive).length;

  return (
    <div className="glass-page">
      <button className="link-back" onClick={onBack}>&larr; Back to job cards</button>
      <div className={`band sq--${type}`}>
        <h1>{unallocated ? 'Unassigned Jobs' : ready ? 'Ready to invoice' : typeLabel(type)}</h1>
        <span>{count} {ready ? 'to check and type into Pastel' : 'open jobs'}</span>
      </div>
      {/* Solar: three sub-squares (Faults / Installations / RMA), tap one to show only those */}
      {type === 'solar' && (
        <div className="sq-grid sq-grid--sub">
          {SOLAR_KINDS.map(k => (
            <button key={k.id} className={`sq sq--solar sq-sub ${sub === k.id ? 'sq-sub--on' : ''}`}
              onClick={() => setSub(sub === k.id ? null : k.id)} aria-pressed={sub === k.id}>
              <span className="sq-sub-name">{k.label}</span>
              <span className="sq-sub-count">{onPage.filter(j => solarKindOf(j) === k.id && isLive(j)).length}</span>
            </button>
          ))}
        </div>
      )}
      {sub && <p className="glass-note">Showing {SOLAR_KINDS.find(k => k.id === sub).label} only. Tap it again to show all.</p>}
      <JobSquares jobs={sorted} onSelectJob={onSelectJob} unallocated={unallocated} />
    </div>
  );
}
