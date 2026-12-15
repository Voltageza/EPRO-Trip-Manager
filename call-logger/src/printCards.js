// Printing signed-off job cards, in the layout of the paper job card.
// Used for one card (Print job card on the card) and for the team report (many cards).
import { workDoneLabel, hoursText, STOCK_SOURCES, tripBlockOf, travelFromLabel } from './jobTypes.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const when = (iso) => (iso ? new Date(iso).toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'short' }) : '');
const workOf = (job) => { try { return JSON.parse(job.work_done || '[]'); } catch { return []; } };
const privMin = (tot) => tot?.private?.stop_min || 0;  // only the time stopped; the drive is travel

// One job card as HTML
function cardHtml(job, data) {
  const tot = data?.totals;
  const trips = (data?.trips || []).map(t => `
    <tr><td>${esc(tripBlockOf(t.role).label)}</td><td>${esc(t.trip_date)}</td><td>${esc(t.vehicle_name || t.registration)}</td>
    <td>${esc(t.start_address)}</td><td>${esc(t.end_address)}</td><td>${hoursText(t.travel_min)}</td>
    <td>${(t.distance_km || 0).toFixed(1)}</td><td>${(t.role || 'to') === 'to' ? hoursText(t.labour_min) : '-'}</td></tr>`).join('');
  const stock = STOCK_SOURCES.map(src => {
    const rows = (data?.stock || []).filter(s => (s.source || 'pulled') === src.id);
    if (!rows.length) return '';
    return `<tr><th colspan="4">${esc(src.label)}${src.id === 'boot' ? ' (put back in the bakkie)' : ''}</th></tr>` + rows.map(s =>
      `<tr><td>${esc(s.code)}</td><td>${esc(s.description)}</td><td>${s.qty}</td><td>${s.price ? 'R ' + Number(s.price).toFixed(2) : ''}</td></tr>`).join('');
  }).join('');
  const work = workOf(job);
  return `<section class="card">
<h1>Electrical Pro job card ${esc(job.reference_number)}</h1>
<div class="grid">
 <b>Customer</b><span>${esc(job.customer_name)}</span>
 <b>Address</b><span>${esc(job.customer_address)}</span>
 <b>Phone</b><span>${esc(job.customer_phone)}</span>
 <b>Team leader</b><span>${esc(job.assigned_to)}</span>
 <b>Signed off</b><span>${esc(job.finished_by)}, ${esc(when(job.finished_at))}</span>
 ${job.invoiced_at ? `<b>Invoiced</b><span>${esc(job.invoiced_by)}, ${esc(when(job.invoiced_at))}</span>` : ''}
</div>
<h2>Job description</h2><p>${esc(job.description)}</p>
<h2>Work done</h2><p>${esc(work.map(workDoneLabel).join(', '))}${job.work_note ? '<br>' + esc(job.work_note) : ''}</p>
<h2>Trips</h2>${job.travel_from ? `<p>${esc(travelFromLabel(job.travel_from))}</p>` : ''}
<table><tr><th>Kind</th><th>Date</th><th>Bakkie</th><th>From</th><th>To</th><th>Travel</th><th>km</th><th>Labour</th></tr>${trips || '<tr><td colspan="8">None</td></tr>'}</table>
<h2>Time split</h2>
<table><tr><th>Travel</th><th>km</th><th>Labour</th><th>Lunch (not billed)</th><th>Private stops (not billed)</th></tr>
<tr><td>${hoursText(tot?.travel_min ?? 0)}</td><td>${tot?.km ?? 0}</td><td>${hoursText(tot?.labour_min ?? 0)}</td><td>${hoursText(tot?.lunch_min || 0)}</td><td>${hoursText(privMin(tot))}</td></tr></table>
<h2>Spares</h2>
<table><tr><th>Code</th><th>Description</th><th>Qty</th><th>Price</th></tr>${stock || '<tr><td colspan="4">None</td></tr>'}</table>
<div class="sign"><div>Checked by (office)</div><div>Pastel invoice no.</div></div>
</section>`;
}

// Summary table for the team report: one line per job, plus totals
function summaryHtml(cards, title) {
  const sum = { travel: 0, km: 0, labour: 0, lunch: 0, priv: 0 };
  const rows = cards.map(({ job, data }) => {
    const t = data.totals;
    sum.travel += t.travel_min; sum.km += t.km; sum.labour += t.labour_min; sum.lunch += t.lunch_min || 0; sum.priv += privMin(t);
    return `<tr><td>${esc(job.reference_number)}</td><td>${esc(when(job.finished_at))}</td><td>${esc(job.customer_name)}</td>
      <td>${esc(workOf(job).map(workDoneLabel).join(', '))}</td><td>${data.stock.length}</td>
      <td>${hoursText(t.travel_min)}</td><td>${t.km}</td><td>${hoursText(t.labour_min)}</td><td>${hoursText(t.lunch_min || 0)}</td><td>${hoursText(privMin(t))}</td></tr>`;
  }).join('');
  return `<section class="card">
<h1>${esc(title)}</h1>
<table><tr><th>Job card</th><th>Signed off</th><th>Customer</th><th>Work done</th><th>Stock lines</th><th>Travel</th><th>km</th><th>Labour</th><th>Lunch</th><th>Private</th></tr>
${rows || '<tr><td colspan="10">No signed-off job cards</td></tr>'}
<tr><th colspan="5">Total (${cards.length} job card${cards.length === 1 ? '' : 's'})</th><th>${hoursText(sum.travel)}</th><th>${Math.round(sum.km * 10) / 10}</th>
<th>${hoursText(sum.labour)}</th><th>${hoursText(sum.lunch)}</th><th>${hoursText(sum.priv)}</th></tr></table>
</section>`;
}

// Open the print window. cards = [{ job, data }] (data = the sign-off summary from the server)
// title: shown at the top for a report; onePerPage: each card starts on a new page
export function printJobCards(cards, { title = '', onePerPage = true } = {}) {
  const parts = [];
  if (title) parts.push(summaryHtml(cards, title));
  for (const c of cards) parts.push(cardHtml(c.job, c.data));
  const html = `<!DOCTYPE html><html><head><title>${esc(title || cards[0]?.job.reference_number || 'Job cards')}</title>
<style>
 body{font:13px Arial,sans-serif;color:#000;margin:20px}
 h1{font-size:18px;margin:0 0 4px} h2{font-size:14px;margin:14px 0 4px;border-bottom:1px solid #000}
 table{border-collapse:collapse;width:100%} td,th{border:1px solid #999;padding:3px 5px;text-align:left;vertical-align:top}
 .grid{display:grid;grid-template-columns:150px 1fr;gap:3px 10px}
 .sign{margin-top:30px;display:flex;gap:40px} .sign div{flex:1;border-top:1px solid #000;padding-top:4px}
 .card{margin-bottom:28px}
 ${onePerPage ? '.card + .card{page-break-before:always;break-before:page}' : '.card + .card{border-top:2px dashed #999;padding-top:16px}'}
</style></head><body>
${parts.join('\n')}
<script>window.onload=()=>window.print()</script>
</body></html>`;
  const w = window.open('', '_blank');
  if (!w) return alert('Allow pop-ups to print the job cards.');
  w.document.write(html);
  w.document.close();
}
