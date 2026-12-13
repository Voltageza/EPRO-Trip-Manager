import React, { useState } from 'react';
import SignOff from './SignOff.jsx';
import TeamJobs from './TeamJobs.jsx';

// The team leader's screen (phone or tablet):
//   1. Tap your team once (the phone remembers it)
//   2. Your open jobs as big squares
//   3. Tap a job to sign it off (Job finished? YES / NOT YET)
const TEAM_KEY = 'epro-my-team';

export default function TeamLeader({ jobs, teams, onChanged, onBack }) {
  const [teamId, setTeamId] = useState(() => Number(localStorage.getItem(TEAM_KEY)) || null);
  const [jobId, setJobId] = useState(null);
  const team = teams.find(t => t.id === teamId);

  const pickTeam = (id) => {
    if (id) localStorage.setItem(TEAM_KEY, String(id)); else localStorage.removeItem(TEAM_KEY);
    setTeamId(id);
  };

  // Step 1: which team are you?
  if (!team) {
    return (
      <div className="glass-page">
        <button className="link-back" onClick={onBack}>&larr; Back to job cards</button>
        <h1 className="glass-h1">Who is the team leader?</h1>
        <div className="sq-grid sq-grid--teams">
          {teams.map(t => (
            <button key={t.id} className="sq sq-team" onClick={() => pickTeam(t.id)}>
              <span className="sq-team-name">{t.lead}</span>
              {t.helpers.length > 0 && <span className="sq-team-helpers">with {t.helpers.join(', ')}</span>}
            </button>
          ))}
          {teams.length === 0 && <p className="sq-empty">No teams yet. An admin makes teams under Electrical.</p>}
        </div>
      </div>
    );
  }

  // Step 3: signing off one job
  if (jobId) {
    return (
      <SignOff jobId={jobId} teamLead={team.lead}
        onClose={(changed) => { setJobId(null); if (changed) onChanged(); window.scrollTo(0, 0); }} />
    );
  }

  // Step 2: this team's open jobs (any job type)
  const names = [team.lead, ...team.helpers];
  const mine = jobs.filter(j => names.includes(j.assigned_to) && ['assigned', 'in_progress', 'waiting'].includes(j.status));

  return (
    <div className="glass-page">
      <div className="glass-title-row">
        <h1 className="glass-h1">{team.lead}'s jobs</h1>
        <button className="pill pill-glass" onClick={() => pickTeam(null)}>Not {team.lead}? Change</button>
      </div>
      <p className="glass-note">{mine.length} open job{mine.length === 1 ? '' : 's'}. Tap a job when you finish or stop.</p>
      <TeamJobs jobs={mine} onOpen={setJobId} />
    </div>
  );
}
