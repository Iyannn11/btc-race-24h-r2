// BTC RACE 24H RONDE 2 — trend rider: fast SMA crossover with a hysteresis
// band, a confirmation streak, and a trailing stop.
//
// The dev window (1,440 one-minute bars of cbBTC/USDC, 30 Nov 18:00 to
// 1 Dec 18:00 UTC) drifts up only +2.9% close to close, but its 1-minute
// noise is 7 bps a bar and its 1-minute returns are slightly positively
// autocorrelated (lag-1 +0.12): the price trends a little at the minute
// scale. Three families were swept on this window in a local replay that
// reproduces the kit grader to the cent (fee 4 bps + slippage 2 bps +
// constant-product impact against the next bar's open depth, fill at the
// next bar's open):
//
//   - Mean-reversion ladders around a slow SMA LOSE: buying dips and
//     selling rallies fights the positive autocorrelation and bleeds fees
//     (best ladder +$7, most of them negative).
//   - Buy-and-hold makes +$25.26 but keeps the whole -1.94% drawdown and
//     loses -$32 on a falling window.
//   - A slow SMA crossover with a band and a trailing stop makes money in
//     BOTH regimes: +$29.35 on this dev window, +$21.94 on the flat
//     round-1 dev window (out of sample), and only -$4.60 on the same
//     window inverted (a falling regime). That is the plateau this bot
//     sits on: it never chases the noise, it rides the trend, and the
//     trailing stop locks the gain in before a reversal eats it.
//
// The rules, in order:
//   - Keep every CBBTC close the harness sends, one per batch (bar).
//   - BUY the full cash when the 18-bar SMA of closes has sat above the
//     72-bar SMA by more than 30 bps for 5 consecutive bars. The 5-bar
//     confirmation filters one-bar SMA flickers; the 30 bps band is what
//     keeps the bot from whipsawing (with band 0 the same SMAs trade 12+
//     times and lose money on the flat round-1 window).
//   - SELL the whole position when the 18-bar SMA falls back below the
//     72-bar SMA by more than 30 bps, OR when the latest close drops more
//     than 100 bps below the highest close since the entry (trailing
//     stop). On the flat round-1 window the trailing stop is worth about
//     +$9 over the cross-down exit alone.
//   - One order per reply at most, full size, long only, one position.
//   - No new buys in the last 60 bars: a trade entered that late is
//     flattened at the window's end before it has time to outrun the
//     ~26 bps a full-size round trip costs, so its expected value is
//     negative.
//   - max_slippage_bps is 1000: a fill at the next bar's open sits at most
//     a few bps from the latest close on the dev window, so 1000 never
//     blocks a normal fill but still bounds a freak gap.
//   - All comparisons are exact bigint cross-multiplications, so there is
//     no float rounding anywhere in the decision.
//   - The perfect-foresight optimum on this dev window is about +$134
//     (dynamic programming over $100 tranches); the top of the dev board
//     sits at +$142 with 422 tiny trades. That number is NOT the target:
//     it is only reachable with foresight of the dev bars, and the dev
//     window decides nothing except who races. This bot is built for the
//     unseen race window: small worst-case loss, most of any rally kept.
//
// Determinism: the bot reads no clock, no network, no environment and no
// randomness — only the hello, batch, orders and bar the harness sends — so
// two runs on the same bars produce byte-identical action logs.

import { runBars, type BarsState, type OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const FAST_BARS = 18;
const SLOW_BARS = 72;
const BAND_BPS = 30;
const CONFIRM_BARS = 5;
const TRAIL_BPS = 100;
const MAX_SLIPPAGE_BPS = 1000;
/** No new buys once this many batches have passed (1,440 bars a window). */
const NO_BUY_AFTER_SEQ = 1380;

/** Every CBBTC close seen so far, in batch order (null bars are skipped). */
const closes: bigint[] = [];
/** Highest close seen since the current entry (0 while flat). */
let peakSinceEntry = 0n;
/** Consecutive bars the fast SMA has sat above slow + band. */
let upStreak = 0;

/** Prefix sums of closes, so each SMA is one subtraction + one division. */
const prefixSums: bigint[] = [0n];

/** The simple moving average of the last `n` closes, or null until `n` bars. */
function sma(n: number): bigint | null {
  if (closes.length < n) return null;
  const total = prefixSums[closes.length]! - prefixSums[closes.length - n]!;
  return total / BigInt(n);
}

await runBars({
  onBatch(state: BarsState, batch) {
    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar !== undefined) {
      closes.push(BigInt(bar.c));
      prefixSums.push(prefixSums[prefixSums.length - 1]! + BigInt(bar.c));
    }
    if (state.warmingUp) return [];
    const fast = sma(FAST_BARS);
    const slow = sma(SLOW_BARS);
    if (fast === null || slow === null) return [];
    const held = state.positions.get(SYMBOL);
    const orders: OrderInput[] = [];
    const latest = closes[closes.length - 1]!;
    if (held === undefined) {
      // Count consecutive bars above the band; reset the streak on any
      // bar that fails it, so a one-bar flicker can never trigger a buy.
      if (fast * 10000n > slow * (10000n + BigInt(BAND_BPS))) {
        upStreak += 1;
      } else {
        upStreak = 0;
      }
      // Buy only on a confirmed cross, and never in the last 60 bars:
      // the flatten at the window's end would eat the trade.
      if (upStreak >= CONFIRM_BARS && batch.seq <= NO_BUY_AFTER_SEQ) {
        const spend = state.cash;
        if (spend >= BigInt(state.hello.fees.min_notional_quote_units)) {
          peakSinceEntry = latest;
          upStreak = 0;
          orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS });
        }
      }
    } else {
      // Track the running peak since the entry for the trailing stop.
      if (latest > peakSinceEntry) peakSinceEntry = latest;
      // Sell everything on a cross back below the band, or on a 100 bps
      // pullback from the peak since the entry, whichever comes first.
      // 100 bps is ~14x the dev window's 7 bps 1-minute stdev, so the
      // stop fires on a real reversal, not on ordinary minute noise.
      if (
        fast * 10000n < slow * (10000n - BigInt(BAND_BPS)) ||
        latest * 10000n < peakSinceEntry * (10000n - BigInt(TRAIL_BPS))
      ) {
        peakSinceEntry = 0n;
        upStreak = 0;
        orders.push({ side: 'sell', symbol: SYMBOL, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
      }
    }
    return orders;
  },
});
