import React, { useEffect, useState } from 'react';
import JobSquares from './JobSquares.jsx';
import { isOpen, pageOf, teamNamesOf } from '../jobTypes.js';
import { useAuth } from '../context/AuthContext.jsx';
import { createTeam, addHelper, removeHelper, archiveTeam, fetchElectricians } from '../api/api.js';

// Electrical: one block per team (named after its lead electrician).
// Tap a team to see its job cards. Admins can create and edit teams.
// openTeam lives in App, so coming back from a job card returns to the same team
export default function ElectricalPage({ jobs, teams, onTeamsChanged, onBack, onSelectJob, openTeam, setOpenTeam }) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [people, setPeople] = useState([]);
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(null);     // team id waiting for a second tap
  const [error, setError] = useState('');

  useEffect(() => {
    fetchElectricians().then(list => setPeople(list.map(e => e.name))).catch(() => {});
  }, []);

  // Run a team change, then reload the teams
  const run = (fn) => async () => {
    setError('');
    try { await fn(); setConfirm(null); onTeamsChanged(); } catch (e) { setError(e.message); }
  };

  // Only cards whose electrician is in a team; the rest go to Unassigned Jobs or Break Downs
  const electrical = jobs.filter(j => pageOf(j, teamNamesOf(teams)) === 'electrical');
  const names = (t) => [t.lead, ...t.helpers];
  const jobsOf = (t) => electrical.filter(j => names(t).includes(j.assigned_to));
  const inTeams = teamNamesOf(teams);
  const free = people.filter(n => !inTeams.has(n));
  const order = (j) => (isOpen(j) ? 0 : 1);

  const band = (
    <>
      <button className="link-back" onClick={onBack}>&larr; Back to job cards</button>
      <div className="band sq--electrical">
        <h1>Electrical</h1>
        <span>{electrical.filter(isOpen).length} open jobs</span>
      </div>
    </>
  );

  // One team's job cards
  if (openTeam && !editing) {
    const team = teams.find(t => t.id === openTeam);
    const list = team ? jobsOf(team) : [];
    return (
      <div className="glass-page">
        {band}
        <div className="glass-title-row">
          <h2 className="glass-h2">{team?.lead}</h2>
          <button className="pill pill-glass" onClick={() => setOpenTeam(null)}>&larr; All teams</button>
        </div>
        <p className="glass-note">
          {team?.helpers.length ? `With ${team.helpers.join(', ')} · ` : ''}{list.filter(isOpen).length} open
        </p>
        <JobSquares jobs={[...list].sort((a, b) => order(a) - order(b))} onSelectJob={onSelectJob}
          emptyText="No jobs for this team." />
      </div>
    );
  }

  return (
    <div className="glass-page">
      {band}
      {isAdmin && (
        <div className="glass-actions glass-actions--end">
          <button className="pill pill-glass" onClick={() => { setEditing(!editing); setConfirm(null); }}>
            {editing ? 'Done editing' : 'Create / edit teams'}
          </button>
        </div>
      )}
      {error && <div className="form-error">{error}</div>}

      {!editing && (
        <div className="sq-grid sq-grid--teams">
          {teams.map(t => (
            <button key={t.id} className="sq sq-team" onClick={() => setOpenTeam(t.id)}>
              <span className="sq-team-number">{jobsOf(t).filter(isOpen).length}</span>
              <span className="sq-team-name">{t.lead}</span>
              {t.helpers.length > 0 && <span className="sq-team-helpers">with {t.helpers.join(', ')}</span>}
            </button>
          ))}
          {teams.length === 0 && <p className="sq-empty">No teams yet.</p>}
        </div>
      )}

      {editing && (
        <div className="team-edit-grid">
          {teams.map(t => (
            <section key={t.id} className="glass-panel team-edit">
              <h2 className="glass-h2">{t.lead}</h2>
              <div className="team-edit-label">Helpers (tap to remove)</div>
              <div className="pill-row">
                {t.helpers.map(n => (
                  <button key={n} className="pill pill-yellow" onClick={run(() => removeHelper(t.id, n))}>{n} &times;</button>
                ))}
                {t.helpers.length === 0 && <span className="glass-note">None</span>}
              </div>
              <div className="team-edit-label">Add a helper (tap a name)</div>
              <div className="pill-row">
                {free.map(n => (
                  <button key={n} className="pill pill-glass" onClick={run(() => addHelper(t.id, n))}>+ {n}</button>
                ))}
              </div>
              <button className="pill pill-glass pill-danger"
                onClick={confirm === t.id ? run(() => archiveTeam(t.id)) : () => setConfirm(t.id)}>
                {confirm === t.id ? 'Tap again to remove' : 'Remove team'}
              </button>
            </section>
          ))}
          <section className="glass-panel team-edit team-new">
            <h2 className="glass-h2">+ Create team</h2>
            <div className="team-edit-label">Choose the electrician. The team takes that name.</div>
            <div className="pill-row">
              {free.map(n => (
                <button key={n} className="pill pill-glass" onClick={run(() => createTeam(n))}>{n}</button>
              ))}
              {free.length === 0 && <span className="glass-note">Every electrician is already in a team.</span>}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
