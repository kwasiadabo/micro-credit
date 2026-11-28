import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { BRAND } from '@mc/shared';
import { authenticate, requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, ok } from '../../lib/response.js';
import { badRequest } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { sniffType } from '../../lib/files.js';
import { optionalString } from '../../lib/schemas.js';
import { getSettings } from '../calendar/calendar.service.js';
import { BRANDING_DIR, DEFAULT_EMBLEM, customLogo } from './branding.service.js';

const router = Router();
const upload = multer({
  storage: multer.diskStorage({ destination: BRANDING_DIR, filename: (_req, _file, cb) => cb(null, `logo-${crypto.randomUUID()}`) }),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
});

const publicView = (s) => ({
  companyName: s.companyName,
  tagline: BRAND.tagline,
  hasCustomLogo: !!s.logoFile,
  logoVersion: s.logoUpdatedAt ? new Date(s.logoUpdatedAt).getTime() : 0,
});

/** Public: what the sign-in page needs before anyone is signed in — name and logo only. */
router.get('/', asyncHandler(async (_req, res) => ok(res, publicView(await getSettings()))));

router.get(
  '/logo',
  asyncHandler(async (_req, res) => {
    const logo = (await customLogo()) ?? DEFAULT_EMBLEM;
    // Versioned URL (?v=) so it can be cached; overrides the API-wide no-store.
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.type(logo.mime);
    res.sendFile(logo.file);
  }),
);

/** Admin: company details. */
router.put(
  '/',
  authenticate,
  requirePermission('company.manage'),
  validate({
    body: z.object({
      companyName: z.string().trim().min(2).max(150).optional(),
      address: optionalString(255),
      phone: optionalString(40),
      email: z.string().trim().email().max(150).optional().nullable().or(z.literal('').transform(() => null)),
    }),
  }),
  asyncHandler(async (req, res) => {
    const s = await getSettings();
    await s.update(req.body);
    await audit(req, 'company.update', 'Setting', 1, req.body);
    ok(res, s);
  }),
);

/** Admin: upload a new logo (PNG or JPEG — the formats PDFs can embed). */
router.post(
  '/logo',
  authenticate,
  requirePermission('company.manage'),
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw badRequest('Choose a PNG or JPEG image (max 2 MB)');
    const type = sniffType(req.file.path);
    if (type !== 'image/png' && type !== 'image/jpeg') {
      fs.rmSync(req.file.path, { force: true });
      throw badRequest('The logo must be a PNG or JPEG image');
    }
    const s = await getSettings();
    const old = s.logoFile;
    await s.update({ logoFile: req.file.filename, logoMime: type, logoUpdatedAt: new Date() });
    if (old) fs.rmSync(path.join(BRANDING_DIR, path.basename(old)), { force: true });
    await audit(req, 'company.logo_upload', 'Setting', 1, { size: req.file.size, type });
    ok(res, publicView(s));
  }),
);

/** Admin: remove the uploaded logo and go back to the built-in one. */
router.delete(
  '/logo',
  authenticate,
  requirePermission('company.manage'),
  asyncHandler(async (req, res) => {
    const s = await getSettings();
    if (s.logoFile) fs.rmSync(path.join(BRANDING_DIR, path.basename(s.logoFile)), { force: true });
    await s.update({ logoFile: null, logoMime: null, logoUpdatedAt: new Date() });
    await audit(req, 'company.logo_remove', 'Setting', 1);
    ok(res, publicView(s));
  }),
);

export default router;
