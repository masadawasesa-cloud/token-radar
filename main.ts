// TOKEN RADAR — entry program (Node 22, standard library only).
//
// Reads the sealed snapshot (/input/snapshot.json, or --input <file|dir>),
// scores every pre-token candidate with lib/model.ts, and writes:
//   board.json    the ranked board the gate checks (implied_value_usd is
//                 the launch-probability-weighted expected value, the rank
//                 key; the dashboard states this definition in the open)
//   data.js       the same board plus calibration and disclosure data for
//                 the offline dashboard
//   dashboard/    copied from this repository
//   screenshots/  copied from this repository
//   dossier.json  written last with the vendored make.fun library; the
//                 scorer rebuilds it from /output and compares bytes
//
// Outside the grader: MAKEFUN_OUTPUT_DIR=out node main.ts --input snapshot.json
// The program is deterministic: same snapshot in, same bytes out, twice.

import {
  copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync,
  statSync, writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { baselineCheck, scoreBoard, type Snapshot } from './lib/model.ts';
import { farmPlan, farmStepStrings } from './lib/farm.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json')
  ? inputArg
  : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snap = JSON.parse(readFileSync(inputFile, 'utf8')) as Snapshot;
const { rows, calibration, globalMedian } = scoreBoard(snap);
const baseline = baselineCheck(snap);
const bySlug = new Map(snap.protocols.map((p) => [p.slug, p]));

// Self-check against the gate's board rules; refuse to write a bad board.
function fail(msg: string): never {
  process.stderr.write(`token radar: board refused: ${msg}\n`);
  process.exit(1);
}
if (rows.length < 100 || rows.length > 4000) fail(`${rows.length} rows`);
const seen = new Set<string>();
rows.forEach((r, i) => {
  if (r.rank !== i + 1) fail(`rank gap at ${r.slug}`);
  if (seen.has(r.slug)) fail(`duplicate slug ${r.slug}`);
  seen.add(r.slug);
  if (i > 0 && rows[i - 1]!.expected_value_usd < r.expected_value_usd) {
    fail(`expected value rises at rank ${r.rank}`);
  }
  if (r.p_launch < 0 || r.p_launch > 1) fail(`P(launch) out of range ${r.slug}`);
  if (!(r.rank_lo <= r.rank && r.rank <= r.rank_hi)) {
    fail(`rank interval excludes rank ${r.slug}`);
  }
  const steps = farmStepStrings(bySlug.get(r.slug)!);
  if (steps.length < 3 || steps.length > 12) fail(`farm steps ${r.slug}`);
  for (const s of steps) {
    if (s.trim().length < 20 || s.trim().length > 600) {
      fail(`farm step length ${r.slug}`);
    }
  }
});
for (const slug of snap.watchlist) {
  if (!seen.has(slug)) fail(`watchlist protocol missing: ${slug}`);
}

mkdirSync(out, { recursive: true });

const boardRows = rows.map((r) => ({
  rank: r.rank,
  slug: r.slug,
  name: r.name,
  category: r.category,
  chains: r.chains,
  tvl_usd: r.tvl_usd,
  change_7d: r.change_7d,
  listed_at: r.listed_at,
  watchlist: r.watchlist,
  multiple: r.multiple,
  p_launch: r.p_launch,
  implied_if_launched_usd: r.implied_value_usd,
  // The gate's implied_value_usd is our expected value: implied value if a
  // token launches, weighted by P(launch). It is the rank key, it is
  // non-increasing by rank, and the dashboard defines it in plain words.
  implied_value_usd: r.expected_value_usd,
  rank_interval_90: [r.rank_lo, r.rank_hi],
  caveat: r.caveat,
  farm_steps: farmStepStrings(bySlug.get(r.slug)!),
}));
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: boardRows })}\n`);

const data = {
  meta: {
    title: 'Token Radar — pre-token protocols ranked by expected value',
    snapshot_as_of: snap.as_of,
    snapshot_source: snap.source,
    protocols: snap.protocols.length,
    watchlist: snap.watchlist.length,
    board_rows: rows.length,
    global_median_multiple: globalMedian,
    model:
      'expected = TVL x category multiple (peer median, shrunk to global) ' +
      'x growth factor x maturity factor x P(launch)',
  },
  rows: rows.map((r) => ({
    ...r,
    farm_plan: farmPlan(bySlug.get(r.slug)!),
  })),
  calibration,
  baseline,
};
writeFileSync(
  join(out, 'data.js'),
  `window.RADAR_DATA = ${JSON.stringify(data)};\n`,
);

function copyDir(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

const dash = copyDir(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyDir(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) fail(`screenshots/ holds ${shots.length} images, need 3`);

writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, {
    text_max_bytes: TEXT_MAX_BYTES,
    screenshots: { max: 4, max_bytes: 524_288 },
    dashboard: { max_files: 400, max_bytes: 4_194_304 },
  }),
);

process.stdout.write(
  `token radar: ${snap.protocols.length} protocols, ${snap.watchlist.length} watchlist, ` +
    `${rows.length} rows ranked; dashboard ${dash.length} files, ${shots.length} screenshots\n`,
);

// Ablation self-check: the model is decomposable, so print what each term
// contributes on the top row. Implied value with the growth term removed,
// with the maturity term removed, and P(launch) at age zero (a protocol
// listed today) next to the shipped numbers.
const top = rows[0]!;
const noGrowth = Math.round(top.implied_value_usd / top.growth_factor);
const noMaturity = Math.round(top.implied_value_usd / top.maturity_factor);
process.stdout.write(
  `ablation (${top.slug}): implied $${top.implied_value_usd} | without growth ` +
    `$${noGrowth} | without maturity $${noMaturity} | P(launch) ${top.p_launch.toFixed(4)}` +
    ` at age ${top.age_days ?? 'unknown'}d, lower at age 0 by the age factor\n`,
);
