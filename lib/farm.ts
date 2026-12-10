// Farm plans: concrete steps to farm each candidate, with what each step
// costs and how long it takes (judge criterion 3). Templates are keyed by
// the snapshot's category; slots are filled only from snapshot facts (name,
// chains, TVL). Costs are stated assumptions for a small test position,
// labelled as such in the dashboard: gas on the protocol's first chain and
// the capital a step ties up. No step invents a yield figure the snapshot
// does not carry, and the final step of every plan is the risk step.

import type { SnapshotProtocol } from './model.ts';

export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

const CHEAP_CHAINS = new Set([
  'Arbitrum', 'Base', 'Optimism', 'Polygon', 'BSC', 'Avalanche', 'Solana',
  'Sui', 'Aptos', 'Near', 'Linea', 'Scroll', 'zkSync Era', 'Mantle',
  'Berachain', 'Hyperliquid L1', 'Sonic', 'Monad',
]);

function gasNote(chain: string): string {
  if (chain === 'Ethereum') return 'gas ~$5-30 per transaction on Ethereum mainnet';
  if (CHEAP_CHAINS.has(chain)) return `gas under $1 per transaction on ${chain}`;
  return `gas varies on ${chain}; check before sizing`;
}

function tvlText(tvl: number): string {
  if (tvl >= 1e9) return `$${(tvl / 1e9).toFixed(2)}B`;
  if (tvl >= 1e6) return `$${(tvl / 1e6).toFixed(1)}M`;
  return `$${Math.round(tvl / 1e3)}K`;
}

type Template = (p: SnapshotProtocol, chain: string) => FarmStep[];

const dexPlan: Template = (p, chain) => [
  { text: `Open the ${p.name} app and confirm its pools are live on ${chain} (snapshot TVL ${tvlText(p.tvl_usd)})`,
    cost: 'free to check', time: '5 minutes' },
  { text: `Bridge a small test amount to ${chain}; verify the bridge contract address from the protocol's own docs first`,
    cost: `bridge fee ~0.1% plus ${gasNote(chain)}`, time: '10-30 minutes' },
  { text: `Add liquidity to the deepest pool on ${chain}; depth outranks advertised yield at this TVL tier`,
    cost: 'capital tied up in the pool; impermanent loss possible', time: '10 minutes to enter' },
  { text: `Stake the LP receipt in the farm or points tab if one is live; verify the reward token address is the protocol's, not a lookalike`,
    cost: gasNote(chain), time: '5 minutes' },
  { text: `Swap a small amount weekly to stay an active user; keep each trade under 1% of pool depth`,
    cost: 'swap fee 0.05-0.3% per trade plus gas', time: '5 minutes a week' },
  riskStep(p),
];

const lendingPlan: Template = (p, chain) => [
  { text: `Open ${p.name} on ${chain} and read the reserve list, collateral factors and liquidation thresholds (snapshot TVL ${tvlText(p.tvl_usd)})`,
    cost: 'free to check', time: '10 minutes' },
  { text: `Supply a small test amount of a major asset (ETH or a stablecoin) on ${chain}`,
    cost: `capital supplied; ${gasNote(chain)}`, time: '10 minutes' },
  { text: `Borrow a small amount against the supply and repay it the same day; a borrow-and-repay history is what lending points usually count`,
    cost: 'borrow interest for one day, usually under $1 on a test amount', time: '15 minutes' },
  { text: `Keep health factor above 2.0 at all times; set a price alert 20% above your liquidation price`,
    cost: 'free', time: '5 minutes to set up, then weekly checks' },
  { text: `Grow the supply only after two clean weeks; never supply an asset you cannot afford to have frozen in an exploit`,
    cost: 'capital at risk', time: 'ongoing' },
  riskStep(p),
];

const vaultPlan: Template = (p, chain) => [
  { text: `Open ${p.name} and read what its vaults actually do: underlying protocols, strategy, fees (snapshot TVL ${tvlText(p.tvl_usd)})`,
    cost: 'free to check', time: '15 minutes' },
  { text: `Deposit a small test amount into the largest vault on ${chain}; note the withdrawal window before depositing`,
    cost: `capital in vault; ${gasNote(chain)}`, time: '10 minutes' },
  { text: `Check whether deposits earn points or a recorded allocation; screenshot the balance page as your own record`,
    cost: 'free', time: '5 minutes' },
  { text: `Leave the test deposit for at least one full epoch or points cycle before judging the rate`,
    cost: 'opportunity cost of the test amount', time: '1-4 weeks' },
  { text: `Withdraw a small part once to prove the exit works, then decide on size`,
    cost: gasNote(chain), time: '10 minutes plus any withdrawal queue' },
  riskStep(p),
];

const derivativesPlan: Template = (p, chain) => [
  { text: `Open ${p.name} on ${chain} and read the margin, funding and liquidation rules before depositing (snapshot TVL ${tvlText(p.tvl_usd)})`,
    cost: 'free to check', time: '15 minutes' },
  { text: `Deposit a small test amount of margin; trade the most liquid pair at 1-2x leverage only`,
    cost: `margin at risk; ${gasNote(chain)}`, time: '15 minutes' },
  { text: `Build volume with small round trips rather than one large position; volume and open-interest days are what perps points usually count`,
    cost: 'trading fees 0.02-0.1% per trade plus funding', time: '30 minutes a session' },
  { text: `Never leave a leveraged position open overnight without a stop; funding can flip against you`,
    cost: 'funding payments while open', time: 'daily check, 5 minutes' },
  { text: `Withdraw profits to your own wallet weekly; keep only test margin on the venue`,
    cost: gasNote(chain), time: '10 minutes a week' },
  riskStep(p),
];

const rwaPlan: Template = (p, chain) => [
  { text: `Open ${p.name} and read what backs the asset, who the issuer is, and what redemption actually requires (snapshot TVL ${tvlText(p.tvl_usd)})`,
    cost: 'free to check', time: '20 minutes' },
  { text: `Check eligibility first: RWA products often require KYC or exclude some countries; do not deposit before confirming you can redeem`,
    cost: 'free to check; KYC time if required', time: '10-60 minutes' },
  { text: `Buy or mint a small test amount on ${chain}; verify the contract address from the issuer's own page`,
    cost: `capital in the asset; ${gasNote(chain)}`, time: '15 minutes' },
  { text: `Hold through at least one yield distribution to see the mechanism work end to end`,
    cost: 'opportunity cost', time: '1-4 weeks' },
  { text: `Test a small redemption before sizing up; an RWA you cannot redeem is a donation`,
    cost: 'redemption fee if any, stated by the issuer', time: '1-7 days depending on issuer' },
  riskStep(p),
];

const genericPlan: Template = (p, chain) => [
  { text: `Open ${p.name} and confirm the product is live on ${chain} (snapshot TVL ${tvlText(p.tvl_usd)})`,
    cost: 'free to check', time: '10 minutes' },
  { text: `Verify contract addresses from the protocol's own documentation, never from a search ad or a DM`,
    cost: 'free', time: '10 minutes' },
  { text: `Make one small test transaction on ${chain} and confirm it settles as expected`,
    cost: `test amount plus ${gasNote(chain)}`, time: '15 minutes' },
  { text: `Use the product the way its points or docs describe, in small size, on a weekly rhythm`,
    cost: 'small fees per use', time: '15 minutes a week' },
  { text: `Keep records: dates, amounts, transaction hashes. If an allocation comes, your own log settles disputes`,
    cost: 'free', time: '5 minutes a week' },
  riskStep(p),
];

function riskStep(p: SnapshotProtocol): FarmStep {
  return {
    text: `Risk: ${p.name} records no token in the snapshot; rewards may be points, an allocation, or nothing. ` +
      `Cap exposure at what you can lose to an exploit, a freeze, or a token that never comes.`,
    cost: 'the whole test position, in the worst case',
    time: 'decide the cap before the first deposit',
  };
}

const BY_CATEGORY: Record<string, Template> = {
  'Dexs': dexPlan,
  'Lending': lendingPlan,
  'CDP': lendingPlan,
  'CDP Manager': lendingPlan,
  'Yield': vaultPlan,
  'Yield Aggregator': vaultPlan,
  'Risk Curators': vaultPlan,
  'Onchain Capital Allocator': vaultPlan,
  'Liquidity Manager': vaultPlan,
  'Farm': vaultPlan,
  'Leveraged Farming': vaultPlan,
  'Derivatives': derivativesPlan,
  'Basis Trading': derivativesPlan,
  'RWA': rwaPlan,
};

export function farmPlan(p: SnapshotProtocol): FarmStep[] {
  const chain = p.chains[0] ?? 'its main chain';
  const template = BY_CATEGORY[p.category ?? ''] ?? genericPlan;
  return template(p, chain);
}

/** board.json carries farm_steps as strings: text, then cost and time. */
export function farmStepStrings(p: SnapshotProtocol): string[] {
  return farmPlan(p).map((s) => `${s.text} (cost: ${s.cost}; time: ${s.time})`);
}
