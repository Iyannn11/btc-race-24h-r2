[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/Iyannn11/btc-race-24h-r2/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/Iyannn11/btc-race-24h-r2/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

# BTC Race 24H — trend rider (round 2)

A cbBTC/USDC trading bot for the [BTC RACE 24H round 2](https://make.fun/bounty/btc-race-24h-20261201-1800) bounty. It trades one-minute bars of Coinbase Wrapped BTC against USDC, starting with $1,000 of paper money, long only, at most one open position.

## Strategy

Trend-following with a hysteresis band, a confirmation streak, and a trailing stop — built for a window where the money is in hour-scale swings, not minute noise:

- Keep every CBBTC close the harness sends.
- **Buy** the full cash when the 18-bar SMA of closes has sat above the 72-bar SMA by more than 30 bps for 5 consecutive bars.
- **Sell** the whole position when the 18-bar SMA falls back below the 72-bar SMA by more than 30 bps, or when the latest close drops more than 100 bps below the highest close since the entry (trailing stop).
- One order per reply at most; `max_slippage_bps` 1000.
- No new buys in the last 60 bars.
- All comparisons are exact bigint arithmetic; no clock, no network, no randomness — two runs on the same bars give byte-identical action logs.

Why this shape: three families were swept on the dev window in a local replay that reproduces the kit grader to the cent. Mean-reversion ladders around a slow SMA lose (1-minute returns are slightly positively autocorrelated, lag-1 +0.12 — buying dips fights the trend and bleeds fees). Buy-and-hold makes +$25.26 but keeps the whole drawdown and loses -$32 on a falling window. This bot makes +$29.35 on the dev window, +$21.94 on the flat round-1 dev window (out of sample), and only -$4.60 on the same window inverted (a falling regime). The dev board's top (+$142, 422 tiny trades) is a perfect-foresight DP optimum — not a target, since the dev window decides nothing except who races.

## Files

- `main.ts` — the bot (Node 22, erasable TypeScript, standard library only).
- `vendor/makefun-bars.ts` — the kit's protocol shim, byte-identical copy.
- `LICENSE` — MIT.
- `.makefun/owner.json` — claim wallet.

## Dev grade (grade-local, driver process, 2 runs from a read-only copy)

| | Run 1 | Run 2 |
|---|---|---|
| Net PnL dev | **+$29.35** | **+$29.35** |
| Return | +2.935% | +2.935% |
| Max drawdown | 1.715% | 1.715% |
| Trades | 4 | 4 |
| Fees | $1.64 | $1.64 |
| Net PnL at 2x fees | +$27.71 | +$27.71 |
| Action log sha256 | `eab2b6f9…` | `eab2b6f9…` (identical — deterministic) |

Dev gate: net PnL > $0 **passes** with margin. Guardrails: 4 trades (≥1) and
1.72% max drawdown (≤25%). Out-of-sample checks (local replay): +$21.94 on
the flat round-1 dev window, -$4.60 on the round-2 window inverted.
