import { Router } from 'express';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import db from '../db.js';
import { listUsers, createUser, setUserActive, resetPassword, setDefaultVehicle } from '../services/authService.js';

const router = Router();

// All admin routes require auth + admin role
router.use(requireAuth, requireAdmin);

// List all users
router.get('/users', (req, res) => {
  res.json(listUsers());
});

// Create a new user
router.post('/users', async (req, res) => {
  const { username, password, displayName, role, default_vehicle } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password required' });
  }
  if (password.length < 10) {
    return res.status(400).json({ error: 'Password must be at least 10 characters' });
  }

  try {
    const user = await createUser(username, password, displayName, role || 'user', default_vehicle);
    res.json(user);
  } catch (err) {
    if (err.message.includes('UNIQUE')) {
      return res.status(409).json({ error: 'Username already exists' });
    }
    res.status(500).json({ error: err.message });
  }
});

// Update user (toggle active, reset password)
router.patch('/users/:id', async (req, res) => {
  const id = parseInt(req.params.id);
  const { is_active, password, default_vehicle } = req.body;

  if (id === req.user.id && is_active !== undefined && !is_active) {
    return res.status(400).json({ error: 'You cannot disable your own account' });
  }

  try {
    let user;
    if (is_active !== undefined) {
      user = setUserActive(id, is_active);
    }
    if (password) {
      if (password.length < 10) {
        return res.status(400).json({ error: 'Password must be at least 10 characters' });
      }
      user = await resetPassword(id, password);
    }
    if (default_vehicle !== undefined) {
      user = setDefaultVehicle(id, default_vehicle);
    }
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json(user);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Activity log, newest first (admin only)
router.get('/activity', (req, res) => {
  const limit = Math.min(parseInt(req.query.limit, 10) || 200, 1000);
  res.json(db.prepare('SELECT * FROM activity_log ORDER BY id DESC LIMIT ?').all(limit));
});

export default router;
