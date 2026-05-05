/**
 * Live price feed — single TradingView WebSocket source for all symbols.
 *
 * Every symbol on the server uses the EXACT same TradingView data feed as
 * the embedded chart widget. Because the server and the chart widget connect
 * to the same feed (same exchange + same symbol string), the prices are
 * identical by construction — zero gap between chart display and buttons.
 *
 * Symbol map (must stay in sync with TV_SYMBOLS in tradingview-chart.tsx):
 *   XAUUSD → TVC:GOLD
 *   XAGUSD → TVC:SILVER
 *   US30   → TVC:DJI
 *   BTCUSD → BITSTAMP:BTCUSD
 *   ETHUSD → BITSTAMP:ETHUSD
 *   EURUSD → FX:EURUSD
 *   GBPUSD → FX:GBPUSD
 *   USDJPY → FX:USDJPY
 */

import WebSocket from "ws";
import { BASE, liveBid, liveAsk, priceDp, priceOffsets } from "./prices";
import { logger } from "./logger";

// ── Core price applicator ─────────────────────────────────────────────────────

const _priceListeners: Array<() => void> = [];
export function onPriceUpdated(cb: () => void): void { _priceListeners.push(cb); }

function applyPrice(sym: string, rawPrice: number) {
  if (!rawPrice || rawPrice <= 0 || !isFinite(rawPrice)) return;
  const offset = priceOffsets[sym] ?? 0;
  const price  = rawPrice + offset;
  const dp     = priceDp(rawPrice);
  BASE[sym]    = rawPrice;
  liveBid[sym] = +price.toFixed(dp);
  liveAsk[sym] = liveBid[sym];
  for (const cb of _priceListeners) cb();
}

// ── HTTP helper ───────────────────────────────────────────────────────────────

async function safeFetch(url: string, opts?: RequestInit): Promise<Response | null> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(8_000),
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        "Accept":     "application/json,text/plain,*/*",
        ...(opts?.headers ?? {}),
      },
      ...opts,
    });
    return res.ok ? res : null;
  } catch {
    return null;
  }
}

// ── TradingView WebSocket — ALL symbols (same feed as the chart) ──────────────
//
// Protocol: custom framing  →  ~m~{byteLen}~m~{json}
// Session setup:
//   set_auth_token  →  quote_create_session  →  quote_set_fields  →  quote_add_symbols
// Heartbeat: respond to ~h~{N} with the same ~h~{N}
// Live ticks arrive as:  { m:"qsd", p:[sessionId, {n:"TVC:GOLD", s:"ok", v:{lp:number}}] }

/**
 * Server-side symbol map — must exactly match TV_SYMBOLS in tradingview-chart.tsx.
 * [ourSymbol, tradingViewSymbol]
 */
const TV_WS_SYMBOLS: Array<[string, string]> = [
  ["XAUUSD", "TVC:GOLD"],
  ["XAGUSD", "TVC:SILVER"],
  ["US30",   "TVC:DJI"],
  ["BTCUSD", "BITSTAMP:BTCUSD"],
  ["ETHUSD", "BITSTAMP:ETHUSD"],
  ["EURUSD", "FX:EURUSD"],
  ["GBPUSD", "FX:GBPUSD"],
  ["USDJPY", "FX:USDJPY"],
];

/** Encode one JSON object in TradingView's wire framing */
function tvFrame(obj: unknown): string {
  const body = JSON.stringify(obj);
  return `~m~${body.length}~m~${body}`;
}

/** Parse all length-prefixed packets out of a raw TV WebSocket message */
function parseTvPackets(text: string): string[] {
  const packets: string[] = [];
  let i = 0;
  while (i < text.length) {
    const header = text.substring(i).match(/^~m~(\d+)~m~/);
    if (!header) break;
    const skip = header[0].length;
    const len  = parseInt(header[1], 10);
    packets.push(text.substring(i + skip, i + skip + len));
    i += skip + len;
  }
  return packets;
}

type TvQsdPayload = {
  m?: string;
  p?: [string, { n?: string; s?: string; v?: { lp?: number } }];
};

function connectTradingViewWS(): void {
  const ws = new WebSocket("wss://data.tradingview.com/socket.io/websocket", {
    headers: {
      "Origin":     "https://www.tradingview.com",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    },
  });

  const quoteSession = `qs_${Math.random().toString(36).slice(2, 14)}`;
  const tvSymbolIds  = TV_WS_SYMBOLS.map(([, tv]) => tv);

  ws.on("open", () => {
    logger.info("TradingView WebSocket connected — all symbols (same feed as chart)");
    ws.send(tvFrame({ m: "set_auth_token",       p: ["unauthorized_user_token"] }));
    ws.send(tvFrame({ m: "quote_create_session",  p: [quoteSession] }));
    ws.send(tvFrame({ m: "quote_set_fields",      p: [quoteSession, "lp", "chp", "ch"] }));
    ws.send(tvFrame({ m: "quote_add_symbols",     p: [quoteSession, ...tvSymbolIds] }));
  });

  ws.on("message", (raw) => {
    const text = raw.toString();

    // Heartbeat — must respond immediately or server disconnects
    const hb = text.match(/~h~(\d+)/);
    if (hb) { ws.send(`~h~${hb[1]}`); return; }

    for (const packet of parseTvPackets(text)) {
      if (!packet.startsWith("{")) continue;
      try {
        const msg = JSON.parse(packet) as TvQsdPayload;
        if (msg.m !== "qsd" || !Array.isArray(msg.p) || msg.p.length < 2) continue;
        const payload = msg.p[1];
        if (!payload.v?.lp) continue;
        const entry = TV_WS_SYMBOLS.find(([, tv]) => tv === payload.n);
        if (!entry) continue;
        const [sym] = entry;
        applyPrice(sym, payload.v.lp);
        logger.debug({ sym, price: payload.v.lp }, "TradingView WS tick");
      } catch { /* ignore malformed packet */ }
    }
  });

  ws.on("close", () => {
    logger.warn("TradingView WebSocket closed — reconnecting in 1 s");
    setTimeout(connectTradingViewWS, 1_000);
  });

  ws.on("error", (err) => {
    logger.warn({ err }, "TradingView WebSocket error");
  });
}

// ── Cold-start bootstrap: Scanner fetch while WS handshake completes ──────────

type TvScannerRow  = { s: string; d: [number, number | null, number | null] };
type TvScannerResp = { data?: TvScannerRow[] };

async function bootstrapFromScanner(): Promise<void> {
  const tickers = TV_WS_SYMBOLS.map(([, tv]) => tv);
  const res = await safeFetch("https://scanner.tradingview.com/global/scan", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Origin":       "https://www.tradingview.com",
      "Referer":      "https://www.tradingview.com/",
    },
    body: JSON.stringify({ symbols: { tickers }, columns: ["close"] }),
  });
  if (!res) return;
  try {
    const data = await res.json() as TvScannerResp;
    if (!Array.isArray(data?.data)) return;
    for (const row of data.data) {
      const entry = TV_WS_SYMBOLS.find(([, tv]) => tv === row.s);
      if (!entry) continue;
      const price = row.d[0];
      if (price && price > 0) applyPrice(entry[0], price);
    }
    logger.info("Cold-start prices loaded from TradingView Scanner");
  } catch { /* ignore */ }
}

// ── Immediate offset reapply ──────────────────────────────────────────────────

export function reapplyOffset(symbol: string): void {
  const raw = BASE[symbol];
  if (raw && raw > 0) applyPrice(symbol, raw);
}

// ── Public initialiser ────────────────────────────────────────────────────────

export function startLivePriceFeed(): void {
  // Populate prices immediately from Scanner while the WS handshake completes
  void bootstrapFromScanner();

  // Single TradingView WebSocket — real-time ticks, same feed as the chart
  connectTradingViewWS();

  logger.info(
    "Live price feed started " +
    "(TradingView WS — TVC:GOLD/SILVER/DJI, BITSTAMP:BTC/ETH, FX:EURUSD/GBPUSD/USDJPY)",
  );
}
