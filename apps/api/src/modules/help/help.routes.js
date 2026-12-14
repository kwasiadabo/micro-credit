/** The manual to download, for everyone signed in: all of it, or one chapter (?chapter=loans). */
import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../lib/response.js';
import { notFound } from '../../lib/errors.js';
import { getSettings } from '../calendar/calendar.service.js';
import { sendPdf } from '../reports/export.js';
import { chapters } from '../sikaba/manual.js';
import { drawManual } from './manual-pdf.js';

const router = Router();

router.get('/manual.pdf', validate({ query: z.object({ chapter: z.string().max(80).optional() }) }), asyncHandler(async (req, res) => {
  const { chapter } = req.validatedQuery;
  const list = chapter ? chapters().filter((c) => c.slug === chapter) : chapters();
  if (!list.length) throw notFound('Chapter');
  const { companyName } = await getSettings();
  sendPdf(res, chapter ? `sikadesk-manual-${chapter}.pdf` : 'sikadesk-manual.pdf', (doc) => drawManual(doc, list, { companyName, whole: !chapter }));
}));

export default router;
