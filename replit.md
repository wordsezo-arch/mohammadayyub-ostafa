# NovaTrade — Professional Trading Dashboard

## Overview

pnpm workspace monorepo. React+Vite frontend, Express 5 API, PostgreSQL+Drizzle backend, OpenAPI-first contract with Orval codegen.

## Stack

| Layer | Technology |
|-------|-----------|
| Monorepo | pnpm workspaces |
| Frontend | React 19 + Vite + Tailwind CSS v4 + Wouter router |
| Backend | Express 5 + Drizzle ORM + PostgreSQL |
| Auth | Replit OIDC (openid-client) — session stored in `sessions` table |
| Charts | TradingView Widget (candlestick, real-time) |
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
- `lib/db` — Drizzle schema: `users`, `sessions`, `trades`, `transactions`, `settings`, `kyc`

## Database Tables

### Contract Sizes (P&L)
| Symbol | Contract Size | Notes |
|--------|--------------|-------|
| XAUUSD / XAGUSD | 100 oz/lot | 0.10 lot × $1 move = $10 P&L |
| BTCUSD / ETHUSD | 1 coin/lot | direct |
| US30 | 1 unit/lot | index |
| Forex (EURUSD etc) | 100,000 units/lot | standard |

### Database Tables
| Table | Purpose |
|-------|---------|
| `users` | Email/password auth accounts |
| `sessions` | Auth sessions |
| `trades` | Open + closed CFD positions |
| `transactions` | Deposits + withdrawals (USDT TRC20, Whish Money) |
| `settings` | Key-value store (spreads, offsets, commission) |
| `kyc` | KYC submissions + document images (base64) |

## Brand

- **Name**: NovaTrade
- **Logo**: TrendingUp icon + "Nova" white + "Trade" primary-blue
- **Admin email**: wordsezo@gmail.com

## Key Features

### Trading Engine
- LEVERAGE = 500:1, STOP_OUT_LEVEL = 50%
- SL/TP auto-execution engine (`sltpEngine.ts`) polling every 2s
- Stop-out engine (`stopout.ts`) closing positions at 50% margin level
- Commission per trade (configurable via admin)
- Spread overlay per symbol (configurable via admin)
- Price offset per symbol (configurable via admin)

### Cashier
- **USDT TRC20 deposits**: Unique address `TDyFCozZakn6mzLwqHidQQmUv53HT77XVB`, TXID verification via TronScan API
- **Whish Money deposits** (Lebanon): +961 81 059 623, step-by-step guide
- **USDT TRC20 withdrawals**: Free margin check, admin approval flow
- **Whish Money withdrawals**: Lebanese phone validation, name field, 24hr confirmation screen
- TX_FEE = $1 per withdrawal; MIN_DEPOSIT = $10; MIN_WITHDRAW = $10

### KYC Module
- User flow: 4-step (doc type → doc upload → selfie → review/submit)
- Document types: Passport, National ID, Driver's License
- Status: unverified → pending → approved/rejected
- Admin review: `/admin/kyc` page with image lightbox, approve/reject with note
- Trading gate: KYC required before opening any trade (redirects to /kyc if not approved)
- Nav indicator: pulsing dot on KYC nav item when not verified

### Legal Pages (public, no auth)
- `/terms` — Terms of Service
- `/privacy` — Privacy Policy
- `/risk-warning` — Full CFD/Forex Risk Warning
- Footer on all main pages with risk warning, legal links, WhatsApp support

### Live Support
- Tawk.to widget component at `artifacts/trading-dashboard/src/components/tawk.tsx`
- Replace `TAWK_PROPERTY_ID` constant with your property ID from dashboard.tawk.to

### Admin Dashboard
- `/admin/transactions` — Deposit approve/reject, withdrawal complete/reject, TXID verify
- `/admin/users` — User management, balance adjustment
- `/admin/kyc` — KYC review panel with document image viewer

## Key Files

| File | Purpose |
|------|---------|
| `artifacts/api-server/src/routes/transactions.ts` | Deposit/withdraw + TXID verify + Whish |
| `artifacts/api-server/src/routes/kyc.ts` | KYC submit + status endpoints |
| `artifacts/api-server/src/routes/admin.ts` | Admin panel endpoints incl. KYC approve/reject |
| `artifacts/api-server/src/lib/balance.ts` | `computeWallet()` — equity, freeMargin, P&L |
| `artifacts/api-server/src/lib/tronVerify.ts` | TronScan on-chain TXID verification |
| `artifacts/api-server/src/lib/sltpEngine.ts` | SL/TP auto-execution loop |
| `artifacts/trading-dashboard/src/pages/kyc.tsx` | User KYC 4-step flow |
| `artifacts/trading-dashboard/src/pages/admin-kyc.tsx` | Admin KYC review |
| `artifacts/trading-dashboard/src/pages/cashier.tsx` | Full cashier with USDT+Whish |
| `artifacts/trading-dashboard/src/components/layout.tsx` | Main layout with NovaTrade branding, footer, Tawk.to |
| `artifacts/trading-dashboard/src/components/footer.tsx` | Professional footer |
| `artifacts/trading-dashboard/src/components/tawk.tsx` | Tawk.to chat widget |
| `lib/db/src/schema/kyc.ts` | KYC DB schema |

## Migrations

Run: `pnpm --filter @workspace/db run push-force`

## Codegen

Run: `pnpm --filter @workspace/api-spec run codegen`
