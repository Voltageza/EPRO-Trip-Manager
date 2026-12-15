import React from 'react';
import { STATUS_LABEL, typeLabel, waitingLabel, solarKindOf, solarKindLabel, parseSolar, rmaStepLabel, rmaDaysWaiting, RMA_WAIT_DAYS } from '../jobTypes.js';

// Solar cards: sub-type, and for RMA tickets the step and days with the supplier
function SolarTag({ job }) {
  if (job.job_type !== 'solar') return null;
  const kind = solarKindOf(job);
  if (kind !== 'rma') return <span className="sq-subtag">{solarKindLabel(kind)}</span>;
  const s = parseSolar(job);
  const days = rmaDaysWaiting(s);
  return (
    <span className="sq-subtag">RMA: {rmaStepLabel(s.rma_status)}
      {days != null && <b className={days > RMA_WAIT_DAYS ? 'sq-overdue' : ''}> · {days} day{days === 1 ? '' : 's'}</b>}
    </span>
  );
}

// A grid of job cards, each drawn as a glass square in its type's colour.
// unallocated: the yellow squares on the Unassigned Jobs page
export default function JobSquares({ jobs, onSelectJob, unallocated = false, emptyText = 'No job cards here.' }) {
  if (jobs.length === 0) return <p className="sq-empty">{emptyText}</p>;
  return (
    <div className="sq-grid sq-grid--jobs">
      {jobs.map(job => (
        <button
          key={job.id}
          className={`sq sq-job sq--${unallocated ? 'unallocated' : job.job_type || 'electrical'}`}
          onClick={() => onSelectJob(job)}
        >
          <span className="sq-job-top">
            <span>{job.reference_number}</span>
            {job.priority === 'urgent' && <span className="sq-urgent">Urgent</span>}
          </span>
          <SolarTag job={job} />
          <span className="sq-job-middle">
            <span className="sq-job-client">{job.customer_name || 'No customer'}</span>
            <span className="sq-job-text">{job.description}</span>
          </span>
          <span className="sq-job-bottom">
            {unallocated ? (
              <>
                <strong>{typeLabel(job.job_type)} job</strong>
                <span>{job.assigned_to && job.status !== 'unassigned'
                  ? `${job.assigned_to} is not in a team: open it to assign a team`
                  : 'Open it to assign a team'}</span>
              </>
            ) : job.status === 'done' ? (
              <>
                <strong>Done: tap to check</strong>
                <span>{typeLabel(job.job_type)} · signed off by {job.finished_by || job.assigned_to}</span>
              </>
            ) : (
              <>
                <strong>{STATUS_LABEL[job.status] || job.status}</strong>
                {job.status === 'waiting' && <span className="sq-waiting">{waitingLabel(job.waiting_reason)}</span>}
                {job.sent_back_reason && job.status === 'in_progress' && <span className="sq-waiting">Sent back: {job.sent_back_reason}</span>}
                <span>{job.assigned_to || (job.solar_kind === 'rma' ? 'Office' : 'No team yet')}</span>
              </>
            )}
          </span>
        </button>
      ))}
    </div>
  );
}
