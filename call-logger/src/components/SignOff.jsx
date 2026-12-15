import React, { useEffect, useState } from 'react';
import {
  fetchJob, uploadPhotos, markNotFinished, finishJob, searchStock, fetchVehicles, fetchDayTrips, fetchSignoff,
} from '../api/api.js';
import Icon from './Icon.jsx';
import { WAITING_REASONS, WORK_DONE, STOCK_SOURCES, TRIP_BLOCKS, tripBlockOf, tripTotals, workDoneLabel, hoursText, typeLabel, tripMapUrl, looksLikePrivateStop, parseSolar, TRAVEL_FROM } from '../jobTypes.js';

// Sign-off for one job card, made for the team leader on a phone or tablet.
// Big clear buttons with simple line icons, one question per screen, almost no typing.
//
//   start   -> "Job finished?"  YES / NOT YET
//   notyet  -> pick a reason, job stays open
//   photos -> work -> stock -> trips -> check -> sent
const STEPS = ['photos', 'work', 'stock', 'trips', 'check'];

// Car Track times look like "2026-07-31 23:36:23+02"
const toDate = (t) => new Date(String(t).replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00'));
const hhmm = (t) => (t ? toDate(t).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' }) : '');
const isoDay = (d) => d.toLocaleDateString('en-CA'); // YYYY-MM-DD in local time
const shortAddress = (a) => (a || '').split(',').slice(0, 2).join(',');

export default function SignOff({ jobId, teamLead, onClose }) {
  const [job, setJob] = useState(null);
  const [step, setStep] = useState('start');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Not finished
  const [reason, setReason] = useState(null);
  const [reasonNote, setReasonNote] = useState('');

  // Finished
  const [work, setWork] = useState([]);          // tile ids
  const [workNote, setWorkNote] = useState('');
  const [stock, setStock] = useState([]);        // [{ code, description, qty, source, price }]
  const [source, setSource] = useState('pulled'); // which stock tile is open: pulled | boot | other
  const [otherText, setOtherText] = useState('');
  const [otherPrice, setOtherPrice] = useState('');
  const [stockQuery, setStockQuery] = useState('');
  const [stockHits, setStockHits] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [vehicle, setVehicle] = useState('');    // registration
  const [day, setDay] = useState(isoDay(new Date()));
  const [dayTrips, setDayTrips] = useState([]);
  const [nearDays, setNearDays] = useState({ prev: null, next: null }); // nearest days that have trips
  const [picked, setPicked] = useState({});      // trip id -> trip, with role: to | home | stock
  const [block, setBlock] = useState('to');      // which trip block is being filled
  const [travelFrom, setTravelFrom] = useState(null); // office | customer
  const [notPrivate, setNotPrivate] = useState({}); // trip ids where the team said "No, not a private stop"

  // Load the card, the bakkies, and anything already saved (e.g. after "sent back")
  useEffect(() => {
    fetchJob(jobId).then(j => {
      setJob(j);
      if (j.work_done) { try { setWork(JSON.parse(j.work_done)); } catch { /* ignore */ } }
      if (j.work_note) setWorkNote(j.work_note);
      if (j.vehicle_reg) setVehicle(j.vehicle_reg);
      if (j.travel_from) setTravelFrom(j.travel_from);
    }).catch(e => setError(e.message));
    fetchSignoff(jobId).then(s => {
      setStock(s.stock);
      setPicked(Object.fromEntries(s.trips.map(t => [t.id, t])));
    }).catch(() => {});
    fetchVehicles().then(list => {
      const active = list.filter(v => v.is_active !== 0);
      setVehicles(active);
      // Bakkies are named after their driver: start with the team leader's one
      const own = active.find(v => (v.description || '').toLowerCase() === (teamLead || '').toLowerCase());
      setVehicle(cur => cur || own?.registration || '');
    }).catch(() => {});
  }, [jobId, teamLead]);

  // Trips of the chosen bakkie on the chosen day
  useEffect(() => {
    if (step !== 'trips' || !vehicle) return;
    fetchDayTrips(jobId, vehicle, day)
      .then(r => { setDayTrips(r.trips); setNearDays({ prev: r.prev_day, next: r.next_day }); })
      .catch(() => { setDayTrips([]); setNearDays({ prev: null, next: null }); });
  }, [step, vehicle, day, jobId]);

  // Stock search: wait until typing stops
  useEffect(() => {
    if (stockQuery.trim().length < 2) { setStockHits([]); return; }
    const t = setTimeout(() => searchStock(stockQuery).then(setStockHits).catch(() => {}), 300);
    return () => clearTimeout(t);
  }, [stockQuery]);

  const run = async (fn) => {
    setBusy(true); setError('');
    try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  if (!job) return <div className="fx-page">{error ? <p className="form-error">{error}</p> : <div className="spinner" />}</div>;

  const photos = job.photos || [];
  const stepNo = STEPS.indexOf(step);
  const go = (s) => { setError(''); setStep(s); window.scrollTo(0, 0); };
  const next = () => go(STEPS[stepNo + 1]);
  const back = () => go(stepNo > 0 ? STEPS[stepNo - 1] : 'start');

  const addPhotos = (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    run(async () => { await uploadPhotos(jobId, files); setJob(await fetchJob(jobId)); });
  };

  const toggleWork = (id) => setWork(w => (w.includes(id) ? w.filter(x => x !== id) : [...w, id]));

  // One row per item per kind (the same breaker can be pulled AND from the boot)
  const keyOf = (s) => `${s.source}|${s.code}|${s.description}`;
  const addStock = (item) => {
    const row = { code: item.code, description: item.description, qty: 1, source };
    setStock(list => (list.some(s => keyOf(s) === keyOf(row))
      ? list.map(s => (keyOf(s) === keyOf(row) ? { ...s, qty: s.qty + 1 } : s))
      : [...list, row]));
    setStockQuery('');
    setStockHits([]);
  };
  // Other: typed description, optional price (rand)
  const addOther = () => {
    const description = otherText.trim();
    if (!description) return;
    setStock(list => [...list, { code: 'OTHER', description, qty: 1, source: 'other', price: Number(otherPrice) || null }]);
    setOtherText('');
    setOtherPrice('');
  };
  // Solar installs: the BOQ the office loaded. Tap a line to add it with the planned qty.
  const boq = job && job.job_type === 'solar' ? (parseSolar(job).boq || []) : [];
  const inStock = (b) => stock.some(s => s.source !== 'other' && (b.code ? s.code === b.code : s.description === b.description));
  const addBoq = (b) => {
    if (inStock(b)) return;
    setStock(list => [...list, { code: b.code, description: b.description, qty: b.qty, source }]);
  };
  const changeQty = (key, by) => setStock(list => list
    .map(s => (keyOf(s) === key ? { ...s, qty: Math.max(0, s.qty + by) } : s))
    .filter(s => s.qty > 0));

  // Tap a trip: it goes into the block that is lit up. Tap it again to take it out.
  // "Back to office" holds only one trip.
  const toggleTrip = (t, role = block) => setPicked(p => {
    const copy = { ...p };
    if (copy[t.id]?.role === role) { delete copy[t.id]; return copy; }
    if (role === 'home') for (const id of Object.keys(copy)) if (copy[id].role === 'home') delete copy[id];
    copy[t.id] = { ...t, role };
    return copy;
  });
  const dayText = (d) => new Date(d + 'T12:00:00').toLocaleDateString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short' });

  const tripList = Object.values(picked);
  const sums = tripTotals(tripList);
  const totals = { km: sums.km, travel: sums.travel_min, labour: sums.labour_min };

  const send = () => run(async () => {
    await finishJob(jobId, {
      work_done: work, work_note: workNote, stock,
      trips: tripList.map(t => ({ id: t.id, role: t.role || 'to' })), vehicle_reg: vehicle || null, travel_from: travelFrom,
    });
    go('sent');
  });

  const STEP_TITLES = { photos: 'Photos', work: 'Work done', stock: 'Stock used', trips: 'Trips', check: 'Check and send' };

  // A big choice tile: line icon + words. 'on' = picked.
  const Tile = ({ icon, label, hint, on, onClick }) => (
    <button className={`fx-tile ${on ? 'on' : ''}`} onClick={onClick} aria-pressed={on}>
      <Icon name={icon} size={28} />
      <span className="fx-tile-label">{label}</span>
      {hint && <small>{hint}</small>}
      {on && <span className="fx-tile-check"><Icon name="check" size={16} /></span>}
    </button>
  );

  const nav = (canGo, label = 'Next') => (
    <div className="fx-nav">
      <button className="pill pill-glass fx-back" onClick={back}><Icon name="left" size={18} /> Back</button>
      <button className="pill pill-yellow fx-next" onClick={next} disabled={!canGo || busy}>{label} <Icon name="right" size={18} /></button>
    </div>
  );

  return (
    <div className="fx-page">
      <button className="link-back" onClick={() => onClose(false)}>&larr; Back to my jobs</button>

      {/* Job header in the job type's colour, like the Call Logger cards */}
      <div className={`band fx-band sq--${job.job_type || 'electrical'}`}>
        <div>
          <div className="fx-ref">{job.reference_number} · {typeLabel(job.job_type)}</div>
          <h1>{job.customer_name || 'No customer'}</h1>
          {job.description && <div className="fx-desc">{job.description}</div>}
        </div>
      </div>

      {stepNo >= 0 && (
        <div className="fx-steps">
          <span>Step {stepNo + 1} of {STEPS.length} · {STEP_TITLES[step]}</span>
          <div className="fx-bar"><i style={{ width: `${((stepNo + 1) / STEPS.length) * 100}%` }} /></div>
        </div>
      )}
      {error && <div className="form-error">{error}</div>}

      {step === 'start' && (
        <>
          {job.sent_back_reason && job.status === 'in_progress' && (
            <div className="fx-warn">Sent back by the office: <strong>{job.sent_back_reason}</strong></div>
          )}
          {(job.customer_phone || job.customer_address) && (
            <div className="fx-contact glass-panel">
              {job.customer_phone && <a href={`tel:${job.customer_phone}`}><Icon name="phone" size={18} /> {job.customer_phone}</a>}
              {job.customer_address && <span><Icon name="pin" size={18} /> {job.customer_address}</span>}
            </div>
          )}
          {boq.length > 0 && (
            <div className="fx-list fx-boq">
              <div className="fx-group">BOQ for this job ({boq.length} items)</div>
              {boq.map((b, i) => (
                <div key={i} className="fx-row">
                  <span><strong>{b.description}</strong>{b.code && <small>{b.code}</small>}</span>
                  <b className="fx-boq-qty">{b.qty}</b>
                </div>
              ))}
            </div>
          )}
          <h2 className="fx-q">Is the job finished?</h2>
          <div className="fx-yesno">
            <button className="sq fx-big fx-big--yes" onClick={() => go('photos')}>
              <Icon name="check" size={44} /><span>Yes, finished</span>
            </button>
            <button className="sq fx-big fx-big--no" onClick={() => go('notyet')}>
              <Icon name="x" size={44} /><span>Not yet</span>
            </button>
          </div>
        </>
      )}

      {step === 'notyet' && (
        <>
          <h2 className="fx-q">Why is it not finished?</h2>
          <div className="fx-tiles">
            {WAITING_REASONS.map(r => <Tile key={r.id} icon={r.icon} label={r.label} on={reason === r.id} onClick={() => setReason(r.id)} />)}
          </div>
          <textarea className="fx-note" rows={2} placeholder="Short note (not needed)"
            value={reasonNote} onChange={e => setReasonNote(e.target.value)} />
          <div className="fx-nav">
            <button className="pill pill-glass fx-back" onClick={() => go('start')}><Icon name="left" size={18} /> Back</button>
            <button className="pill pill-yellow fx-next" disabled={!reason || busy}
              onClick={() => run(async () => { await markNotFinished(jobId, reason, reasonNote); onClose(true); })}>
              Save <Icon name="check" size={18} />
            </button>
          </div>
        </>
      )}

      {step === 'photos' && (
        <>
          <h2 className="fx-q">Photos of the finished work</h2>
          <label className="sq fx-big fx-big--camera">
            <Icon name="camera" size={44} /><span>{busy ? 'Sending...' : 'Take photo'}</span>
            <input type="file" accept="image/*" capture="environment" multiple hidden onChange={addPhotos} disabled={busy} />
          </label>
          {photos.length > 0 && (
            <div className="fx-photos">
              {photos.map(p => <img key={p.id} src={`/uploads/${p.filename}`} alt="" />)}
            </div>
          )}
          {photos.length === 0 && <p className="glass-note">At least 1 photo is needed.</p>}
          {nav(photos.length > 0)}
        </>
      )}

      {step === 'work' && (
        <>
          <h2 className="fx-q">What was done?</h2>
          <div className="fx-tiles">
            {WORK_DONE.map(w => <Tile key={w.id} icon={w.icon} label={w.label} on={work.includes(w.id)} onClick={() => toggleWork(w.id)} />)}
          </div>
          {/* "Other" needs a few words, so the office knows what was done */}
          <textarea className="fx-note" rows={2}
            placeholder={work.includes('other') ? 'What was done? (needed for Other)' : 'Short note (not needed)'}
            value={workNote} onChange={e => setWorkNote(e.target.value)} />
          {work.includes('other') && !workNote.trim() && <p className="glass-note">Other: write a few words about the work.</p>}
          {nav(work.length > 0 && (!work.includes('other') || workNote.trim().length > 0))}
        </>
      )}

      {step === 'stock' && (
        <>
          <h2 className="fx-q">Stock used</h2>
          {/* 1. Where the stock came from */}
          <div className="fx-tiles fx-tiles--3">
            {STOCK_SOURCES.map(src => <Tile key={src.id} icon={src.icon} label={src.label} hint={src.hint} on={source === src.id} onClick={() => setSource(src.id)} />)}
          </div>

          {/* 2. Pulled and boot: pick from the Pastel list. Other: type it. */}
          {source !== 'other' ? (
            <>
              {boq.length > 0 && (
                <div className="fx-list">
                  <div className="fx-group">From the BOQ: tap Add, then fix the number</div>
                  {boq.map((b, i) => (
                    <button key={i} className="fx-row fx-row--hit" onClick={() => addBoq(b)} disabled={inStock(b)}>
                      <span><strong>{b.description}</strong><small>{b.code || 'Not in stock list'} · BOQ {b.qty}</small></span>
                      <span className="fx-add">{inStock(b) ? 'Added' : 'Add'}</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="fx-search">
                <Icon name="search" size={20} />
                <input type="search" placeholder="Find stock, e.g. 20a breaker"
                  value={stockQuery} onChange={e => setStockQuery(e.target.value)} />
              </div>
              {stockHits.length > 0 && (
                <div className="fx-list">
                  {stockHits.map(h => (
                    <button key={h.code} className="fx-row fx-row--hit" onClick={() => addStock(h)}>
                      <span><strong>{h.description}</strong><small>{h.code}</small></span>
                      <span className="fx-add">Add</span>
                    </button>
                  ))}
                </div>
              )}
              {stockQuery.trim().length >= 2 && stockHits.length === 0 && <p className="glass-note">Nothing found. Try fewer words.</p>}
            </>
          ) : (
            <div className="fx-other">
              <input className="fx-input" placeholder="What was it? e.g. 2 m cable from Build It"
                value={otherText} onChange={e => setOtherText(e.target.value)} />
              <input className="fx-input fx-price" inputMode="decimal" placeholder="Price R (if known)"
                value={otherPrice} onChange={e => setOtherPrice(e.target.value.replace(/[^\d.]/g, ''))} />
              <button className="pill pill-yellow" onClick={addOther} disabled={!otherText.trim()}>Add</button>
              <p className="glass-note">Take a photo of the slip on the photo step.</p>
            </div>
          )}

          {/* 3. Everything picked so far, grouped by kind */}
          {STOCK_SOURCES.map(src => {
            const rows = stock.filter(s => (s.source || 'pulled') === src.id);
            if (!rows.length) return null;
            return (
              <div key={src.id} className="fx-list">
                <div className="fx-group">{src.label}</div>
                {rows.map(s => (
                  <div key={keyOf(s)} className="fx-row">
                    <span>
                      <strong>{s.description}</strong>
                      <small>{src.id === 'other' ? (s.price ? `R ${Number(s.price).toFixed(2)}` : 'No price') : s.code}</small>
                    </span>
                    <span className="fx-qty">
                      <button onClick={() => changeQty(keyOf(s), -1)} aria-label="Less">−</button>
                      <b>{s.qty}</b>
                      <button onClick={() => changeQty(keyOf(s), 1)} aria-label="More">+</button>
                    </span>
                  </div>
                ))}
              </div>
            );
          })}
          {nav(true, stock.length ? 'Next' : 'No stock used')}
        </>
      )}

      {step === 'trips' && (
        <>
          <h2 className="fx-q">Trips for this job</h2>
          {/* Where did the team drive from to get here? */}
          <p className="fx-sub">Where did you drive from?</p>
          <div className="fx-tiles fx-tiles--2">
            {TRAVEL_FROM.map(f => <Tile key={f.id} icon={f.icon} label={f.label} on={travelFrom === f.id} onClick={() => setTravelFrom(f.id)} />)}
          </div>
          <p className="glass-note">Tap a box on the left, then tap the trips that belong in it.</p>
          <div className="fx-trip-layout">
            {/* Left: the boxes, each with its km and time */}
            <div className="fx-blocks">
              {TRIP_BLOCKS.map(b => {
                const isLabour = b.id === 'labour';
                const part = sums[b.id];
                const isPrivate = b.id === 'private';
                const used = isPrivate ? part && part.count : part && (part.km || part.travel_min);
                const big = isLabour ? hoursText(sums.labour_min)
                  : isPrivate ? (used ? hoursText(part.stop_min) : '-')
                  : used ? hoursText(part.travel_min) : '-';
                const small = isLabour ? b.hint : isPrivate && used ? 'stopped · on no job' : used ? `${part.km} km` : b.hint;
                return (
                  <button key={b.id} className={`fx-block fx-block--${b.id} ${block === b.id ? 'on' : ''}`}
                    onClick={() => !isLabour && setBlock(b.id)} disabled={isLabour}>
                    <span className="fx-block-name"><Icon name={b.icon} size={18} /> {b.label}</span>
                    <span className="fx-block-value">{big}</span>
                    <small>{small}</small>
                  </button>
                );
              })}
            </div>

            {/* Right: bakkie, day, trips */}
            <div className="fx-trip-right">
              <select className="fx-input" value={vehicle} onChange={e => setVehicle(e.target.value)} aria-label="Bakkie">
                <option value="">Choose the bakkie</option>
                {vehicles.map(v => <option key={v.registration} value={v.registration}>{v.description || v.registration} ({v.registration})</option>)}
              </select>
              <div className="fx-day">
                <button className="pill pill-glass" onClick={() => nearDays.prev && setDay(nearDays.prev)} disabled={!nearDays.prev} aria-label="Earlier day with trips"><Icon name="left" size={18} /></button>
                <strong>{dayText(day)}</strong>
                <button className="pill pill-glass" onClick={() => nearDays.next && setDay(nearDays.next)} disabled={!nearDays.next} aria-label="Later day with trips"><Icon name="right" size={18} /></button>
              </div>
              {!vehicle && <p className="glass-note">Choose your bakkie first.</p>}
              {vehicle && dayTrips.length === 0 && (
                <div className="fx-empty glass-panel">
                  <span>No trips for this bakkie on {dayText(day)}.</span>
                  {nearDays.prev && <button className="pill pill-yellow" onClick={() => setDay(nearDays.prev)}>Show {dayText(nearDays.prev)}</button>}
                </div>
              )}
              <div className="fx-list">
                {dayTrips.map(t => {
                  const role = picked[t.id]?.role;
                  return (
                    <div key={t.id} className="fx-trip-item">
                      <div className="fx-trip-wrap">
                        <button className={`fx-trip ${role ? `on fx-trip--${role}` : ''}`} onClick={() => toggleTrip(t)}>
                          {/* Start and end of the trip: time and place */}
                          <span className="fx-trip-end"><b>From</b> <span className="fx-trip-clock">{hhmm(t.start_time)}</span> {shortAddress(t.start_address)}</span>
                          <span className="fx-trip-end"><b>To</b> <span className="fx-trip-clock">{hhmm(t.end_time)}</span> {shortAddress(t.end_address)}</span>
                          <span className="fx-trip-km">{(t.distance_km || 0).toFixed(1)} km · {hoursText(t.travel_min)} driving</span>
                          {role && <span className="fx-tag">{tripBlockOf(role).label}</span>}
                        </button>
                        {/* Separate button inside the card: opens the trip route in Google Maps (tapping the trip itself picks it) */}
                        {tripMapUrl(t) && (
                          <a className="fx-map" href={tripMapUrl(t)} target="_blank" rel="noopener noreferrer" aria-label="Show trip on map">
                            <Icon name="map" size={18} /> Map
                          </a>
                        )}
                      </div>
                      {/* Short stop after this trip: ask if it was private (shop, food). Its own strip under the card. */}
                      {!role && !notPrivate[t.id] && looksLikePrivateStop(t) && (
                        <div className="fx-ask">
                          <span className="fx-ask-text"><Icon name="cup" size={16} /> Stopped {hoursText(t.labour_min)} here. Private stop?</span>
                          <span className="fx-ask-buttons">
                            <button className="pill pill-glass" onClick={() => toggleTrip(t, 'private')}>Yes</button>
                            <button className="pill pill-glass" onClick={() => setNotPrivate(n => ({ ...n, [t.id]: true }))}>No</button>
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          {!travelFrom && tripList.some(t => (t.role || 'to') === 'to') && <p className="glass-note">Pick where you drove from.</p>}
          {nav(Boolean(travelFrom) || !tripList.some(t => (t.role || 'to') === 'to'), tripList.length ? 'Next' : 'No trip')}
        </>
      )}

      {step === 'check' && (
        <>
          <h2 className="fx-q">Check and send</h2>
          <div className="glass-panel fx-summary">
            <div><span>Photos</span><strong>{photos.length}</strong></div>
            <div><span>Work done</span><strong>{work.map(workDoneLabel).join(', ')}</strong></div>
            {workNote && <div><span>Note</span><strong>{workNote}</strong></div>}
            {stock.length === 0 && <div><span>Stock</span><strong>None</strong></div>}
            {STOCK_SOURCES.map(src => {
              const rows = stock.filter(s => (s.source || 'pulled') === src.id);
              return rows.length ? (
                <div key={src.id}><span>{src.label}</span><strong>{rows.map(s => `${s.qty} × ${s.description}`).join(', ')}</strong></div>
              ) : null;
            })}
            <div><span>Travel</span><strong>{hoursText(totals.travel)} · {totals.km} km</strong></div>
            <div><span>Labour</span><strong>{hoursText(totals.labour)}</strong></div>
            {sums.private.count > 0 && <div><span>Private stops</span><strong>{hoursText(sums.private.stop_min)} stopped · on no job</strong></div>}
          </div>
          <div className="fx-nav">
            <button className="pill pill-glass fx-back" onClick={back}><Icon name="left" size={18} /> Back</button>
            <button className="pill fx-send" onClick={send} disabled={busy}>
              <Icon name="check" size={22} /> {busy ? 'Sending...' : 'Send to office'}
            </button>
          </div>
        </>
      )}

      {step === 'sent' && (
        <div className="fx-sent glass-panel">
          <span className="fx-sent-tick"><Icon name="check" size={48} /></span>
          <h2 className="fx-q">Sent to the office</h2>
          <button className="pill pill-yellow" onClick={() => onClose(true)}>Back to my jobs</button>
        </div>
      )}
    </div>
  );
}
