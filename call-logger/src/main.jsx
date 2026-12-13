import React from 'react';
import ReactDOM from 'react-dom/client';
import { AuthProvider } from './context/AuthContext.jsx';
import AuthGate from './components/AuthGate.jsx';
import FieldApp from './components/FieldApp.jsx';
import { enableFieldApi } from './api/api.js';
import './styles/index.css';
import './styles/glass.css';

// /call-logger/field (or just /field) = the electricians' app with its own PIN sign-in.
// Everything else = the office Call Logger.
const isField = window.location.pathname.startsWith('/call-logger/field');
if (isField) enableFieldApi();

ReactDOM.createRoot(document.getElementById('root')).render(
  isField ? <FieldApp /> : (
    <AuthProvider>
      <AuthGate />
    </AuthProvider>
  )
);
