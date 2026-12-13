// Pastel stock list, used to pick the stock used on a job card.
// The list is a file stock.json: rows of [code, description, balance].
// Where it is read from (first one that exists):
//   1. STOCK_FILE in .env
//   2. stock.json next to the database (on the server: /var/lib/epro-trips/stock.json)
//   3. server/data/stock.json (on the office PC)
// It is NOT kept in git (the repository is public). To update it, replace the file
// with a new Pastel export (same format) and restart the server.
import { Router } from 'express';
import { readFileSync, existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import config from '../config.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const STOCK_FILE = [
  process.env.STOCK_FILE,
  resolve(dirname(config.dbPath), 'stock.json'),
  resolve(__dirname, '../../data/stock.json'),
].find(f => f && existsSync(f));

// Read the file once, the first time someone searches
let stock = null;
export function loadStock() {
  if (stock) return stock;
  stock = STOCK_FILE
    ? JSON.parse(readFileSync(STOCK_FILE, 'utf8')).map(([code, description]) => ({ code, description }))
    : [];
  return stock;
}

const router = Router();

// GET /api/stock?search=20a breaker  -> up to 40 items where every word appears in the code or description
router.get('/', (req, res) => {
  const words = String(req.query.search || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return res.json([]);
  const found = loadStock()
    .filter(s => {
      const text = `${s.code} ${s.description}`.toLowerCase();
      return words.every(w => text.includes(w));
    })
    .slice(0, 40);
  res.json(found);
});

export default router;
