import { Router } from 'express';
import db from '../db.js';
import bcrypt from 'bcryptjs';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { isValidPin } from '../services/pinGuard.js';

// Never send the PIN (even scrambled) to the screens: only whether one is set
const safe = ({ pin_hash, ...e }) => ({ ...e, has_pin: Boolean(pin_hash) });

const router = Router();

// GET /api/microsoft/electricians — list active electricians
router.get('/electricians', requireAuth, (req, res) => {
  try {
    const electricians = db.prepare(
      'SELECT * FROM electricians WHERE is_active = 1 ORDER BY name'
    ).all();
    res.json(electricians.map(safe));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/microsoft/electricians — add a new electrician
router.post('/electricians', requireAuth, (req, res) => {
  try {
    const { name, phone } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Name is required' });
    }
    const now = new Date().toISOString();
    const result = db.prepare(
      'INSERT INTO electricians (name, phone, is_active, created_at) VALUES (?, ?, 1, ?)'
    ).run(name.trim(), phone || null, now);
    const electrician = db.prepare('SELECT * FROM electricians WHERE id = ?').get(result.lastInsertRowid);
    res.status(201).json(safe(electrician));
  } catch (err) {
    if (err.message.includes('UNIQUE')) {
      return res.status(400).json({ error: 'An electrician with that name already exists' });
    }
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/microsoft/electricians/:id — update electrician
router.patch('/electricians/:id', requireAuth, (req, res) => {
  try {
    const elec = db.prepare('SELECT * FROM electricians WHERE id = ?').get(req.params.id);
    if (!elec) return res.status(404).json({ error: 'Electrician not found' });

    const fields = ['name', 'phone', 'is_active'];
    const updates = [];
    const values = [];
    for (const field of fields) {
      if (req.body[field] !== undefined) {
        updates.push(`${field} = ?`);
        values.push(req.body[field]);
      }
    }
    if (updates.length === 0) return res.json(safe(elec));
    values.push(req.params.id);

    db.prepare(`UPDATE electricians SET ${updates.join(', ')} WHERE id = ?`).run(...values);
    const updated = db.prepare('SELECT * FROM electricians WHERE id = ?').get(req.params.id);
    res.json(safe(updated));
  } catch (err) {
    if (err.message.includes('UNIQUE')) {
      return res.status(400).json({ error: 'An electrician with that name already exists' });
    }
    res.status(500).json({ error: err.message });
  }
});

// POST /api/microsoft/electricians/:id/pin  { pin } — admin sets the field-app PIN (pin: null removes it)
router.post('/electricians/:id/pin', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { pin } = req.body;
    if (pin !== null && !isValidPin(pin)) return res.status(400).json({ error: 'The PIN must be 4 numbers' });
    const hash = pin === null ? null : await bcrypt.hash(String(pin), 10);
    const result = db.prepare('UPDATE electricians SET pin_hash = ? WHERE id = ?').run(hash, req.params.id);
    if (result.changes === 0) return res.status(404).json({ error: 'Electrician not found' });
    res.locals.action = pin === null ? 'removed field-app PIN' : 'set field-app PIN';
    res.json(safe(db.prepare('SELECT * FROM electricians WHERE id = ?').get(req.params.id)));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/microsoft/electricians/:id — remove electrician
router.delete('/electricians/:id', requireAuth, (req, res) => {
  try {
    const result = db.prepare('DELETE FROM electricians WHERE id = ?').run(req.params.id);
    if (result.changes === 0) return res.status(404).json({ error: 'Electrician not found' });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
