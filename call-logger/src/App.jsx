import React, { useState, useCallback, useEffect } from 'react';
import { useAuth } from './context/AuthContext.jsx';
import { fetchJobs, fetchTeams } from './api/api.js';
import Board from './components/Board.jsx';
import TypePage from './components/TypePage.jsx';
import ElectricalPage from './components/ElectricalPage.jsx';
import JobList from './components/JobList.jsx';
import JobForm from './components/JobForm.jsx';
import JobDetail from './components/JobDetail.jsx';
import ElectricianManager from './components/ElectricianManager.jsx';
import TeamLeader from './components/TeamLeader.jsx';
import PrintReport from './components/PrintReport.jsx';

// Screens: board (six squares) -> a type page -> a job card.
// 'list' is the old list, kept for archived and deleted cards.
export default function App() {
  const { user, logout } = useAuth();
  const [view, setView] = useState('board'); // board | type | form | detail | list | electricians | team
  const [page, setPage] = useState(null);    // which square was opened: electrical, solar, ..., unallocated
  const [returnTo, setReturnTo] = useState('board');
  const [query, setQuery] = useState('');           // board search text, kept when coming back from a card
  const [openTeam, setOpenTeam] = useState(null);   // Electrical: team id being viewed, or 'other'
  const [selectedJobId, setSelectedJobId] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [teams, setTeams] = useState([]);
  const [refreshKey, setRefreshKey] = useState(0);

  const refresh = useCallback(() => setRefreshKey(k => k + 1), []);

  // All current (not archived, not deleted) job cards, used by the board and type pages
  useEffect(() => {
    fetchJobs().then(setJobs).catch(() => {});
    fetchTeams().then(setTeams).catch(() => {});
  }, [refreshKey]);

  // Auto-refresh every 30s and when the tab regains focus
  useEffect(() => {
    const interval = setInterval(refresh, 30000);
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  const openJob = (job) => {
    setReturnTo(view);
    setSelectedJobId(job.id);
    setView('detail');
  };
  const goBoard = () => { setView('board'); setPage(null); setOpenTeam(null); };
  const goBack = () => { setView(returnTo); setSelectedJobId(null); refresh(); };

  return (
    <div className="app glass-app">
      <nav className="top-nav">
        <div className="nav-brand">
          <button className="nav-home" onClick={goBoard}><span className="nav-ring" aria-hidden="true" />E-Pro Job Cards</button>
        </div>
        <div className="nav-right">
          <button
            className={`btn-nav ${view === 'team' ? 'btn-nav-active' : ''}`}
            onClick={() => setView(view === 'team' ? 'board' : 'team')}
          >
            Team leader
          </button>
          <button
            className={`btn-nav ${view === 'print' ? 'btn-nav-active' : ''}`}
            onClick={() => setView(view === 'print' ? 'board' : 'print')}
          >
            Print job cards
          </button>
          <button
            className={`btn-nav ${view === 'electricians' ? 'btn-nav-active' : ''}`}
            onClick={() => setView(view === 'electricians' ? 'board' : 'electricians')}
          >
            Electricians
          </button>
          <span className="nav-user">{user.display_name || user.username}</span>
          <button className="btn-text nav-logout" onClick={logout}>Sign Out</button>
        </div>
      </nav>

      <main className="main-content">
        {view === 'board' && (
          <Board
            jobs={jobs}
            teams={teams}
            onOpen={(id) => { setPage(id); setView('type'); }}
            onNewJob={() => { setReturnTo('board'); setView('form'); }}
            onAllCards={() => setView('list')}
            onSelectJob={openJob}
            query={query}
            setQuery={setQuery}
          />
        )}
        {view === 'type' && page === 'electrical' && (
          <ElectricalPage jobs={jobs} teams={teams} onTeamsChanged={refresh} onBack={goBoard} onSelectJob={openJob}
            openTeam={openTeam} setOpenTeam={setOpenTeam} />
        )}
        {view === 'type' && page && page !== 'electrical' && (
          <TypePage type={page} jobs={jobs} teams={teams} onBack={goBoard} onSelectJob={openJob} />
        )}
        {view === 'list' && (
          <JobList
            onSelectJob={openJob}
            onNewJob={() => { setReturnTo('list'); setView('form'); }}
            refreshKey={refreshKey}
            onBack={goBoard}
          />
        )}
        {view === 'form' && (
          <JobForm
            defaultType={page && page !== 'unallocated' ? page : 'electrical'}
            onCreated={(job) => { refresh(); setReturnTo('board'); setSelectedJobId(job.id); setView('detail'); }}
            onCancel={() => setView(returnTo)}
          />
        )}
        {view === 'detail' && selectedJobId && (
          <JobDetail jobId={selectedJobId} onBack={goBack} onUpdated={refresh} />
        )}
        {view === 'team' && (
          <TeamLeader jobs={jobs} teams={teams} onChanged={refresh} onBack={goBoard} />
        )}
        {view === 'print' && (
          <PrintReport teams={teams} onBack={goBoard} />
        )}
        {view === 'electricians' && (
          <ElectricianManager onBack={goBoard} />
        )}
      </main>
    </div>
  );
}
