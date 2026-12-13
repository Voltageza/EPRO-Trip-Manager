import { Router } from 'express';
import { getUserCount, createUser, authenticate, generateToken, getUser } from '../services/authService.js';
import { requireAuth } from '../middleware/auth.js';
import { logActivity } from '../services/activityLog.js';

const router = Router();

// Check if setup is needed (0 users)
router.get('/status', (req, res) => {
  const count = getUserCount();
  res.json({ needsSetup: count === 0 });
});

// Create first admin account (only works when 0 users exist)
router.post('/setup', async (req, res) => {
  if (getUserCount() > 0) {
    return res.status(403).json({ error: 'Setup already completed' });
  }

  const { username, password, displayName, default_vehicle } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password required' });
  }
  if (password.length < 10) {
    return res.status(400).json({ error: 'Password must be at least 10 characters' });
  }

  try {
    const user = await createUser(username, password, displayName, 'admin', default_vehicle);
    const token = generateToken(user);
    res.locals.audited = true;
    logActivity({ user, action: 'created first admin account', entity: 'user', entityId: user.id });
    res.json({ token, user });
  } catch (err) {
    if (err.message.includes('UNIQUE')) {
      return res.status(409).json({ error: 'Username already exists' });
    }
    res.status(500).json({ error: err.message });
  }
});

// Login
router.post('/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password required' });
  }

  const user = await authenticate(username, password);
  res.locals.audited = true; // logged here, without the password
  if (!user) {
    logActivity({ actor: String(username).slice(0, 80), action: 'failed sign-in' });
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  logActivity({ user, action: 'signed in', entity: 'user', entityId: user.id });
  const token = generateToken(user);
  res.json({ token, user });
});

// Get current user profile
router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

export default router;
