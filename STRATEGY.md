# BTC Ledger bot — strategy

Entry for **BTC Ledger: Trade 3 Assets, Keep the Most BTC**
(`u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4`) on make.fun.
The bot starts with 1 BTC of paper money and trades ETH, SOL and RAY
against BTC on 15-minute candles. Score = final BTC × (1 − worst drawdown).

## The idea

Three days of 15-minute candles is a short window: there is usually one
dominant regime per asset, and the biggest leak is not missing the trend —
it is paying the 0.3% fee on every round trip while a naive bot whipsaws.
The house momentum baseline proves the point on the practice window
(2026-12-01 → 2026-12-04): it trades 440 times, pays 0.23 BTC in fees,
ends at 0.79 BTC with a 21% drawdown — score 0.62. A bot that simply buys
and holds the same window scores 1.06.

So this bot is deliberately patient:

1. **Enter on a confirmed 6-hour trend.** A buy needs the close up at
   least 0.50% over the last 24 candles (6 hours). No buy in the first
   24 candles, no buy on a single green candle. Size is 40% of estimated
   total holdings per asset, capped by the free BTC balance, so a buy the
   replay would reject for insufficient funds is never sent.
2. **Ride it with a wide trailing stop — and nothing else.** Once long,
   the bot sells 100% only when the close falls 3% below the highest
   close since entry. There is no SMA-cross or time exit: in a steady
   trend the stop almost never fires, so the bot stays invested and pays
   almost no fees (practice window: 10 trades total).
3. **Re-enter only on strong confirmation.** After a stop-out the asset
   rests for 24 bars (6h) and re-entry needs a 1.50% rise over 24 candles,
   so dead-cat bounces are not chased.
4. **Eligibility probe.** An entry needs at least one filled trade to take
   a prize. If no buy has ever filled by candle 240 of an asset, the bot
   buys 20% of the asset with the best 24-candle momentum, so even a
   flat/down window leaves the entry prize-eligible at minimal cost.

## What the bot tracks

The replay never sends a balance. The bot rebuilds it from its own
decisions: a buy or sell decided on a line fills at the next candle's
open only when the asset's next line arrives exactly one step later;
otherwise it was rejected. Estimated balance, positions and total
holdings follow the same integer rules the replay uses (0.3% fee,
flooring), all in `BigInt` — no floats touch a price.

## Practice-window results (kit `grade-local`, process driver)

| bot | score (BTC) | final (BTC) | worst drawdown | trades |
| --- | --- | --- | --- | --- |
| this bot | **1.0238** | 1.0459 | 2.11% | 10 |
| house momentum baseline | 0.6209 | 0.7880 | 21.20% | 440 |
| buy & hold (34% each) | 1.0559 | 1.0822 | 2.44% | 3 |

The same strategy on the practice window played backwards (a synthetic
downtrend with the same volatility) scores 0.9708 with 4 trades, against
0.8198 for buy & hold — the trailing stop is what buys the downside
protection. The practice score is not the final score: the final window
(2026-12-11 → 2026-12-14) is recorded after entries close, so no
parameter here was fitted to it. Parameters are round numbers (24 bars,
0.50%, 3%, 6h cooldown) chosen for robustness, not for a sharp optimum
on the practice data.
