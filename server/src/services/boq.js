// Installation BOQ (bill of quantities) for solar install job cards.
// The office copies the BOQ from a quote, sales order or spreadsheet and pastes it in.
// readBoq() turns that pasted text into rows, matching each line to the Pastel stock list
// where it can. compareBoq() puts the BOQ next to the stock the team says they used.
// Kept apart from the routes so it can be tested on its own.

// Lines that are headings or totals, not items
const SKIP = /^(code|item|description|qty|quantity|total|sub ?total|vat|excl|incl|discount|amount|price)\b/i;
const NUM = /^\d+(?:[.,]\d+)?$/;
const toNum = (t) => Number(String(t).replace(',', '.'));

// Split one pasted line into its parts. Copying from Excel or Pastel gives tabs;
// from a PDF or email usually two or more spaces, ";" or "|".
function cells(line) {
  const parts = line.split(/\t|;|\||\s{2,}/).map(s => s.trim()).filter(Boolean);
  return parts.length > 1 ? { parts, columns: true } : { parts: line.trim().split(/\s+/), columns: false };
}

// stock = [{ code, description }] from the Pastel list
export function readBoq(text, stock = []) {
  const byCode = new Map(stock.map(s => [String(s.code).toUpperCase(), s]));
  const byDesc = new Map(stock.map(s => [String(s.description).toUpperCase().replace(/\s+/g, ' '), s]));
  const rows = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    let line = raw.replace(/\bR\s?(?=\d)/g, '').trim();   // drop "R" in front of prices
    if (!line || SKIP.test(line) || !/[a-z]/i.test(line)) continue;

    // "3 x Panel 550W" or "Panel 550W x3"
    let qty = null;
    const lead = line.match(/^(\d+(?:[.,]\d+)?)\s*(?:x|×|\*)\s+(.+)$/i);
    const tail = line.match(/^(.+?)\s+(?:x|×|\*)\s*(\d+(?:[.,]\d+)?)$/i);
    if (lead) { qty = toNum(lead[1]); line = lead[2]; }
    else if (tail) { qty = toNum(tail[2]); line = tail[1]; }

    const { parts, columns } = cells(line);
    // A stock code: any column that is exactly a code. On a plain typed line only the
    // first word, and only if it looks like a code (has a digit or / - . in it), so that
    // "JA Solar panel" is not mistaken for stock code SOLAR.
    let item = null;
    const candidates = columns ? parts : (/[^a-z]/i.test(parts[0] || '') ? [parts[0]] : []);
    for (const p of candidates) { const hit = byCode.get(p.toUpperCase()); if (hit) { item = hit; break; } }
    const words = parts.filter(p => !(item && p.toUpperCase() === String(item.code).toUpperCase()));
    // Quantity = first number on the line (later numbers are prices and totals)
    if (qty == null) {
      const i = words.findIndex(p => NUM.test(p));
      if (i >= 0) qty = toNum(words[i]);
    }
    const description = words.filter(p => !NUM.test(p.replace(/\s/g, ''))).join(' ').trim();
    if (!item && description) item = byDesc.get(description.toUpperCase().replace(/\s+/g, ' ')) || null;
    if (!item && !description) continue;
    rows.push({
      code: item ? item.code : '',
      description: item ? item.description : description,
      qty: qty && qty > 0 ? qty : 1,
    });
  }
  // Same item twice: add the quantities together
  const merged = [];
  for (const r of rows) {
    const same = merged.find(m => (r.code ? m.code === r.code : !m.code && m.description.toLowerCase() === r.description.toLowerCase()));
    if (same) same.qty += r.qty; else merged.push({ ...r });
  }
  return merged;
}

// Clean up BOQ rows sent from the screen before saving
export function cleanBoq(rows) {
  if (!Array.isArray(rows)) return [];
  return rows
    .map(r => ({ code: String(r.code || '').trim(), description: String(r.description || '').trim(), qty: Number(r.qty) }))
    .filter(r => r.description && r.qty > 0)
    .slice(0, 300);
}

// BOQ next to the stock used. used = job_stock rows [{ code, description, qty }].
// diff = used - planned: above 0 is more than planned, below 0 is less.
export function compareBoq(boq = [], used = []) {
  // Typed "Other" stock is saved with code OTHER: match those on the description
  const key = (r) => (r.code && r.code !== 'OTHER' ? `c:${r.code.toUpperCase()}` : `d:${String(r.description).toLowerCase().trim()}`);
  const usedBy = new Map();
  for (const u of used) {
    const k = key(u);
    const prev = usedBy.get(k);
    usedBy.set(k, { code: u.code || '', description: u.description, qty: (prev?.qty || 0) + Number(u.qty || 0) });
  }
  const rows = boq.map(b => {
    const u = usedBy.get(key(b));
    usedBy.delete(key(b));
    const usedQty = u ? u.qty : 0;
    return { code: b.code, description: b.description, planned: b.qty, used: usedQty, diff: +(usedQty - b.qty).toFixed(2) };
  });
  const extra = [...usedBy.values()].map(u => ({ ...u, planned: 0, used: u.qty, diff: u.qty }));
  return { rows, extra };
}
