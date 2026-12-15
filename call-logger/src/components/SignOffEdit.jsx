import React, { useEffect, useState } from 'react';
import { editSignoff, searchStock } from '../api/api.js';
import { WORK_DONE, STOCK_SOURCES } from '../jobTypes.js';

// Office correction of a signed-off job card (before it is invoiced):
// what was done, the note, and the stock list (change qty, remove, add from Pastel or typed).
export default function SignOffEdit({ job, stock: startStock, onSaved, onCancel }) {
  let startWork = [];
  try { startWork = JSON.parse(job.work_done || '[]'); } catch { /* ignore */ }
  const [work, setWork] = useState(startWork);
  const [note, setNote] = useState(job.work_note || '');
  const [stock, setStock] = useState(startStock.map(s => ({ ...s })));
  const [source, setSource] = useState('pulled');
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState([]);
  const [other, setOther] = useState({ description: '', price: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (query.trim().length < 2) { setHits([]); return; }
    const t = setTimeout(() => searchStock(query).then(setHits).catch(() => setHits([])), 250);
    return () => clearTimeout(t);
  }, [query]);

  const toggle = (id) => setWork(w => (w.includes(id) ? w.filter(x => x !== id) : [...w, id]));
  const setQty = (i, v) => setStock(list => list.map((s, j) => (j === i ? { ...s, qty: v } : s)));
  const remove = (i) => setStock(list => list.filter((_, j) => j !== i));
  const add = (row) => { setStock(list => [...list, row]); setQuery(''); setHits([]); };

  const save = async () => {
    setBusy(true); setError('');
    try {
      const data = await editSignoff(job.id, { work_done: work, work_note: note, stock: stock.filter(s => Number(s.qty) > 0) });
      onSaved(data);
    } catch (e) { setError(e.message); }
    setBusy(false);
  };

  return (
    <div className="so-edit">
      <h4>What was done</h4>
      <div className="pill-row">
        {WORK_DONE.map(w => (
          <button key={w.id} className={`pill ${work.includes(w.id) ? 'pill-yellow' : 'pill-glass'}`} aria-pressed={work.includes(w.id)}
            onClick={() => toggle(w.id)}>{w.label}</button>
        ))}
      </div>
      <label className="solar-note">Note
        <textarea rows={2} value={note} onChange={e => setNote(e.target.value)} />
      </label>

      <h4>Stock used</h4>
      <table className="so-table">
        <thead><tr><th>Kind</th><th>Code</th><th>Description</th><th>Qty</th><th>Price</th><th /></tr></thead>
        <tbody>
          {stock.map((s, i) => (
            <tr key={i}>
              <td>{STOCK_SOURCES.find(x => x.id === (s.source || 'pulled'))?.label}</td>
              <td>{s.source === 'other' ? '' : s.code}</td><td>{s.description}</td>
              <td><input className="boq-qty" type="number" min="0" step="any" value={s.qty} onChange={e => setQty(i, e.target.value)} /></td>
              <td>{s.source === 'other' && s.price ? `R ${Number(s.price).toFixed(2)}` : ''}</td>
              <td><button className="btn-text" onClick={() => remove(i)}>Remove</button></td>
            </tr>
          ))}
          {stock.length === 0 && <tr><td colSpan={6} className="glass-note">No stock</td></tr>}
        </tbody>
      </table>

      <p className="solar-label">Add stock</p>
      <div className="pill-row">
        {STOCK_SOURCES.map(src => (
          <button key={src.id} className={`pill ${source === src.id ? 'pill-yellow' : 'pill-glass'}`} onClick={() => setSource(src.id)}>{src.label}</button>
        ))}
      </div>
      {source !== 'other' ? (
        <>
          <input className="search-input so-edit-search" type="search" placeholder="Find stock, e.g. 20a breaker" value={query} onChange={e => setQuery(e.target.value)} />
          {hits.slice(0, 12).map(h => (
            <button key={h.code} className="so-edit-hit" onClick={() => add({ code: h.code, description: h.description, qty: 1, source })}>
              <strong>{h.description}</strong> <small>{h.code}</small> <span>Add</span>
            </button>
          ))}
        </>
      ) : (
        <div className="so-back">
          <input placeholder="What was it?" value={other.description} onChange={e => setOther(o => ({ ...o, description: e.target.value }))} />
          <input placeholder="Price R" inputMode="decimal" value={other.price} onChange={e => setOther(o => ({ ...o, price: e.target.value.replace(/[^\d.]/g, '') }))} />
          <button className="pill pill-glass" disabled={!other.description.trim()}
            onClick={() => { add({ code: 'OTHER', description: other.description.trim(), qty: 1, source: 'other', price: Number(other.price) || null }); setOther({ description: '', price: '' }); }}>Add</button>
        </div>
      )}

      {error && <div className="form-error">{error}</div>}
      <div className="solar-actions">
        <button className="pill pill-yellow" onClick={save} disabled={busy || work.length === 0}>{busy ? 'Saving...' : 'Save changes'}</button>
        <button className="pill pill-glass" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </div>
  );
}
