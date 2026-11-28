import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import env from '../../config/env.js';
import { getSettings } from '../calendar/calendar.service.js';

export const BRANDING_DIR = path.resolve(env.UPLOAD_DIR, 'branding');
fs.mkdirSync(BRANDING_DIR, { recursive: true });

const ASSETS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../assets');
export const DEFAULT_LOGO = { file: path.join(ASSETS, 'ftg-logo.jpg'), mime: 'image/jpeg' };
export const DEFAULT_EMBLEM = { file: path.join(ASSETS, 'ftg-emblem.png'), mime: 'image/png' };

/** The uploaded logo if there is one (and it still exists on disk), otherwise null. */
export async function customLogo(settings) {
  const s = settings ?? (await getSettings());
  if (!s.logoFile) return null;
  const file = path.join(BRANDING_DIR, path.basename(s.logoFile));
  return fs.existsSync(file) ? { file, mime: s.logoMime, updatedAt: s.logoUpdatedAt } : null;
}

/** Logo bytes for PDFs: { buffer, custom } — custom=false means the built-in FTG artwork. */
export async function pdfLogo(variant = 'full') {
  const custom = await customLogo();
  if (custom) return { buffer: fs.readFileSync(custom.file), custom: true };
  return { buffer: fs.readFileSync((variant === 'full' ? DEFAULT_LOGO : DEFAULT_EMBLEM).file), custom: false };
}
