import React, { useCallback, useEffect, useState } from 'react';
import SignOff from './SignOff.jsx';
import TeamJobs from './TeamJobs.jsx';
import Icon from './Icon.jsx';
import { fetchFieldPeople, fieldLogin, fetchMyJobs, fetchLunch, startLunch, endLunch, FIELD_TOKEN_KEY } from '../api/api.js';

// The electricians' own app (open /field on the bakkie's tablet or a phone).
//   1. Tap your name
//   2. Type your 4-digit PIN on the big number pad
//   3. Your team's open jobs -> tap one -> sign it off
// The sign-in lasts one working day (16 hours).
const NAME_KEY = 'epro-field-name';

export default function FieldApp() {
  const [name, setName] = useState(() => (localStorage.getItem(FIELD_TOKEN_KEY) ? localStorage.getItem(NAME_KEY) : null));

  const signOut = useCallback(() => {
    localStorage.removeItem(FIELD_TOKEN_KEY);
    localStorage.removeItem(NAME_KEY);
    setName(null);
  }, []);

  // Token too old or PIN removed by the office: back to the sign-in screen
  useEffect(() => {
    window.addEventListener('auth-expired', signOut);
    return () => window.removeEventListener('auth-expired', signOut);
  }, [signOut]);

  const signedIn = (data) => {
    localStorage.setItem(FIELD_TOKEN_KEY, data.token);
    localStorage.setItem(NAME_KEY, data.name);
    setName(data.name);
  };

  return (
    <div className="app glass-app field-app">
      <nav className="top-nav field-nav">
        <span className="nav-home"><span className="nav-ring" aria-hidden="true" />E-Pro Jobs</span>
        {name && (
          <span className="field-who">
            <span className="nav-user"><Icon name="user" size={18} /> {name}</span>
            <button className="btn-nav" onClick={signOut}>Sign out</button>
          </span>
        )}
      </nav>
      <main className="main-content">
        {name ? <MyJobs /> : <SignIn onSignedIn={signedIn} />}
      </main>
    </div>
  );
}

// ---------- sign in: name tiles, then PIN pad ----------
function SignIn({ onSignedIn }) {
  const [people, setPeople] = useState(null);
  const [who, setWho] = useState(null);
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { fetchFieldPeople().then(setPeople).catch(e => setError(e.message)); }, []);

  // Sends the PIN as soon as the 4th number is tapped
  const press = async (digit) => {
    if (busy) return;
    const next = (pin + digit).slice(0, 4);
    setPin(next);
    setError('');
    if (next.length < 4) return;
    setBusy(true);
    try {
      onSignedIn(await fieldLogin(who, next));
    } catch (e) {
      setError(e.message);
      setPin('');
    } finally {
      setBusy(false);
    }
  };

  if (!who) {
    return (
      <div className="glass-page fx-page">
        <h1 className="glass-h1">Who is signing in?</h1>
        {error && <div className="form-error">{error}</div>}
        {people && people.length === 0 && (
          <p className="glass-note">Nobody can sign in yet. The office must put you in a team and give you a PIN.</p>
        )}
        <div className="sq-grid sq-grid--teams">
          {(people || []).map(p => (
            <button key={p.name} className="sq sq-team" onClick={() => setWho(p.name)}>
              <span className="sq-team-name">{p.name}</span>
              <span className="sq-team-helpers">{p.team === p.name ? 'Team leader' : `${p.team}'s team`}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="glass-page fx-page fx-pin-page">
      <button className="link-back" onClick={() => { setWho(null); setPin(''); setError(''); }}>&larr; Not {who}?</button>
      <h1 className="glass-h1">{who}</h1>
      <p className="glass-note">Type your 4-number PIN</p>
      <div className="field-pin-dots" aria-label={`${pin.length} of 4 numbers`}>
        {[0, 1, 2, 3].map(i => <span key={i} className={i < pin.length ? 'on' : ''} />)}
      </div>
      {error && <div className="form-error field-pin-error">{error}</div>}
      <div className="field-pad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(d => (
          <button key={d} className="field-key" onClick={() => press(d)} disabled={busy}>{d}</button>
        ))}
        <span />
        <button className="field-key" onClick={() => press('0')} disabled={busy}>0</button>
        <button className="field-key field-key--del" onClick={() => setPin(p => p.slice(0, -1))} aria-label="Delete">
          <Icon name="backspace" size={28} />
        </button>
      </div>
    </div>
  );
}

// ---------- my team's jobs ----------
// Big Lunch button: tap when the team stops for lunch, tap again when they start working.
// Lunch inside customer time is taken off that job's labour.
const clock = (iso) => (iso ? iso.slice(11, 16) : '');
function LunchButton() {
  const [lunch, setLunch] = useState(null); // { open, today: [...] }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { fetchLunch().then(setLunch).catch(e => setError(e.message)); }, []);
  if (!lunch) return null;
  const tap = async () => {
    setBusy(true); setError('');
    try { setLunch(await (lunch.open ? endLunch() : startLunch())); } catch (e) { setError(e.message); }
    setBusy(false);
  };
  const done = lunch.today.filter(l => l.end_at);
  return (
    <div className="fx-lunch-wrap">
      <button className={`sq fx-lunch ${lunch.open ? 'on' : ''}`} onClick={tap} disabled={busy}>
        <Icon name="cup" size={30} />
        <span className="fx-lunch-text">
          <strong>{lunch.open ? 'End lunch' : 'Start lunch'}</strong>
          <small>{lunch.open ? `Lunch started ${clock(lunch.open.start_at)}. Tap when you start working again.`
            : done.length ? `Lunch today: ${done.map(l => `${clock(l.start_at)}–${clock(l.end_at)}`).join(', ')}` : 'Tap when the team stops for lunch'}</small>
        </span>
      </button>
      {error && <div className="form-error">{error}</div>}
    </div>
  );
}

function MyJobs() {
  const [data, setData] = useState(null);
  const [jobId, setJobId] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    fetchMyJobs().then(d => { setData(d); setError(''); }).catch(e => setError(e.message));
  }, []);

  // Refresh every minute so new jobs from the office show up
  useEffect(() => {
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [load]);

  if (jobId) {
    return <SignOff jobId={jobId} teamLead={data?.team.lead}
      onClose={(changed) => { setJobId(null); if (changed) load(); window.scrollTo(0, 0); }} />;
  }
  if (!data) return <div className="fx-page">{error ? <div className="form-error">{error}</div> : <div className="spinner" />}</div>;

  const helpers = data.team.helpers.length ? ` with ${data.team.helpers.join(', ')}` : '';
  return (
    <div className="glass-page fx-page">
      <h1 className="glass-h1">{data.team.lead}'s team{helpers}</h1>
      <p className="glass-note">{data.jobs.length} open job{data.jobs.length === 1 ? '' : 's'}. Tap a job when you finish or stop.</p>
      {error && <div className="form-error">{error}</div>}
      <LunchButton />
      <TeamJobs jobs={data.jobs} onOpen={setJobId} />
    </div>
  );
}
