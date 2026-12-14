/** The manual to download, for everyone signed in: all of it, or one chapter (?chapter=loans). */
import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../lib/response.js';
import { notFound } from '../../lib/errors.js';
import { sendPdf } from '../reports/export.js';
import { chapters } from '../sikaba/manual.js';
import { drawManual } from './manual-pdf.js';

const router = Router();

router.get('/manual.pdf', validate({ query: z.object({ chapter: z.string().max(80).optional() }) }), asyncHandler((req, res) => {
  const { chapter } = req.validatedQuery;
  const list = chapter ? chapters().filter((c) => c.slug === chapter) : chapters();
  if (!list.length) throw notFound('Chapter');
  sendPdf(res, chapter ? `sikadesk-manual-${chapter}.pdf` : 'sikadesk-manual.pdf', (doc) => drawManual(doc, list, { whole: !chapter }));
}));

export default router;
