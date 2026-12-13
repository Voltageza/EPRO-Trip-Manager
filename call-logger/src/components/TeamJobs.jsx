import React from 'react';
import { STATUS_LABEL, waitingLabel, typeLabel } from '../jobTypes.js';

// A team's open jobs as big squares: urgent first, then oldest first.
// Used by the office "Team leader" page and by the electricians' field app.
export default function TeamJobs({ jobs, onOpen }) {
  const sorted = [...jobs].sort((a, b) =>
    (a.priority === 'urgent' ? 0 : 1) - (b.priority === 'urgent' ? 0 : 1) || a.created_at.localeCompare(b.created_at));
  if (sorted.length === 0) return <p className="sq-empty">No open jobs.</p>;
  return (
    <div className="sq-grid sq-grid--jobs">
      {sorted.map(job => (
        <button key={job.id} className={`sq sq-job sq--${job.job_type || 'electrical'}`} onClick={() => onOpen(job.id)}>
          <span className="sq-job-top">
            <span>{job.reference_number} · {typeLabel(job.job_type)}</span>
            {job.priority === 'urgent' && <span className="sq-urgent">Urgent</span>}
          </span>
          <span className="sq-job-middle">
            <span className="sq-job-client">{job.customer_name || 'No customer'}</span>
            <span className="sq-job-text">{job.description}</span>
          </span>
          <span className="sq-job-bottom">
            <strong>{STATUS_LABEL[job.status]}</strong>
            {job.status === 'waiting' && <span className="sq-waiting">{waitingLabel(job.waiting_reason)}</span>}
            {job.sent_back_reason && job.status === 'in_progress' && <span className="sq-waiting">Sent back: {job.sent_back_reason}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}
