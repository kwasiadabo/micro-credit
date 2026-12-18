#!/usr/bin/env node
/**
 * Variable-X vendor console: the SikaDesk bill payments waiting for confirmation at every company, confirmed or
 * refused with one click; each company's receipt register (every receipt number its system issued, used or not), and
 * a receipt number looked up across all companies. For the vendor only, run on the vendor's own computer; not part of a company's SikaDesk.
 *
 *   node apps/api/scripts/vendor-console.js                 open http://127.0.0.1:4600
 *   node apps/api/scripts/vendor-console.js --check         after a deploy: each company up, migrated, key accepted
 *   options: --config <file> (default ~/.sikadesk-vendor.json, or VENDOR_CONSOLE_CONFIG), --port <n> (default 4600)
 *
 * The config file holds each company's address and its VENDOR_CONFIRM_KEY; keep it readable by you only (chmod 600):
 *   { "companies": [ { "name": "First Time Grade Consult", "url": "https://ftg.example.com", "key": "..." } ] }
 *
 * The keys never reach the browser: the page asks this script, which calls each company's /api/v1/vendor-confirm.
 * It listens on 127.0.0.1 only, answers only requests addressed to it by that name, and needs the page's token to act.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; };
const configPath = path.resolve(opt('config', process.env.VENDOR_CONSOLE_CONFIG ?? path.join(os.homedir(), '.sikadesk-vendor.json')));
const port = Number(opt('port', 4600));

function loadConfig() {
  if (!fs.existsSync(configPath)) {
    console.error(`No config at ${configPath}. Create it with:\n{ "companies": [ { "name": "Company", "url": "https://company.example.com", "key": "<its VENDOR_CONFIRM_KEY>" } ] }`);
    process.exit(1);
  }
  const mode = fs.statSync(configPath).mode & 0o077;
  if (mode && process.platform !== 'win32') console.warn(`Warning: ${configPath} can be read by other users of this computer; run: chmod 600 "${configPath}"`);
  const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const companies = (cfg.companies ?? []).map((c, i) => ({ id: i, name: String(c.name ?? `Company ${i + 1}`), url: String(c.url ?? '').replace(/\/+$/, ''), key: String(c.key ?? '') }));
  if (!companies.length) { console.error('The config lists no companies.'); process.exit(1); }
  return companies;
}

/** Call a company's vendor endpoint: { status, body } or a reason it could not be reached. */
async function call(company, method, p = '', body) {
  try {
    const res = await fetch(`${company.url}/api/v1/vendor-confirm${p}`, {
      method,
      headers: { 'X-Vendor-Key': company.key, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
    const json = await res.json().catch(() => null);
    return { status: res.status, body: json };
  } catch (err) {
    return { status: 0, body: null, reason: err.name === 'TimeoutError' ? 'no answer within 20 seconds' : err.cause?.code ?? err.cause?.errors?.[0]?.code ?? err.cause?.message ?? err.message };
  }
}

const explain = (r) => (r.status === 0 ? `cannot reach it (${r.reason})`
  : r.body?.error?.code === 'VENDOR_CONFIRM_OFF' ? 'confirming is off there: VENDOR_CONFIRM_KEY is not set on its server'
    : r.status === 404 && !r.body?.error ? 'no SikaDesk vendor endpoint at this address: check the url, or deploy the latest version'
    : r.status === 401 ? 'its server refused the key: the key in your config differs from its VENDOR_CONFIRM_KEY'
      : r.status >= 500 ? `its server failed (${r.status}): have migrations v58 and v59 been run?`
        : r.body?.error?.message ?? `answered ${r.status}`);

/** Every company's waiting payments. */
async function waiting(companies) {
  return Promise.all(companies.map(async (c) => {
    const r = await call(c, 'GET');
    return r.status === 200 ? { id: c.id, name: c.name, url: c.url, ok: true, bills: r.body.data } : { id: c.id, name: c.name, url: c.url, ok: false, error: explain(r), bills: [] };
  }));
}

/** After a deploy: up, database ready, vendor endpoint answering with the key. */
async function check(companies) {
  let bad = 0;
  for (const c of companies) {
    const ready = await fetch(`${c.url}/api/ready`, { signal: AbortSignal.timeout(20_000) }).then((r) => r.status, (e) => `unreachable (${e.cause?.code ?? e.cause?.errors?.[0]?.code ?? e.cause?.message ?? e.message})`);
    const v = await call(c, 'GET');
    const ok = ready === 200 && v.status === 200;
    if (!ok) bad += 1;
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${c.name} (${c.url})`);
    console.log(`     ready: ${ready === 200 ? 'yes' : ready}`);
    console.log(`     vendor confirm: ${v.status === 200 ? `yes, ${v.body.data.length} payment(s) waiting` : explain(v)}`);
  }
  process.exit(bad ? 1 : 0);
}

const page = (token) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>SikaDesk vendor console</title>
<style>
  body { font: 14px/1.45 system-ui, -apple-system, Segoe UI, sans-serif; margin: 0; background: #f6f7fb; color: #111827; }
  header { background: #0b1f4d; color: #fff; padding: 14px 24px; display: flex; align-items: center; gap: 16px; }
  header h1 { font-size: 17px; margin: 0; flex: 1; }
  main { max-width: 1150px; margin: 0 auto; padding: 20px 24px 60px; }
  section { background: #fff; border: 1px solid #e3e6ee; border-radius: 12px; margin-bottom: 18px; overflow: hidden; }
  section h2 { font-size: 15px; margin: 0; padding: 12px 16px; border-bottom: 1px solid #eef0f5; display: flex; gap: 10px; align-items: baseline; }
  section h2 small { color: #6b7280; font-weight: 400; }
  table { width: 100%; border-collapse: collapse; }
  th, td { text-align: left; padding: 9px 16px; border-bottom: 1px solid #f0f1f5; vertical-align: top; }
  th { font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: #6b7280; background: #fafbfd; }
  td.num { text-align: right; font-variant-numeric: tabular-nums; }
  .mono { font-family: ui-monospace, Menlo, monospace; font-size: 12.5px; }
  .muted { color: #6b7280; font-size: 12px; }
  .empty, .error { padding: 14px 16px; margin: 0; }
  .error { color: #9f1239; background: #fff1f2; }
  button { font: inherit; border-radius: 8px; padding: 6px 12px; cursor: pointer; border: 1px solid transparent; }
  .confirm { background: #047857; color: #fff; }
  .reject { background: #fff; color: #9f1239; border-color: #fecdd3; margin-left: 6px; }
  .refresh { background: #fff; color: #0b1f4d; }
  button:disabled { opacity: .5; cursor: default; }
  #note { margin: 0 0 16px; padding: 10px 14px; border-radius: 8px; display: none; }
  #note.ok { display: block; background: #ecfdf5; color: #065f46; }
  #note.bad { display: block; background: #fff1f2; color: #9f1239; }
</style></head>
<body>
<header><h1>SikaDesk vendor console · payments waiting for confirmation</h1><form onsubmit="lookup(event)" style="display:flex;gap:6px"><input id="rno" placeholder="Check a receipt number" style="font:inherit;padding:6px 10px;border-radius:8px;border:0;width:210px"><button class="refresh">Check</button></form><span id="when" class="muted" style="color:#c7d2fe"></span><button class="refresh" onclick="load()">Refresh</button></header>
<main><p id="note"></p><div id="list"><p class="muted">Loading…</p></div></main>
<script>
const TOKEN = ${JSON.stringify(token)};
const ghs = (m) => 'GH\\u00a2' + (Number(m || 0) / 100).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const month = (p) => p ? new Date(p + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const note = (text, ok) => { const n = document.getElementById('note'); n.textContent = text; n.className = ok ? 'ok' : 'bad'; };
let data = [];
async function load() {
  const r = await fetch('/api/waiting', { headers: { 'X-Console-Token': TOKEN } });
  data = await r.json();
  document.getElementById('when').textContent = 'as at ' + new Date().toLocaleTimeString();
  const total = data.reduce((t, c) => t + c.bills.length, 0);
  document.title = (total ? '(' + total + ') ' : '') + 'SikaDesk vendor console';
  document.getElementById('list').innerHTML = data.map((c) => '<section><h2>' + esc(c.name) + ' <small>' + esc(c.url) + '</small><button class="refresh" style="margin-left:auto;border:1px solid #e3e6ee" onclick="register(' + c.id + ')">Receipt register</button></h2><div id="reg-' + c.id + '"></div>' +
    (!c.ok ? '<p class="error">' + esc(c.error) + '</p>'
      : !c.bills.length ? '<p class="empty muted">Nothing waiting.</p>'
        : '<table><thead><tr><th>Bill</th><th>For</th><th class="num">Paid</th><th>Paid on</th><th>MoMo ID</th><th>Their receipt no.</th><th>Entered by</th><th></th></tr></thead><tbody>' +
          c.bills.map((b) => '<tr><td class="mono">' + esc(b.invoiceNo) + '</td><td>' + (b.kind === 'YEAR' ? 'Yearly plan<div class="muted">' + month(b.coversFrom) + ' to ' + month(b.coversTo) + '</div>' : month(b.period)) + '</td>' +
            '<td class="num">' + ghs(b.paidAmount) + (b.penaltyPaid ? '<div class="muted">incl. late ' + ghs(b.penaltyPaid) + '</div>' : '') + '</td><td>' + esc(b.paidDate) + '</td>' +
            '<td class="mono">' + esc(b.momoReference) + '</td><td class="mono"><b>' + esc(b.receiptNo) + '</b></td><td>' + esc(b.enteredBy) + '</td>' +
            '<td style="white-space:nowrap"><button class="confirm" onclick="decide(' + c.id + ',' + b.id + ',\\'CONFIRM\\')">Confirm</button><button class="reject" onclick="decide(' + c.id + ',' + b.id + ',\\'REJECT\\')">Refuse</button></td></tr>').join('') +
          '</tbody></table>') + '</section>').join('');
}
async function decide(companyId, billId, action) {
  const c = data.find((x) => x.id === companyId);
  const b = c.bills.find((x) => x.id === billId);
  let body = { companyId, billId, action };
  if (action === 'CONFIRM') {
    if (!confirm('Confirm ' + c.name + ' paid ' + ghs(b.paidAmount) + ' for ' + b.invoiceNo + ' (MoMo ' + b.momoReference + '), receipt ' + b.receiptNo + '?\\n\\nOnly if the money reached you and the receipt number is yours.')) return;
    body.receiptNo = b.receiptNo;
  } else {
    const reason = prompt('Why is the payment for ' + b.invoiceNo + ' (' + c.name + ') refused? The company sees this, and the bill becomes due again.');
    if (!reason || reason.trim().length < 3) return;
    body.reason = reason.trim();
  }
  document.querySelectorAll('button').forEach((x) => { x.disabled = true; });
  const r = await fetch('/api/decide', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Console-Token': TOKEN }, body: JSON.stringify(body) });
  const out = await r.json();
  note(out.ok ? (action === 'CONFIRM' ? 'Confirmed: ' : 'Refused: ') + b.invoiceNo + ' (' + c.name + ')' : 'Not done: ' + out.error, out.ok);
  await load();
}
async function register(id) {
  const box = document.getElementById('reg-' + id);
  if (box.innerHTML) { box.innerHTML = ''; return; }
  box.innerHTML = '<p class="empty muted">Loading…</p>';
  const r = await (await fetch('/api/register?company=' + id, { headers: { 'X-Console-Token': TOKEN } })).json();
  box.innerHTML = !r.ok ? '<p class="error">' + esc(r.error) + '</p>' : !r.rows.length ? '<p class="empty muted">No receipt numbers issued yet.</p>'
    : '<table><thead><tr><th>Receipt no.</th><th>Month</th><th>Issued</th><th>Status</th><th>Bill</th><th class="num">Amount</th><th>MoMo ID</th><th>Paid on</th><th>Decided</th></tr></thead><tbody>' +
      r.rows.map((x) => '<tr><td class="mono"><b>' + esc(x.receiptNo) + '</b></td><td>' + month(x.period) + '</td><td>' + esc(String(x.issuedAt).slice(0, 10)) + '</td><td>' + esc(x.status) + (x.refusedReason ? '<div class="muted">' + esc(x.refusedReason) + '</div>' : '') + '</td><td class="mono">' + esc(x.invoiceNo) + '</td><td class="num">' + (x.amount != null ? ghs(x.amount) : '') + '</td><td class="mono">' + esc(x.momoReference) + '</td><td>' + esc(x.paidDate) + '</td><td>' + (x.decidedAt ? esc(String(x.decidedAt).slice(0, 10)) + ' <span class="muted">' + esc(x.decidedVia) + '</span>' : '') + '</td></tr>').join('') + '</tbody></table>';
}
async function lookup(e) {
  e.preventDefault();
  const no = document.getElementById('rno').value.trim();
  if (!no) return;
  const r = await (await fetch('/api/lookup?no=' + encodeURIComponent(no), { headers: { 'X-Console-Token': TOKEN } })).json();
  if (!r.ok) return note('Not checked: ' + r.error, false);
  if (!r.found.length) return note(no + ' was NOT issued by the system of any of your companies.', false);
  const x = r.found[0];
  note(x.receiptNo + ' was issued by ' + x.company + ' for ' + month(x.period) + ': ' + x.status + (x.invoiceNo ? ', bill ' + x.invoiceNo + ', ' + ghs(x.amount) + ', MoMo ' + x.momoReference + ', paid ' + x.paidDate : ', not used yet') + '.', true);
}
load();
setInterval(load, 120000);
</script></body></html>`;

function serve(companies) {
  const token = crypto.randomBytes(24).toString('hex');
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const send = (res, status, body, type = 'application/json') => {
    res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' });
    res.end(type === 'application/json' ? JSON.stringify(body) : body);
  };
  const readBody = (req) => new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (d) => { raw += d; if (raw.length > 10_000) reject(new Error('too large')); });
    req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch (e) { reject(e); } });
  });
  http.createServer(async (req, res) => {
    // Only requests addressed to this console by name (no other site, no DNS tricks), and actions only with the page's token.
    if (!hosts.has(req.headers.host)) return send(res, 403, { ok: false, error: 'Wrong host' });
    if (req.method === 'GET' && req.url === '/') return send(res, 200, page(token), 'text/html');
    const tokenOk = req.headers['x-console-token'] && crypto.timingSafeEqual(Buffer.from(String(req.headers['x-console-token']).padEnd(48).slice(0, 48)), Buffer.from(token));
    if (!tokenOk) return send(res, 403, { ok: false, error: 'Reload the page' });
    try {
      if (req.method === 'GET' && req.url === '/api/waiting') return send(res, 200, await waiting(companies));
      const reg = /^\/api\/register\?company=(\d+)$/.exec(req.url);
      if (req.method === 'GET' && reg) {
        const company = companies.find((c) => c.id === Number(reg[1]));
        if (!company) return send(res, 404, { ok: false, error: 'No such company' });
        const r = await call(company, 'GET', '/receipts');
        return send(res, 200, r.status === 200 ? { ok: true, rows: r.body.data } : { ok: false, error: explain(r) });
      }
      const look = /^\/api\/lookup\?no=([A-Za-z0-9-]{4,30})$/.exec(req.url);
      if (req.method === 'GET' && look) {
        const found = [];
        for (const c of companies) {
          const r = await call(c, 'GET', `/receipts/${encodeURIComponent(look[1].toUpperCase())}`);
          if (r.status === 200) found.push({ company: c.name, ...r.body.data });
        }
        return send(res, 200, { ok: true, found });
      }
      if (req.method === 'POST' && req.url === '/api/decide') {
        const b = await readBody(req);
        const company = companies.find((c) => c.id === b.companyId);
        if (!company || !Number.isInteger(b.billId) || !['CONFIRM', 'REJECT'].includes(b.action)) return send(res, 400, { ok: false, error: 'Bad request' });
        const r = await call(company, 'POST', `/${b.billId}`, b.action === 'CONFIRM' ? { action: 'CONFIRM', receiptNo: String(b.receiptNo ?? '') } : { action: 'REJECT', reason: String(b.reason ?? '') });
        console.log(`${new Date().toISOString()} ${b.action} bill ${b.billId} at ${company.name}: ${r.status === 200 ? 'done' : explain(r)}`);
        return send(res, 200, r.status === 200 ? { ok: true } : { ok: false, error: explain(r) });
      }
      return send(res, 404, { ok: false, error: 'Not found' });
    } catch (err) {
      return send(res, 500, { ok: false, error: err.message });
    }
  }).listen(port, '127.0.0.1', () => {
    console.log(`SikaDesk vendor console: http://127.0.0.1:${port}  (${companies.length} compan${companies.length === 1 ? 'y' : 'ies'} from ${configPath})`);
  });
}

const companies = loadConfig();
if (args.includes('--check')) await check(companies);
else serve(companies);
