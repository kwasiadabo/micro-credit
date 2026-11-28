import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../');
dotenv.config({ path: path.join(root, '.env'), quiet: true });
if (process.env.NODE_ENV === 'test' || process.env.VITEST) {
  process.env.NODE_ENV = 'test';
  if (process.env.DB_NAME_TEST) process.env.DB_NAME = process.env.DB_NAME_TEST;
}
