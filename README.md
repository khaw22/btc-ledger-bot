# BTC Ledger Bot

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/khaw22/btc-ledger-bot/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/khaw22/btc-ledger-bot/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

An entry to [BTC Ledger: Trade 3 Assets, Keep the Most BTC](https://make.fun/bounties/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) on make.fun.

A patient momentum bot for the house `btc-ledger/v1` harness: it starts with
1 BTC of paper money, trades ETH, SOL and RAY against BTC on 15-minute
candles, and is scored on final BTC × (1 − worst drawdown).

## How it decides

- **Enter** when the close is up ≥ 0.50% over the last 24 candles (6 hours),
  40% of estimated total holdings per asset, capped by the free BTC balance.
- **Exit** only on a 3% trailing stop below the highest close since entry —
  no SMA cross, no time exit, so a steady trend is ridden with almost no fees.
- **Re-enter** after a stop-out only after a 24-bar cooldown and a stronger
  1.50% rise over 24 candles.
- **Eligibility probe:** if no buy has ever filled by candle 240, it buys
  20% of the asset with the best 24-candle momentum, so the entry always
  carries at least one filled trade.

Everything is deterministic integer (`BigInt`) math — no floats, no clock,
no randomness — so the two grading runs agree. See [STRATEGY.md](STRATEGY.md)
for the reasoning and the practice-window numbers.

## Practice window (kit `grade-local`)

- **Score 1.0238 BTC** (final 1.0459 BTC, worst drawdown 2.11%, 10 trades)
- House momentum baseline on the same window: 0.6209 BTC, 440 trades

## Run it

```sh
node main.ts
```

One JSON candle in per line on stdin (`{"asset":"ETH","t":…,"open":"…",
"high":"…","low":"…","close":"…","volume":"0"}`, prices in pBTC), one
decision out per line (`{"action":"hold"}` or `{"action":"buy","pct":N}` /
`{"action":"sell","pct":N}`, N a whole number 20–100). Node 22.18+ runs
the TypeScript as it is; no dependencies, no network.
