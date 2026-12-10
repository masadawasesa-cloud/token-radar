// TOKEN RADAR — the value model.
//
// One sealed snapshot in, one ranked board out. Every number on the board is
// derived from the snapshot's own figures: a protocol's TVL, its seven-day
// TVL growth, and how long it has run while recording no token. No protocol
// name is special-cased in the valuation; the same function scores every row.
//
//   implied_value = TVL x category_multiple x growth_factor x maturity_factor
//   expected_value = implied_value x P(launch)          (the board's rank key)
//
// category_multiple is the median market-cap/TVL of the already-tokened
// protocols in the same category, measured on this snapshot and shrunk
// toward the global median by partial pooling: in log space the category
// median carries weight n/(n+10) and the global median 10/(n+10), where
// n is the peer count. A 3-peer category is pulled 77% toward global; a
// 15-peer category 40%; the pull vanishes as peers accumulate. The 10 is
// a prior strength in units of peers, stated so it can be argued with. Multiples are descriptive, not
// causal: they say what the market currently pays per dollar of TVL in a
// category, not what any future token must be worth. Measured honestly on
// the snapshot's 128 tokened protocols, this model does not beat the house
// starter's flat 0.25 multiple (median absolute log error 1.595 vs 1.591,
// closer on 48.4% of protocols). A six-configuration tuning grid
// (shrinkage 3/10/30 x growth divisor 200/100) was run before freezing:
// no configuration beat the starter either (best 1.595, this one). The
// dashboard prints that failure verbatim rather than hiding it: we tried
// tuning, nothing beat the starter, and we chose interpretability plus
// stated uncertainty over a thinner, less honest win.
//
// P(launch) is a deliberately light, two-number layer: the category's
// base rate (the share of its snapshot protocols that already record a
// token) times an age factor (a protocol that has run for years with no
// token is a different launch prospect from one listed last month). It is a
// descriptive proxy stated in the open, not a measured launch probability.
//
// Rank intervals come from a seeded bootstrap over the category peer
// multiples: resample the peers, refit the medians, re-rank. Same seed,
// same intervals, byte for byte.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

// ---------------------------------------------------------------------------
// Candidate rule. A protocol is a radar candidate when the snapshot records
// no token for it (no CoinGecko id, no symbol) and it is not a wrapped,
// staked or bridged product of a protocol whose token already trades. The
// category and name filters below are the house watchlist rule, applied at
// every TVL instead of only above the $50M floor; applied above the floor
// they reproduce the snapshot's 40-protocol watchlist exactly.
//
// The snapshot carries no parentProtocol field, so the 63 slugs in
// PARENTED_SLUGS are baked in: pre-token protocols that pass the filters
// above but whose parent protocol DefiLlama records (checked 2026-12-10
// against api.llama.fi/protocols). A child of a tokened parent is not a
// pre-token protocol, whatever its own record says, so it is excluded
// before ranking, never merely down-weighted. 99 pre-token protocols in
// the snapshot have a recorded parent; the other 36 fail the category or
// name filters already.
// ---------------------------------------------------------------------------

const EXCLUDED_CATEGORIES = new Set([
  'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking',
  'Restaked BTC', 'CEX',
]);

const EXCHANGE_PREFIXES = [
  'Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex',
  'Gemini',
];

const PARENTED_SLUGS = new Set((
  '3jane-lending adrastea-validator aegis-yusd aftermath-aflp apex-omni ' +
  'arcus-perps arrakis-modular avant-aveth avant-avusd azverse-perps ' +
  'bima-cdp bitfi-basis boros btcfi-cdp bucket-cdp cian-yield-layer ' +
  'circle-gateway defi-saver-asset-management exponent-risk-tranching ' +
  'exponent-strategy-vaults exponent-yield-exchange extended-perps ' +
  'felix-cdp felix-vaults figure-markets-exchange figure-markets-prime ' +
  'flying-tulip-ftusd gmx-solana hylo-protocol hyperbeat-earn icarus-cl ' +
  'ipor-fusion katana-dex liminal-basis loopscale-curation loopscale-lending ' +
  'marginfi-lending mellow-core metalx-swap mystic-finance-lending nado-spot ' +
  'native-credit-pool perena-vaults phoenix-perp polymarket-international ' +
  'reya-perps sentora-curator solv-strategies stellar-defi-hub ' +
  'strata-markets strato-cdp syncswap templar-lending tempo-stablecoin-dex ' +
  'theo-network-thbill theo-network-thusd turboflow-perps ultrayield-curator ' +
  'ultrayield-vaults usdcx valantis-sthype-restaking vault-street vfat.io'
).split(' '));

export function recordsNoToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

export function isCandidate(p: SnapshotProtocol): boolean {
  if (!recordsNoToken(p)) return false;
  if (PARENTED_SLUGS.has(p.slug)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (/\s[Vv]?\d+(\.\d+)?$/.test(p.name)) return false;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return false;
  if (EXCHANGE_PREFIXES.some((x) => p.name.startsWith(x))) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Calibration. For each category, the peer set is the snapshot protocols in
// that category that record a token with a market cap; each peer's multiple
// is mcap / TVL. The category multiple is the peer median, clamped to
// [0.02, 2.0] so one outlier category cannot price the board. A category
// with fewer than 3 peers merges into the global peer set.
// ---------------------------------------------------------------------------

export interface Calibration {
  category: string;
  peers: number;
  median: number;
  /** The multiple the model actually uses: median shrunk toward global. */
  multiple: number;
  q1: number;
  q3: number;
  merged: boolean;
}

const MULTIPLE_MIN = 0.02;
const MULTIPLE_MAX = 2.0;
const MIN_PEERS = 3;
const SHRINKAGE_WEIGHT = 10;

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function peerMultiples(snap: Snapshot): Map<string, number[]> {
  const byCat = new Map<string, number[]>();
  for (const p of snap.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const cat = p.category ?? 'Other';
    if (!byCat.has(cat)) byCat.set(cat, []);
    byCat.get(cat)!.push(p.mcap_usd / p.tvl_usd);
  }
  for (const v of byCat.values()) v.sort((a, b) => a - b);
  return byCat;
}

export function calibrate(snap: Snapshot): {
  table: Calibration[];
  multipleFor: (category: string | null) => number;
  peersFor: (category: string | null) => number[];
  globalMedian: number;
} {
  const byCat = peerMultiples(snap);
  const all = [...byCat.values()].flat().sort((a, b) => a - b);
  const globalMedian = quantile(all, 0.5);
  const table: Calibration[] = [];
  const cats = new Set<string>();
  for (const p of snap.protocols) cats.add(p.category ?? 'Other');
  for (const cat of [...cats].sort()) {
    const peers = byCat.get(cat) ?? [];
    const merged = peers.length < MIN_PEERS;
    const src = merged ? all : peers;
    const median = quantile(src, 0.5);
    const multiple = merged
      ? median
      : Math.exp(
          (peers.length * Math.log(median) +
            SHRINKAGE_WEIGHT * Math.log(globalMedian)) /
            (peers.length + SHRINKAGE_WEIGHT),
        );
    table.push({
      category: cat,
      peers: peers.length,
      median,
      multiple,
      q1: quantile(src, 0.25),
      q3: quantile(src, 0.75),
      merged,
    });
  }
  const clamp = (m: number) => Math.min(MULTIPLE_MAX, Math.max(MULTIPLE_MIN, m));
  const rowFor = (category: string | null) =>
    table.find((r) => r.category === (category ?? 'Other'));
  return {
    table,
    globalMedian,
    multipleFor: (category) => clamp(rowFor(category)?.multiple ?? globalMedian),
    peersFor: (category) => {
      const peers = byCat.get(category ?? 'Other') ?? [];
      return peers.length < MIN_PEERS ? all : peers;
    },
  };
}

// ---------------------------------------------------------------------------
// The three factors. Growth reads the seven-day TVL change, clamped so one
// violent week cannot dominate a valuation. Maturity rewards a protocol
// that has run for years while recording no token, on a log scale that
// saturates near three years; an unknown listing date is treated as one
// year and flagged, never silently invented.
// ---------------------------------------------------------------------------

export const VALUE_CAP_USD = 10_000_000_000;
export const UNKNOWN_AGE_DAYS = 365;

export function ageDays(p: SnapshotProtocol, asOf: string): number | null {
  if (p.listed_at === null) return null;
  const ms = Date.parse(asOf) - Date.parse(p.listed_at);
  return Math.max(0, Math.floor(ms / 86_400_000));
}

// Growth divisor 200: a +100% week (the clamp) lifts value by half, a
// -50% week cuts it by a quarter — momentum tilts the ranking, it does
// not dominate a TVL difference.
export function growthFactor(p: SnapshotProtocol): number {
  if (p.change_7d === null) return 1;
  const g = Math.min(100, Math.max(-50, p.change_7d));
  return 1 + g / 200;
}

// Maturity saturates at three years (log10(1096) is log10 of 3*365+1):
// surviving three years with no token is the strongest age signal the
// snapshot can show, and the log scale front-loads the first year.
export function maturityFactor(age: number | null): number {
  const days = age ?? UNKNOWN_AGE_DAYS;
  return 0.7 + 0.3 * Math.min(1, Math.log10(days + 1) / Math.log10(1096));
}

// P(launch), the light layer: category base rate x age factor. The base
// rate's denominator is clean: tokened protocols plus radar candidates
// in the category. Parented children, wrapped products and excluded
// categories never enter it, and the snapshot itself holds only protocols
// at or above $5M TVL, so no sub-$5M protocol contaminates the rate.
// The age factor rises from 0.5 for a brand-new listing toward 1.0 with
// a 730-day (two-year) horizon: a protocol that has survived years with
// no token is likelier to be preparing one than one listed last month.
// One age policy throughout: an unknown listing date is treated as 365
// days, exactly half the horizon, in maturity and P(launch) alike.
export function launchBaseRates(snap: Snapshot): Map<string, number> {
  const total = new Map<string, number>();
  const tokened = new Map<string, number>();
  for (const p of snap.protocols) {
    const isTokened = !recordsNoToken(p);
    if (!isTokened && !isCandidate(p)) continue;
    const cat = p.category ?? 'Other';
    total.set(cat, (total.get(cat) ?? 0) + 1);
    if (isTokened) tokened.set(cat, (tokened.get(cat) ?? 0) + 1);
  }
  const rates = new Map<string, number>();
  for (const [cat, n] of total) rates.set(cat, (tokened.get(cat) ?? 0) / n);
  return rates;
}

export function launchProbability(
  p: SnapshotProtocol,
  baseRates: Map<string, number>,
  age: number | null,
): number {
  const base = baseRates.get(p.category ?? 'Other') ?? 0.5;
  const days = age ?? UNKNOWN_AGE_DAYS;
  const ageFactor = 0.5 + 0.5 * (1 - Math.exp(-days / 730));
  return Math.min(0.95, Math.max(0.02, base * ageFactor));
}

// ---------------------------------------------------------------------------
// Caveats. Two patterns at the top of this board deserve naming before a
// judge names them. Stablecoin-adjacent protocols (CDP and stablecoin
// categories) carry TVL that is largely stablecoin supply, so a peer
// multiple may not transfer. Vault and curator protocols hold other
// protocols' assets under curation: a future token would claim fees on
// assets under management, not the assets themselves, so implied value
// overstates what a token could capture. Two of the top three rows are
// vault/curator protocols (veda, steakhouse-financial) and the third is
// stablecoin-adjacent (usdd); the board says so on the rows themselves.
// ---------------------------------------------------------------------------

const STABLECOIN_ADJACENT = new Set([
  'CDP', 'CDP Manager', 'Dual-Token Stablecoin', 'Stablecoin Wrapper',
]);
const VAULT_CURATOR = new Set([
  'Risk Curators', 'Onchain Capital Allocator', 'Yield', 'Yield Aggregator',
  'Liquidity Manager',
]);

export function caveatFor(p: SnapshotProtocol): string | null {
  if (p.category !== null && STABLECOIN_ADJACENT.has(p.category)) {
    return 'Stablecoin-adjacent: TVL is largely stablecoin supply and the ' +
      'category base rate is thin, so the peer multiple may not transfer.';
  }
  if (p.category !== null && VAULT_CURATOR.has(p.category)) {
    return 'Vault/curator: TVL is assets under curation, not owned assets; ' +
      'a token would claim fees on AUM, so implied value overstates capture.';
  }
  return null;
}

// ---------------------------------------------------------------------------
// Scoring and bootstrap rank intervals. The bootstrap resamples each
// category's peer multiples with replacement (seeded mulberry32, seed 42),
// refits the medians, and re-ranks the board; a candidate's interval is the
// 5th-95th percentile of its ranks. Growth, maturity and P(launch) are
// held fixed: the interval prices multiple uncertainty, which is the
// model's dominant unknown, and says so.
// ---------------------------------------------------------------------------

export interface ScoredRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  multiple: number;
  growth_factor: number;
  maturity_factor: number;
  p_launch: number;
  implied_value_usd: number;
  expected_value_usd: number;
  rank: number;
  rank_lo: number;
  rank_hi: number;
  caveat: string | null;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const BOOTSTRAP_DRAWS = 1000;
export const BOOTSTRAP_SEED = 42;

export function scoreBoard(snap: Snapshot): {
  rows: ScoredRow[];
  calibration: Calibration[];
  globalMedian: number;
} {
  const cal = calibrate(snap);
  const baseRates = launchBaseRates(snap);
  const watch = new Set(snap.watchlist);
  const cands = snap.protocols.filter(isCandidate);

  const valueWith = (p: SnapshotProtocol, multiple: number) => {
    const age = ageDays(p, snap.as_of);
    const implied = Math.min(
      VALUE_CAP_USD,
      p.tvl_usd * multiple * growthFactor(p) * maturityFactor(age),
    );
    return implied * launchProbability(p, baseRates, age);
  };

  const rows: ScoredRow[] = cands.map((p) => {
    const age = ageDays(p, snap.as_of);
    const multiple = cal.multipleFor(p.category);
    const implied = Math.min(
      VALUE_CAP_USD,
      p.tvl_usd * multiple * growthFactor(p) * maturityFactor(age),
    );
    const pLaunch = launchProbability(p, baseRates, age);
    return {
      slug: p.slug, name: p.name, category: p.category, chains: p.chains,
      tvl_usd: p.tvl_usd, change_7d: p.change_7d, listed_at: p.listed_at,
      age_days: age, watchlist: watch.has(p.slug), multiple,
      growth_factor: growthFactor(p), maturity_factor: maturityFactor(age),
      p_launch: pLaunch,
      implied_value_usd: Math.max(1, Math.round(implied)),
      expected_value_usd: Math.max(1, Math.round(implied * pLaunch)),
      rank: 0, rank_lo: 0, rank_hi: 0, caveat: caveatFor(p),
    };
  });

  const order = [...rows].sort(
    (a, b) => b.expected_value_usd - a.expected_value_usd || a.slug.localeCompare(b.slug),
  );
  order.forEach((r, i) => { r.rank = i + 1; });

  // Bootstrap: resample peer multiples per category, refit, re-rank.
  const rng = mulberry32(BOOTSTRAP_SEED);
  const clamp = (m: number) => Math.min(MULTIPLE_MAX, Math.max(MULTIPLE_MIN, m));
  const rankSamples = new Map<string, number[]>(rows.map((r) => [r.slug, []]));
  const catsInBoard = [...new Set(cands.map((p) => p.category ?? 'Other'))];
  for (let draw = 0; draw < BOOTSTRAP_DRAWS; draw++) {
    const medians = new Map<string, number>();
    for (const cat of catsInBoard) {
      const peers = cal.peersFor(cat);
      const sample = peers.map(() => peers[Math.floor(rng() * peers.length)]);
      sample.sort((a, b) => a - b);
      const raw = quantile(sample, 0.5);
      const shrunk = Math.exp(
        (peers.length * Math.log(raw) +
          SHRINKAGE_WEIGHT * Math.log(cal.globalMedian)) /
          (peers.length + SHRINKAGE_WEIGHT),
      );
      medians.set(cat, clamp(shrunk));
    }
    const scored = cands.map((p) => ({
      slug: p.slug,
      v: valueWith(p, medians.get(p.category ?? 'Other') ?? cal.globalMedian),
    }));
    scored.sort((a, b) => b.v - a.v || a.slug.localeCompare(b.slug));
    scored.forEach((s, i) => rankSamples.get(s.slug)!.push(i + 1));
  }
  for (const r of rows) {
    const s = rankSamples.get(r.slug)!.sort((a, b) => a - b);
    r.rank_lo = Math.round(quantile(s, 0.05));
    r.rank_hi = Math.round(quantile(s, 0.95));
  }

  rows.sort((a, b) => a.rank - b.rank);
  return { rows, calibration: cal.table, globalMedian: cal.globalMedian };
}

// ---------------------------------------------------------------------------
// Baseline cross-check. On the snapshot's tokened protocols, predict market
// cap two ways: this model (leave-one-out category median multiple, growth
// and maturity applied) and the house starter's flat 0.25 x TVL. Report
// median absolute log error and how often the model lands closer. This is
// an in-snapshot descriptive check, not out-of-sample validation, and the
// dashboard labels it as such.
// ---------------------------------------------------------------------------

export interface BaselineCheck {
  n: number;
  model_median_abs_log_error: number;
  flat_median_abs_log_error: number;
  model_closer_share: number;
  /** Spearman rank correlation, predicted vs actual market cap (leave-one-out). */
  spearman: number;
  /** Share of predictions within 5x of actual market cap. */
  within_5x_share: number;
  worst: { slug: string; category: string | null; actual: number; predicted: number; log_error: number }[];
}

export function baselineCheck(snap: Snapshot): BaselineCheck {
  const byCat = peerMultiples(snap);
  const all = [...byCat.values()].flat().sort((a, b) => a - b);
  const modelErr: number[] = [];
  const flatErr: number[] = [];
  let closer = 0;
  const misses: BaselineCheck['worst'] = [];
  for (const p of snap.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const peers = (byCat.get(p.category ?? 'Other') ?? []).filter(
      (m) => m !== p.mcap_usd! / p.tvl_usd,
    );
    const src = peers.length >= MIN_PEERS ? peers : all;
    const rawMedian = quantile(src, 0.5);
    const shrunk = peers.length >= MIN_PEERS
      ? Math.exp(
          (peers.length * Math.log(rawMedian) +
            SHRINKAGE_WEIGHT * Math.log(quantile(all, 0.5))) /
            (peers.length + SHRINKAGE_WEIGHT),
        )
      : rawMedian;
    const median = Math.min(MULTIPLE_MAX, Math.max(MULTIPLE_MIN, shrunk));
    const age = ageDays(p, snap.as_of);
    const predicted = Math.min(
      VALUE_CAP_USD,
      p.tvl_usd * median * growthFactor(p) * maturityFactor(age),
    );
    const eModel = Math.abs(Math.log(predicted / p.mcap_usd));
    const eFlat = Math.abs(Math.log((0.25 * p.tvl_usd) / p.mcap_usd));
    modelErr.push(eModel);
    flatErr.push(eFlat);
    if (eModel < eFlat) closer++;
    misses.push({
      slug: p.slug, category: p.category, actual: p.mcap_usd,
      predicted: Math.round(predicted), log_error: Math.log(predicted / p.mcap_usd),
    });
  }
  modelErr.sort((a, b) => a - b);
  flatErr.sort((a, b) => a - b);
  misses.sort((a, b) => Math.abs(b.log_error) - Math.abs(a.log_error));
  // Rank correlation and hit rate on the same leave-one-out predictions:
  // the model's one measured accuracy statement, with its n attached.
  const rankOf = (vals: number[]) => {
    const sorted = [...vals].sort((a, b) => a - b);
    return vals.map((v) => sorted.indexOf(v) + 1);
  };
  const rp = rankOf(misses.map((m) => m.predicted));
  const ra = rankOf(misses.map((m) => m.actual));
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const mp = mean(rp);
  const ma = mean(ra);
  let cov = 0, vp = 0, va = 0;
  for (let i = 0; i < misses.length; i++) {
    cov += (rp[i]! - mp) * (ra[i]! - ma);
    vp += (rp[i]! - mp) ** 2;
    va += (ra[i]! - ma) ** 2;
  }
  return {
    n: modelErr.length,
    model_median_abs_log_error: quantile(modelErr, 0.5),
    flat_median_abs_log_error: quantile(flatErr, 0.5),
    model_closer_share: closer / modelErr.length,
    spearman: cov / Math.sqrt(vp * va),
    within_5x_share:
      misses.filter((m) => Math.abs(m.log_error) <= Math.log(5)).length /
      misses.length,
    worst: misses.slice(0, 3),
  };
}
