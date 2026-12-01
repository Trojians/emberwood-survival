// Emberwood — Survive the Night. Entry program (Node 22, standard library only).
//
// It hands the game in: copies this repository's game/ and screenshots/ to /output and writes
// /output/dossier.json with buildDossier from the vendored make.fun library, exactly as the
// kit's starter does. Outside the grader, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// The scorer's caps for this game bounty: the dossier text is capped at 160 KiB, at most
// 4 screenshots of at most 256 KiB each, game/ at most 993 files and 48 MiB, paths at most
// 1000 bytes. buildDossier refuses anything over them; the grader keeps a run's output, so
// a local run (above) is where the refusal is read before submitting.
const caps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`main.ts: no dossier.json written: ${err.message}`);
    process.exitCode = 1;
  } else {
    throw err;
  }
}

// The grader collects the outputs as another user than the one this program runs as, so
// every file and folder under /output must be readable by every user.
// NOTE: only chmod the contents this program created (subdirs/files), never /output
// itself: the grader mounts /output root-owned and runs this as user 65534, so a
// chmod on /output throws EPERM and fails the run (exit 1).
function makeReadable(path: string): void {
  const st = statSync(path);
  if (st.isDirectory()) {
    chmodSync(path, 0o755);
    for (const entry of readdirSync(path)) makeReadable(join(path, entry));
  } else if (st.isFile()) {
    chmodSync(path, 0o644);
  }
}
for (const entry of readdirSync(out)) makeReadable(join(out, entry));
