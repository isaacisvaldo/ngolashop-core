# ngolashop-core

API behind Kamba Shop, a marketplace where Angolan sellers open an online store, take orders and pay for a subscription plan. This repository holds the backend only.

## Problem

Sellers need a store that fits how they already work: payment by Multicaixa or bank transfer with a proof of payment, delivery priced by zone, and prices in kwanza. The platform also has to charge sellers and enforce plan limits without losing their data when a plan ends.

## What it does

- **Stores and catalogue:** products, categories, images, reviews and favourites.
- **Orders:** delivery zones or pickup, coupons, status history and public tracking.
- **Seller billing:** free and paid plans, a 14-day trial, monthly, quarterly and annual cycles, and invoices validated by an admin.
- **Highlights:** paid product placement, charged to a prepaid wallet.
- **Administration:** roles and permissions, audit log, disputes, reports and support tickets.

## Decisions worth reading

- **Stock is decremented atomically.** The update only succeeds if enough stock is left, inside the order transaction, so two buyers cannot take the last item. See `src/modules/order/order.service.ts`.
- **Expired plans hide products, never delete them.** After a 5-day grace period the store returns to the free plan, and products above the limit are hidden until it upgrades. See `src/modules/billing/billing.service.ts`.
- **Upgrades keep the value already paid.** Remaining days are converted at the daily rate of the new plan. Renewals and downgrades start when the current period ends.
- **The wallet is a ledger.** Each movement stores the resulting balance and locks the store row, so parallel requests cannot spend the same money. See `src/modules/billing/wallet.service.ts`.

## Stack

NestJS 11, TypeScript, TypeORM, PostgreSQL 16, JWT and Swagger. Files are stored on disk, S3 or Supabase.

## Getting started

You need Node.js 22 and Docker.

```bash
git clone https://github.com/isaacisvaldo/ngolashop-core.git
cd ngolashop-core
npm ci
cp .env.example .env.dev     # set JWT_SECRET
docker compose up -d
npm run db:migrate
npm run start:dev
```

The API runs at `http://localhost:3003/api` and Swagger at `http://localhost:3003/api/docs`.

```bash
curl http://localhost:3003/api/plan
```

## Tests

```bash
npm test             # unit tests: billing, coupons and orders
npm run test:e2e     # needs the database, after db:migrate
```

Unit tests cover plan pricing, trial and grace periods, upgrades, founder discount, coupon rules and order totals. The end-to-end test starts the full application and reads the plans. Uploads, email and the admin modules have no automated tests yet.

## Known limitations

- Payments are confirmed by hand from a proof. There is no payment gateway integration yet.
- `npm run db:seed` creates demo data, including a default administrator. Use it only on a local database.
