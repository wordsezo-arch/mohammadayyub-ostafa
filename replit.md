# Trade Pro — Professional Trading Dashboard

## Overview

pnpm workspace monorepo. React+Vite frontend, Express 5 API, PostgreSQL+Drizzle backend, OpenAPI-first contract with Orval codegen.

## Stack

| Layer | Technology |
|-------|-----------|
| Monorepo | pnpm workspaces |
| Frontend | React 19 + Vite + Tailwind CSS v4 + Wouter router |
| Backend | Express 5 + Drizzle ORM + PostgreSQL |
| Auth | Replit OIDC (openid-client) — session stored in `sessions` table |
| Charts | lightweight-charts v5 (candlestick + volume histogram) |
| Real-time | WebSocket (`/ws`) — pushes all 6 symbol prices every second |
| API contract | OpenAPI 3.1 spec → Orval → React Query hooks + Zod schemas |
| Build | esbuild (api-server), Vite (frontend) |

## Artifacts

- `artifacts/api-server` — Express API at `/api/*` + WebSocket at `/ws`, port 8080
- `artifacts/trading-dashboard` — React SPA at `/`, uses Vite dev server

## Shared Libraries

- `lib/api-spec` — OpenAPI spec source; run codegen from here
- `lib/api-client-react` — Generated React Query hooks (Orval output)
- `lib/api-zod` — Generated Zod schemas + `AuthUser` type alias
- `lib/db` — Drizzle schema: `users`, `sessions`, `trades`, `wallets`
- `lib/replit-auth-web` — `useAuth()` React hook (composite lib, builds to dist/)

## Key Commands

```bash
pnpm run typecheck                              # full typecheck
pnpm --filter @workspace/api-spec run codegen  # regen hooks + Zod from OpenAPI
pnpm --filter @workspace/db run push           # push schema to dev DB
```

## Auth Flow

1. Frontend calls `useAuth()` — checks `/api/auth/user`
2. If `!isAuthenticated` → shows `LoginPage` with "Log in to continue"
3. Login button → `/api/login?returnTo=/` → Replit OIDC → `/api/callback` → session cookie
4. Session stored as `sid` httpOnly cookie, persisted in `sessions` table
5. `authMiddleware` runs on every request, attaches `req.user`

## Protected Routes (require session)

- `POST /api/trades` — open position
- `POST /api/trades/:id/close` — close position
- `POST /api/transactions/deposit` — submit deposit request
- `POST /api/transactions/withdraw` — submit withdrawal request

## Admin System

- `GET /api/admin/check` — public; returns `{isAdmin, userId, configured}` for setup guidance
- `GET /api/admin/transactions` — all transactions (admin only)
- `POST /api/admin/transactions/:id/approve` — sets status = `completed` (admin only)
- `POST /api/admin/transactions/:id/reject` — sets status = `cancelled` (admin only)
- Guard: `adminMiddleware` (`artifacts/api-server/src/middlewares/adminMiddleware.ts`) — checks `req.user.id === ADMIN_USER_ID`
- **Setup:** set `ADMIN_USER_ID` env var (shared) to your Replit user ID. Navigate to `/admin/transactions` while NOT yet configured to see your user ID displayed.
- Admin page (`/admin/transactions`) renders with its own standalone layout (no sidebar); for admin users only the sidebar shows an "Admin" nav link (ShieldCheck icon)

## Cashier System

- `transactions` DB table: `id`, `type` (deposit/withdrawal), `method` (crypto_trc20/card_visa/card_mastercard), `amount`, `currency`, `status` (pending/completed/failed/cancelled), `address`, `cardLast4`, `note`, `createdAt`, `updatedAt`
- Wallet balance = `$10,000 initial + realizedPnl - commissions + completedDeposits - completedWithdrawals` (all dynamic from DB)
- Deposit address (USDT TRC20): `TQoHnbLvnx8YYBtmLDrKijFp9xWkTRAMZV`
- Commission: $1 fixed per trade (regardless of lot size or symbol)

## Frontend Architecture

- `TradingProvider` (context) — single WebSocket connection shared across all components
  - `useTradingContext()` — gives `prices`, `watchlist`, `connected`, `activeSymbol`, `setActiveSymbol`
- `Layout` — reads from context for live alerts and wallet stats
- `Terminal` — reads + sets `activeSymbol` via context; candlestick chart + order panel + positions table
- `AlertsPanel` — price alerts with toast notifications, persisted in localStorage
- `CandlestickChart` — draggable SL/TP price lines (mousedown → mousemove → mouseup)

## Instruments & Contract Sizes

| Symbol | Contract Size | SL/TP Quick Offsets |
|--------|--------------|---------------------|
| XAUUSD | 100 oz | 5 / 10 / 20 |
| XAGUSD | 100 oz | 0.1 / 0.25 / 0.5 |
| EURUSD | 100,000 | 0.0005 / 0.001 / 0.002 |
| GBPUSD | 100,000 | 0.0005 / 0.001 / 0.002 |
| USDJPY | 100,000 | 0.1 / 0.25 / 0.5 |
| BTCUSD | 1 BTC | 100 / 250 / 500 |

## Codegen Note

After running codegen, `lib/api-zod/src/index.ts` must only contain:
```ts
export * from "./generated/api/api";
// AuthUser type alias (keep this — derived from GetCurrentAuthUserResponse)
```
Orval does not accumulate stale exports but verify after each run.
