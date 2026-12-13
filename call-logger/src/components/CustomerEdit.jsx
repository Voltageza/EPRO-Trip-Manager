import React, { useState } from 'react';
import { fetchCustomer, updateCustomer } from '../api/api.js';

// "Edit customer" on a job card: change the customer's own details
// (name, phone, email, address, notes). The change shows on every job card of that customer,
// and is written to the activity log.
const FIELDS = [
  ['name', 'Name'], ['phone', 'Phone'], ['email', 'Email'], ['address', 'Address'], ['notes', 'Notes'],
];

// Renders the Customer heading with the Edit button; shows `children` (the details) when not editing.
export default function CustomerEdit({ customerId, canEdit, onSaved, children }) {
  const [form, setForm] = useState(null); // null = closed
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const open = async () => {
    setError('');
    try {
      const c = await fetchCustomer(customerId);
      setForm(Object.fromEntries(FIELDS.map(([k]) => [k, c[k] || ''])));
    } catch (e) { setError(e.message); }
  };
  const save = async () => {
    if (!form.name.trim()) return setError('The customer needs a name');
    setBusy(true); setError('');
    try {
      await updateCustomer(customerId, Object.fromEntries(FIELDS.map(([k]) => [k, form[k].trim()])));
      setForm(null);
      onSaved();
    } catch (e) { setError(e.message); }
    setBusy(false);
  };

  return (
    <>
      <div className="detail-section-header">
        <h3>Customer</h3>
        {canEdit && !form && <button className="btn-text" onClick={open}>Edit customer</button>}
      </div>
      {!form && children}
      {!form && error && <div className="form-error">{error}</div>}
      {form && (
        <div className="customer-edit">
          {FIELDS.map(([k, label]) => (
            <label key={k}>{label}
              {k === 'notes' || k === 'address'
                ? <textarea rows={2} value={form[k]} onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))} />
                : <input type={k === 'email' ? 'email' : 'text'} value={form[k]} onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))} />}
            </label>
          ))}
          {error && <div className="form-error">{error}</div>}
          <p className="glass-note">This changes the customer on all their job cards.</p>
          <div className="customer-edit-actions">
            <button className="pill pill-yellow" onClick={save} disabled={busy}>{busy ? 'Saving...' : 'Save customer'}</button>
            <button className="btn-text" onClick={() => { setForm(null); setError(''); }}>Cancel</button>
          </div>
        </div>
      )}
    </>
  );
}
