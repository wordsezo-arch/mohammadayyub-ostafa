/**
 * Live price feed — three independent WebSocket / HTTP sources.
 *
 * ┌─ TradingView WebSocket (primary — real-time, sub-second)
 * │   wss://data.tradingview.com/socket.io/websocket
 * │   Symbols : XAUUSD → OANDA:XAUUSD   (exact chart source)
 * │             XAGUSD → TVC:SILVER      (exact chart source)
 * │             US30   → TVC:DJI         (exact chart source)
 * │   Same data stream the embedded chart widget connects to.
 * │   Zero gap by construction — buttons and chart read the same feed.
 * │
 * ├─ Yahoo Finance v8/chart (10 s poll — Forex pairs)
 * │   EURUSD=X / GBPUSD=X / USDJPY=X
 * │
 * └─ Binance WebSocket (real-time — crypto)
 *     BTCUSD / ETHUSD via miniTicker stream
 */

import WebSocket from "ws";
import { BASE, liveBid, liveAsk, priceDp, priceOffsets } from "./prices";
import { logger } from "./logger";

// ── Core price applicator ─────────────────────────────────────────────────────

let _onPriceChange: (() => void) | null = null;
export function onPriceUpdated(cb: () => void): void { _onPriceChange = cb; }

function applyPrice(sym: string, rawPrice: number) {
  if (!rawPrice || rawPrice <= 0 || !isFinite(rawPrice)) return;
  const offset = priceOffsets[sym] ?? 0;
  const price  = rawPrice + offset;
  const dp     = priceDp(rawPrice);
  BASE[sym]    = rawPrice;
  liveBid[sym] = +price.toFixed(dp);
  liveAsk[sym] = liveBid[sym];
  _onPriceChange?.();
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

// ── Source 1: TradingView WebSocket — XAUUSD, XAGUSD, US30 ───────────────────
//
// Protocol: custom framing  →  ~m~{byteLen}~m~{json}
// Session setup:
//   set_auth_token  →  quote_create_session  →  quote_set_fields  →  quote_add_symbols
// Heartbeat: respond to ~h~{N} with the same ~h~{N}
// Live ticks arrive as:  { m:"qsd", p:[sessionId, {n:"OANDA:XAUUSD", s:"ok", v:{lp:number}}] }

const TV_WS_SYMBOLS: Array<[string, string]> = [
  ["XAUUSD", "OANDA:XAUUSD"],
  ["XAGUSD", "TVC:SILVER"],
  ["US30",   "TVC:DJI"],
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
    logger.info("TradingView WebSocket connected — real-time XAUUSD/XAGUSD/US30");
    ws.send(tvFrame({ m: "set_auth_token",      p: ["unauthorized_user_token"] }));
    ws.send(tvFrame({ m: "quote_create_session", p: [quoteSession] }));
    ws.send(tvFrame({ m: "quote_set_fields",     p: [quoteSession, "lp", "chp", "ch"] }));
    ws.send(tvFrame({ m: "quote_add_symbols",    p: [quoteSession, ...tvSymbolIds] }));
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
        if (payload.s !== "ok" || !payload.v?.lp) continue;
        const entry = TV_WS_SYMBOLS.find(([, tv]) => tv === payload.n);
        if (!entry) continue;
        const [sym] = entry;
        applyPrice(sym, payload.v.lp);
        logger.debug({ sym, price: payload.v.lp }, "TradingView WS tick");
      } catch { /* ignore malformed packet */ }
    }
  });

  ws.on("close", () => {
    logger.warn("TradingView WebSocket closed — reconnecting in 3 s");
    setTimeout(connectTradingViewWS, 3_000);
  });

  ws.on("error", (err) => {
    logger.warn({ err }, "TradingView WebSocket error");
  });
}

// ── Cold-start bootstrap: single Scanner fetch while WS handshake completes ───
// The WS takes ~1-2 s to receive first ticks; this populates prices immediately.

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

// ── Source 2: Yahoo Finance v8/chart — Forex pairs only ──────────────────────

type YfChart = {
  chart?: { result?: Array<{ meta?: { regularMarketPrice?: number } }> };
};

let _yfHost = 0;
function yfUrl(ticker: string): string {
  const host = _yfHost++ % 2 === 0 ? "query1" : "query2";
  return `https://${host}.finance.yahoo.com/v8/finance/chart/${ticker}?interval=1m&range=1d&includePrePost=false`;
}

async function fetchYahoo(sym: string, ticker: string): Promise<void> {
  const res = await safeFetch(yfUrl(ticker));
  if (!res) return;
  try {
    const data  = await res.json() as YfChart;
    const price = data?.chart?.result?.[0]?.meta?.regularMarketPrice;
    if (price) applyPrice(sym, price);
  } catch { /* ignore */ }
}

const YF_TICKERS: Array<[string, string]> = [
  ["EURUSD", "EURUSD%3DX"],
  ["GBPUSD", "GBPUSD%3DX"],
  ["USDJPY", "USDJPY%3DX"],
];

function pollYahooStaggered(): void {
  YF_TICKERS.forEach(([sym, ticker], i) => {
    setTimeout(() => void fetchYahoo(sym, ticker), i * 1_500);
  });
}

// ── Source 3: Binance WebSocket — BTCUSD / ETHUSD ────────────────────────────

type BinanceMiniTicker = { s?: string; c?: string };
type BinanceEnvelope   = { data?: BinanceMiniTicker };

function connectBinance(): void {
  const streams = "btcusdt@miniTicker/ethusdt@miniTicker";
  const ws      = new WebSocket(`wss://stream.binance.com:9443/stream?streams=${streams}`);

  ws.on("open", () => logger.info("Binance stream connected (BTC/ETH real-time)"));

  ws.on("message", (raw) => {
    try {
      const msg  = JSON.parse(raw.toString()) as BinanceEnvelope;
      const data = msg.data;
      if (!data?.s || !data?.c) return;
      const sym = data.s === "BTCUSDT" ? "BTCUSD"
                : data.s === "ETHUSDT" ? "ETHUSD"
                : null;
      if (sym) applyPrice(sym, parseFloat(data.c));
    } catch { /* ignore */ }
  });

  ws.on("close", () => {
    logger.warn("Binance stream closed — reconnecting in 5 s");
    setTimeout(connectBinance, 5_000);
  });

  ws.on("error", (err) => logger.warn({ err }, "Binance stream error"));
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
  pollYahooStaggered();

  // Primary: TradingView WebSocket — real-time ticks, same feed as the chart
  connectTradingViewWS();

  // Forex: 10 s Yahoo Finance poll
  setInterval(() => pollYahooStaggered(), 10_000);

  // Crypto: Binance WebSocket
  connectBinance();

  logger.info(
    "Live price feed started " +
    "(TradingView WS real-time [XAUUSD/XAGUSD/US30] + Yahoo Finance 10 s [Forex] + Binance WS [BTC/ETH])",
  );
}
