import React, { useState, useEffect, useRef } from 'react';
import CustomerSearch from './CustomerSearch.jsx';
import PhotoUpload from './PhotoUpload.jsx';
import { createJob, uploadPhotos, fetchTeams } from '../api/api.js';
import { JOB_TYPES, SOLAR_KINDS } from '../jobTypes.js';

export default function JobForm({ onCreated, onCancel, defaultType = 'electrical' }) {
  const [jobType, setJobType] = useState(defaultType);
  const [solarKind, setSolarKind] = useState('fault'); // Solar sub-type: fault | install | rma
  const [customer, setCustomer] = useState(null);
  const [customerText, setCustomerText] = useState(''); // typed in the customer box but not picked yet
  const [assignedTo, setAssignedTo] = useState('');
  const [description, setDescription] = useState('');
  const [specialInstructions, setSpecialInstructions] = useState('');
  const [priority, setPriority] = useState('normal');
  const [photos, setPhotos] = useState([]);
  const [teams, setTeams] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const submittingRef = useRef(false);

  useEffect(() => {
    fetchTeams()
      .then(setTeams)
      .catch(() => {});
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submittingRef.current) return;
    if (!description.trim()) {
      setError('Please enter a job description');
      return;
    }
    // A typed name is only a search: it is not saved unless a customer is picked
    if (!customer && customerText.trim()) {
      setError(`"${customerText.trim()}" is not picked yet. Tap the customer in the list, or tap "+ Add new customer".`);
      return;
    }
    submittingRef.current = true;
    setError('');
    setSubmitting(true);

    try {
      const job = await createJob({
        customer_id: customer?.id || null,
        assigned_to: assignedTo || null,
        description: description.trim(),
        special_instructions: specialInstructions.trim() || null,
        priority,
        job_type: jobType,
        solar_kind: jobType === 'solar' ? solarKind : undefined,
      });

      if (photos.length > 0) {
        await uploadPhotos(job.id, photos);
      }

      onCreated(job);
    } catch (err) {
      setError(err.message);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div className="job-form-container">
      <div className="job-form-header">
        <h2>Log New Service Call</h2>
        {onCancel && (
          <button type="button" className="btn-text" onClick={onCancel}>Cancel</button>
        )}
      </div>

      <form onSubmit={handleSubmit} className="job-form">
        <div className="form-section">
          <label className="form-label">Job type</label>
          <div className="type-picker">
            {JOB_TYPES.map(t => (
              <button type="button" key={t.id}
                className={`sq type-pick sq--${t.id} ${jobType === t.id ? 'type-pick--on' : ''}`}
                aria-pressed={jobType === t.id}
                onClick={() => setJobType(t.id)}>
                {t.label}
              </button>
            ))}
          </div>
          {jobType === 'solar' && (
            <div className="pill-row solar-kind-pick">
              {SOLAR_KINDS.map(k => (
                <button type="button" key={k.id} className={`pill ${solarKind === k.id ? 'pill-yellow' : 'pill-glass'}`}
                  aria-pressed={solarKind === k.id} onClick={() => setSolarKind(k.id)}>{k.label}</button>
              ))}
            </div>
          )}
        </div>

        <div className="form-section">
          <label className="form-label">Customer</label>
          <CustomerSearch value={customer} onChange={setCustomer} onTyping={setCustomerText} />
        </div>

        <div className="form-section">
          <label className="form-label" htmlFor="description">Description *</label>
          <textarea
            id="description"
            value={description}
            onChange={e => setDescription(e.target.value)}
            placeholder="Describe the problem or service needed..."
            rows={3}
            required
          />
        </div>

        <div className="form-section">
          <label className="form-label" htmlFor="specialInstructions">Special Instructions</label>
          <textarea
            id="specialInstructions"
            value={specialInstructions}
            onChange={e => setSpecialInstructions(e.target.value)}
            placeholder="Gate code, contact person, access notes..."
            rows={2}
          />
        </div>

        <div className="form-row">
          <div className="form-section form-section-half">
            <label className="form-label" htmlFor="assignedTo">Assign team</label>
            {/* A team is named after its lead electrician; the card stores the lead's name */}
            <select
              id="assignedTo"
              value={assignedTo}
              onChange={e => setAssignedTo(e.target.value)}
            >
              <option value="">Unassigned</option>
              {teams.map(t => (
                <option key={t.id} value={t.lead}>
                  {t.lead}{t.helpers.length ? ` (with ${t.helpers.join(', ')})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="form-section form-section-half">
            <label className="form-label" htmlFor="priority">Priority</label>
            <select
              id="priority"
              value={priority}
              onChange={e => setPriority(e.target.value)}
            >
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="urgent">Urgent</option>
            </select>
          </div>
        </div>

        <div className="form-section">
          <label className="form-label">Photos</label>
          <PhotoUpload files={photos} onChange={setPhotos} />
        </div>

        {error && <div className="form-error">{error}</div>}

        <button type="submit" className="btn-primary btn-lg" disabled={submitting}>
          {submitting ? 'Creating Job...' : 'Log Service Call'}
        </button>
      </form>
    </div>
  );
}
