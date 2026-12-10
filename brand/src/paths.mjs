import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** brand/ */
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** the website repository */
export const WEBSITE = resolve(ROOT, '..');
