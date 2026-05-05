import http from "http";
import { WebSocketServer, WebSocket } from "ws";
import { runMigrations } from "stripe-replit-sync";
import app from "./app";
import { logger } from "./lib/logger";
import { getStripeSync } from "./stripeClient";
import { SYMBOLS_CONFIG, BASE, liveBid, liveAsk, priceDp } from "./lib/prices";

const rawPort = process.env["PORT"];
if (!rawPort) throw new Error("PORT environment variable is required but was not provided.");
const port = Number(rawPort);
if (Number.isNaN(port) || port <= 0) throw new Error(`Invalid PORT value: "${rawPort}"`);

// ── Stripe init (non-blocking) ────────────────────────────────────────────────
async function initStripe() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) return;
  try {
    await runMigrations({ databaseUrl, schema: "stripe" });
    const stripeSync = await getStripeSync();
    const domain = process.env.REPLIT_DOMAINS?.split(",")[0];
    if (domain) await stripeSync.findOrCreateManagedWebhook(`https://${domain}/api/stripe/webhook`);
    stripeSync.syncBackfill().catch((err: unknown) => logger.error({ err }, "Stripe backfill error"));
    logger.info("Stripe initialized");
  } catch (err: unknown) {
    logger.warn({ err }, "Stripe initialization skipped (integration not yet connected)");
  }
}
void initStripe();

const server = http.createServer(app);

// ── WebSocket price broadcast ─────────────────────────────────────────────────
// Previous prices — used to derive direction ("up"/"down"/"flat")
const prevBid: Record<string, number> = { ...liveBid };

function tick() {
  const now     = new Date().toISOString();
  const payload = SYMBOLS_CONFIG.map(({ symbol, name, base }) => {
    prevBid[symbol] = liveBid[symbol];

    // Small random walk — max ±0.03% per tick
    const drift     = liveBid[symbol] * 0.0003 * (Math.random() - 0.5) * 2;
    // Slow mean-reversion toward base so price doesn't drift forever
    const reversion = (base - liveBid[symbol]) * 0.002;
    const dp        = priceDp(base);

    // ── Write to shared store (trades.ts reads these same values) ──────────
    liveBid[symbol] = +(liveBid[symbol] + drift + reversion).toFixed(dp);
    liveAsk[symbol] = +(liveBid[symbol] + base * 0.00015).toFixed(dp);

    const bid       = liveBid[symbol];
    const ask       = liveAsk[symbol];
    const change    = +(bid - base).toFixed(dp);
    const changePct = +(change / base * 100).toFixed(3);
    const prev      = prevBid[symbol];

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
  if (err) { logger.error({ err }, "Error listening on port"); process.exit(1); }
  logger.info({ port }, "Server listening");
});
