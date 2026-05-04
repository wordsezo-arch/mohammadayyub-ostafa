import http from "http";
import { WebSocketServer, WebSocket } from "ws";
import { runMigrations } from "stripe-replit-sync";
import app from "./app";
import { logger } from "./lib/logger";
import { getStripeSync } from "./stripeClient";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error("PORT environment variable is required but was not provided.");
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

// ── Stripe init (non-blocking — server starts even if Stripe not connected) ──
async function initStripe() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) return;
  try {
    await runMigrations({ databaseUrl, schema: "stripe" });
    const stripeSync = await getStripeSync();
    const domain = process.env.REPLIT_DOMAINS?.split(",")[0];
    if (domain) {
      await stripeSync.findOrCreateManagedWebhook(`https://${domain}/api/stripe/webhook`);
    }
    stripeSync.syncBackfill().catch((err: unknown) =>
      logger.error({ err }, "Stripe backfill error"),
    );
    logger.info("Stripe initialized");
  } catch (err: unknown) {
    logger.warn({ err }, "Stripe initialization skipped (integration not yet connected)");
  }
}
void initStripe();

const server = http.createServer(app);

// ── WebSocket price broadcast ─────────────────────────────────────────────────
const SYMBOLS = [
  { symbol: "XAUUSD", name: "Gold / USD",      base: 3320.50  },
  { symbol: "BTCUSD", name: "Bitcoin / USD",   base: 62450.00 },
  { symbol: "EURUSD", name: "Euro / USD",      base: 1.0852   },
  { symbol: "GBPUSD", name: "Pound / USD",     base: 1.2734   },
  { symbol: "ETHUSD", name: "Ethereum / USD",  base: 3200.00  },
  { symbol: "US30",   name: "Dow Jones",       base: 39500.00 },
  { symbol: "USDJPY", name: "USD / Yen",       base: 154.22   },
  { symbol: "XAGUSD", name: "Silver / USD",    base: 32.85    },
];

// Track a running price per symbol so changes are continuous, not random each tick
const livePrices: Record<string, number> = {};
for (const s of SYMBOLS) livePrices[s.symbol] = s.base;

// Track previous price so clients can derive direction
const prevPrices: Record<string, number> = { ...livePrices };

function tick() {
  const now     = new Date().toISOString();
  const payload = SYMBOLS.map(({ symbol, name, base }) => {
    prevPrices[symbol] = livePrices[symbol];

    // Small random walk — max ±0.03% per tick
    const drift    = livePrices[symbol] * 0.0003 * (Math.random() - 0.5) * 2;
    // Slow mean-reversion toward base so price doesn't drift forever
    const reversion = (base - livePrices[symbol]) * 0.002;
    const dp        = base > 100 ? 2 : 5;
    livePrices[symbol] = +(livePrices[symbol] + drift + reversion).toFixed(dp);

    const bid       = livePrices[symbol];
    const ask       = +(bid + base * 0.00015).toFixed(dp);
    const change    = +(bid - base).toFixed(dp);
    const changePct = +(change / base * 100).toFixed(3);
    const prev      = prevPrices[symbol];

    return {
      symbol, name, bid, ask,
      spread:    +(ask - bid).toFixed(dp),
      change,    changePct,
      prev,
      trending:  bid > prev ? "up" : bid < prev ? "down" : "flat",
      high:      +(bid * 1.008).toFixed(dp),
      low:       +(bid * 0.991).toFixed(dp),
      timestamp: now,
    };
  });

  return JSON.stringify({ type: "prices", data: payload });
}

const wss = new WebSocketServer({ server, path: "/ws" });

wss.on("connection", (ws) => {
  logger.info("WebSocket client connected");
  ws.send(tick());
  ws.on("close", () => logger.info("WebSocket client disconnected"));
  ws.on("error", (err) => logger.error({ err }, "WebSocket error"));
});

// Broadcast every 1 second
setInterval(() => {
  if (wss.clients.size === 0) return;
  const msg = tick();
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) client.send(msg);
  });
}, 1000);

server.listen(port, (err?: Error) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }
  logger.info({ port }, "Server listening");
});
