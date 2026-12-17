/**
 * Report access log (BoG framework 4.12; Data Protection Act): every report viewed in the app and every export
 * (PDF, Excel, CSV: reports, statements, documents) goes to the audit log as `report.view` / `report.export`,
 * with the report, the filters, the format and who. Audit log → type Report.
 */
import { audit } from '../lib/audit.js';
import logger from '../lib/logger.js';

// Reports viewed on screen (JSON). Exports are logged whatever the path.
const VIEWS = [/^\/reports\/[^/]+$/, /^\/accounting\/reports\//, /^\/compliance\/(cash-transactions|bureau-file|related-parties)$/, /^\/cases\/report$/, /^\/performance(\/|$)/];
const FORMAT = [[/pdf/, 'PDF'], [/spreadsheetml|excel/, 'EXCEL'], [/csv/, 'CSV']];

export function reportLog(req, res, next) {
  if (req.method !== 'GET') return next();
  const path = req.originalUrl.split('?')[0].replace(/^\/api\/v1/, ''); // before routers trim it
  res.on('finish', () => {
    if (res.statusCode !== 200 || !req.user) return;
    const type = String(res.getHeader('Content-Type') ?? '');
    const format = FORMAT.find(([re]) => re.test(type))?.[1];
    if (!format && !VIEWS.some((re) => re.test(path))) return;
    const { format: _f, ...query } = req.query ?? {};
    let title = res.getHeader('X-Document-Title');
    try { title = title ? decodeURIComponent(String(title)) : undefined; } catch { title = undefined; }
    audit(req, format ? 'report.export' : 'report.view', 'Report', path.replace(/^\//, '').slice(0, 40), { path, query, format: format ?? 'SCREEN', title })
      .catch((err) => logger.warn({ err, path }, 'report access not logged'));
  });
  next();
}
