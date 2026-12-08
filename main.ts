// BTC Ledger bot — "patient momentum": enter on a confirmed 6-hour trend,
// ride it with a wide trailing stop, re-enter only on strong confirmation.
//
// Strategy (per asset, independent; prices quoted in BTC, integer pBTC):
//   - Flat -> buy when the close is up >= 0.50% over the last 24 candles
//     (6 hours). Size 40% of estimated total holdings, capped by the free
//     BTC balance so a buy the replay would reject is never sent.
//   - Long -> sell 100% when the close falls 3% below the highest close
//     since entry (trailing stop). No cross / SMA exit: in a steady trend
//     the stop almost never fires, so fees stay low (practice: ~10 trades).
//   - After a stop-out, re-entry needs a stronger signal (>= 1.50% over
//     24 candles) and a 24-bar (6h) cooldown, so dead-cat bounces are not
//     chased.
//   - Eligibility probe: the entry needs >= 1 filled trade to take a prize.
//     If no buy has ever filled by candle 240 of an asset, buy 20% of the
//     asset with the best 24-candle momentum, so a flat/down window still
//     leaves the entry prize-eligible at minimal cost.
//   - Everything is deterministic (pure function of the lines seen, BigInt
//     integer math, no clock, no randomness), so the two grading runs agree.
//
// The bot tracks what it can know: its own decisions and the lines. A buy
// or sell decided on a line fills at the next candle's open only when the
// asset's next line arrives exactly one step later; otherwise it was
// rejected. Estimated balance / positions / total holdings are rebuilt from
// those inferred fills with the same integer rules the replay uses.

const STEP_MS = 15 * 60_000;
const ENTRY_BARS = 24;
const ENTRY_THR_BP = 50n; // 0.50% over 24 candles to enter
const REENTRY_THR_BP = 150n; // 1.50% over 24 candles to re-enter after a stop
const BUY_PCT = 40; // percent of estimated total holdings
const STOP_BP = 300n; // 3.00% trailing stop below the peak close since entry
const COOLDOWN_BARS = 24; // 6h pause after a stop-out before re-entry
const PROBE_BAR = 240; // if still never traded by this candle, probe once
const PROBE_PCT = 20;
const START_PBTC = 1000000000000n; // 1 BTC
const FEE_NUM = 9970n;
const FEE_DEN = 10000n;
const SCALE = 1000000000000n; // pBTC per BTC; qty is counted in 1e-12 units
const HOLD = { action: 'hold' } as const;
const ASSETS = ['ETH', 'SOL', 'RAY'] as const;

type Side = 'buy' | 'sell';
interface Pending { side: Side; t: number; amount: bigint }
interface AssetState {
  closes: bigint[];
  bars: number; // candles seen for this asset (never capped; drives cooldown/probe)
  held: boolean;
  pending: Pending | null;
  mode: 'flat' | 'long';
  peak: bigint;
  coolUntil: number;
  stopped: boolean;
  estPos: bigint; // quantity held, in 1e-12 units
}

const states = new Map<string, AssetState>();
for (const a of ASSETS) {
  states.set(a, { closes: [], bars: 0, held: false, pending: null, mode: 'flat', peak: 0n, coolUntil: 0, stopped: false, estPos: 0n });
}
let estBalance = START_PBTC;
let traded = false; // a buy of ours has filled at least once
let probeFired = false;

function valuePbtc(qty: bigint, price: bigint): bigint {
  return (qty * price) / SCALE;
}

function lastClose(a: string): bigint {
  const s = states.get(a)!;
  return s.closes.length > 0 ? s.closes[s.closes.length - 1] : 0n;
}

function estTotalHoldings(): bigint {
  let e = estBalance;
  for (const a of ASSETS) {
    const s = states.get(a)!;
    if (s.estPos > 0n && s.closes.length > 0) e += valuePbtc(s.estPos, lastClose(a));
  }
  return e;
}

function reservedBuySpend(): bigint {
  let r = 0n;
  for (const a of ASSETS) {
    const p = states.get(a)!.pending;
    if (p !== null && p.side === 'buy') r += p.amount;
  }
  return r;
}

/** Largest whole percent <= want whose spend fits the free balance; 0 when even 20% does not fit. */
function affordablePct(want: number): number {
  const e = estTotalHoldings();
  const avail = estBalance - reservedBuySpend();
  if (e <= 0n || avail <= 0n) return 0;
  let pct = Number((avail * 100n) / e);
  if (pct > want) pct = want;
  return pct >= 20 ? pct : 0;
}

/** 24-candle momentum in basis points, as a cross-multiplied comparison:
 *  returns true when (close - close24ago) / close24ago >= thrBp / 10000. */
function momentumAtLeast(a: string, thrBp: bigint): boolean {
  const s = states.get(a)!;
  const n = s.closes.length;
  if (n < ENTRY_BARS + 1) return false;
  const c = s.closes[n - 1];
  const prev = s.closes[n - 1 - ENTRY_BARS];
  return (c - prev) * 10000n >= thrBp * prev;
}

function momentumBp(a: string): bigint | null {
  const s = states.get(a)!;
  const n = s.closes.length;
  if (n < ENTRY_BARS + 1) return null;
  const c = s.closes[n - 1];
  const prev = s.closes[n - 1 - ENTRY_BARS];
  return ((c - prev) * 10000n) / prev;
}

/**
 * Settle the pending order from this asset's previous line (it filled at
 * this candle's open iff this line is exactly one step later), then append
 * this line's close.
 */
function observe(line: { asset: string; t: number; open: bigint; close: bigint }): void {
  const s = states.get(line.asset)!;
  const p = s.pending;
  if (p !== null) {
    if (line.t === p.t + STEP_MS) {
      if (p.side === 'buy') {
        const qty = ((p.amount * FEE_NUM) / FEE_DEN * SCALE) / line.open;
        if (qty > 0n) {
          estBalance -= p.amount;
          s.estPos += qty;
          s.held = true;
          traded = true;
        }
      } else {
        estBalance += (valuePbtc(p.amount, line.open) * FEE_NUM) / FEE_DEN;
        s.estPos -= p.amount;
        if (s.estPos <= 0n) {
          s.estPos = 0n;
          s.held = false;
        }
      }
    }
    s.pending = null;
  }
  s.closes.push(line.close);
  s.bars += 1;
  if (s.closes.length > 40) s.closes.splice(0, s.closes.length - 40);
}

function decide(line: { asset: string; t: number; close: bigint }): object {
  const a = line.asset;
  const s = states.get(a)!;
  const c = line.close;
  const n = s.bars;
  if (s.mode === 'flat') {
    // Eligibility probe: never traded by candle 240 -> buy 20% of the
    // asset with the best 24-candle momentum (least bad in a down window).
    if (!traded && !probeFired && n >= PROBE_BAR) {
      const mine = momentumBp(a);
      if (mine !== null) {
        let best = true;
        for (const other of ASSETS) {
          if (other === a) continue;
          const om = momentumBp(other);
          if (om !== null && om > mine) { best = false; break; }
        }
        if (best) {
          const pct = affordablePct(PROBE_PCT);
          if (pct >= 20) {
            probeFired = true;
            s.mode = 'long';
            s.peak = c;
            return { action: 'buy', pct };
          }
        }
      }
    }
    const thr = s.stopped ? REENTRY_THR_BP : ENTRY_THR_BP;
    if (n >= s.coolUntil && momentumAtLeast(a, thr)) {
      const pct = affordablePct(BUY_PCT);
      if (pct >= 20) {
        s.mode = 'long';
        s.peak = c;
        return { action: 'buy', pct };
      }
    }
    return HOLD;
  }
  // mode long
  if (s.held) {
    if (c > s.peak) s.peak = c;
    if (c * 10000n <= s.peak * (10000n - STOP_BP)) {
      s.mode = 'flat';
      s.peak = 0n;
      s.stopped = true;
      s.coolUntil = n + COOLDOWN_BARS;
      return { action: 'sell', pct: 100 };
    }
    return HOLD;
  }
  if (s.pending === null) {
    // The buy never filled (rejected): back to flat, may re-enter.
    s.mode = 'flat';
    s.peak = 0n;
  }
  return HOLD;
}

function register(line: { asset: string; t: number; close: bigint }, action: { action: string; pct?: number }): void {
  const s = states.get(line.asset)!;
  if (action.action === 'buy') {
    const spend = (estTotalHoldings() * BigInt(action.pct!)) / 100n;
    s.pending = { side: 'buy', t: line.t, amount: spend };
  } else if (action.action === 'sell') {
    const e = estTotalHoldings();
    let qty = (((e * BigInt(action.pct!)) / 100n) * SCALE) / line.close;
    if (qty >= s.estPos) qty = s.estPos;
    s.pending = { side: 'sell', t: line.t, amount: qty };
  }
}

async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

function parseLine(line: string): { asset: string; t: number; open: bigint; close: bigint } | null {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return null;
  }
  if (c === null || typeof c !== 'object') return null;
  const { asset, t, open, close } = c;
  if (typeof asset !== 'string' || !ASSETS.includes(asset as (typeof ASSETS)[number]) || !Number.isSafeInteger(t) || typeof open !== 'string' || typeof close !== 'string' || !/^[0-9]{1,20}$/.test(open) || !/^[0-9]{1,20}$/.test(close)) return null;
  return { asset, t: t as number, open: BigInt(open), close: BigInt(close) };
}

for await (const line of stdinLines()) {
  const parsed = parseLine(line);
  let out: object = HOLD;
  if (parsed !== null) {
    observe(parsed);
    const action = decide(parsed) as { action: string; pct?: number };
    register(parsed, action);
    out = action;
  }
  if (!process.stdout.write(`${JSON.stringify(out)}\n`)) await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
}
