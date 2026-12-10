import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** brand/ */
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** the website repository (repo root: holds the bridge·work canon in src/ and the licensed public/fonts/) */
export const WEBSITE = resolve(ROOT, '..');
/** bundled kits */
export const KITS_DIR = join(ROOT, 'kits');
/** additional user kits (colon-separated, read lazily so tests can redirect registration); init writes to the first one */
export const extraKitsDirs = () => (process.env.BW_KITS_DIR || '').split(':').map((s) => s.trim()).filter(Boolean).map((p) => resolve(p));
/** committed default kit pointer (kits/default) and the local override written by `kit select` */
export const DEFAULT_KIT_FILE = join(KITS_DIR, 'default');
export const ACTIVE_KIT_FILE = join(ROOT, '.active-kit');

export const kitDirs = () => [KITS_DIR, ...extraKitsDirs()];
export const userKitsDir = () => extraKitsDirs()[0] ?? KITS_DIR;
