# Alternative 3D Studio — Project Guide

## Overview
On-demand fabrication marketplace for the Dominican Republic (alt3dstudio.com). Customers upload a
file (3D model, plan, reference images), get a quote, pay, and a verified maker/designer fabricates
it; the platform handles assignment, quality control, delivery and payouts. Also includes
subscriptions/credits, referrals, a seller (sales-rep) program, a Shopify-backed store, courses and
events, and a mobile app API.

The UI and most user-facing strings are in **Spanish**; commit messages are also in Spanish
(`feat: ...`, `fix: ...`).

## Tech Stack
- **Framework**: Next.js 14 (App Router), TypeScript, `output: 'standalone'`
- **Styling/UI**: Tailwind CSS, Framer Motion, Lucide icons, next-themes, Recharts, three.js / react-three-fiber (model preview)
- **Database**: Prisma 5 with **SQLite** (`prisma/schema.prisma`, `provider = "sqlite"`)
- **Auth**: NextAuth v4, credentials provider, JWT sessions (30 days) + Bearer JWT for the mobile app
- **Payments**: bank transfer with proof upload (main flow), credits, PayPal, Stripe (legacy subscriptions)
- **Email**: Resend (`lib/email.ts`)
- **Other integrations**: Shopify Storefront API (store), Chatwoot (support chat at chat.alt3dstudio.com), OctoPrint (printer cameras/status)
- **Validation**: Zod + React Hook Form

## Project Structure
```
app/                      # App Router pages + API routes
  page.tsx                # Landing: STL drop zone + instant quote
  login, register, forgot-password, reset-password, verify-email, complete-profile
  dashboard/              # Customer dashboard (jobs, credits, plan, referrals, chat)
  admin/                  # Admin panel (tabs: jobs, approvals, sellers, users, subscriptions,
                          #   messages, events, courses, metrics, QC, pricing, files)
  worker/                 # Maker/designer dashboard; worker/register for sign-up
  seller/                 # Sales-rep dashboard (referred clients, commissions)
  store/                  # Shopify headless store (collections, product pages)
  cursos/, eventos/, herramientas/, legal/, profile/, passport/[id]/
  api/                    # ~90 route handlers (see below)
components/               # Client components (dashboards, modals, forms, store/, ui/)
lib/                      # Integrations and domain logic
  api/handler.ts          # apiHandler(): auth (cookie or Bearer), roles, Zod body, error → JSON
  api/errors.ts           # HttpError + badRequest/forbidden/notFound/conflict helpers
  print-jobs/             # Print-job domain: status constants, state rules, Zod schemas, actions
  auth.ts                 # NextAuth options (JWT carries role, emailVerified, profileComplete)
  api-auth.ts             # getApiSession(): cookie session OR `Authorization: Bearer <jwt>`
  prisma.ts               # Prisma client singleton
  pricing.ts              # calculateQuote() + default PricingConfig / credit packages
  stl-parser.ts           # STL volume + bounding box
  queue.ts                # Auto-assignment of jobs to makers/designers
  qms-constants.ts        # Quality-control stages and flow
  print-constants.ts      # Service types, job/price statuses, materials, colors, roles, provinces
  credits.ts              # Credit packages and RD$ per-credit split
  seller-commissions.ts   # Seller commission rules
  notifications.ts        # In-app notifications
  email.ts                # Transactional emails (Resend)
  paypal.ts, stripe.ts, stripe-handlers.ts, shopify.ts
  rate-limit.ts, validations.ts, utils.ts
services/                 # user, subscription, referral, address, chat services
prisma/                   # schema.prisma, seed.ts
middleware.ts             # Login rate limit + protected-route guard
```

## Roles
Stored as a string in `User.role`:
- `USER` — customer
- `WORKER` — maker (3D printing, resin, laser); self-registers, needs admin approval (`workerApproved`)
- `DESIGNER` — handles `design` jobs; role assigned by an admin
- `SELLER` — sales rep earning commissions on referred clients
- `ADMIN` — full access

## Core Flow: Print Jobs
1. Customer uploads a file (`POST /api/upload`, max 100 MB, stored in `public/uploads/`) and creates a job (`POST /api/print-jobs`).
2. For STL files the model is analyzed (quote modal → `/api/quote`; "My models" → `/api/analyze-stl`) and `calculateQuote()` prices it from volume, material, infill and quality using `PricingConfig`.
3. Admin can quote or re-quote (`priceStatus`: `unpaid → quoted → accepted|appealed → validated → payment_uploaded → confirmed`). The customer accepts or appeals (`price-decision`).
4. Customer pays by bank transfer (uploads proof, `payment-proof`) or with credits (`pay-with-credits`); admin confirms.
5. `lib/queue.ts` assigns the job to an approved worker with a matching machine (or a designer for `design`), with a 10-minute timeout before reassignment.
6. Worker accepts/starts/completes (`/api/workers/jobs/[id]/...`), can leave model feedback; customer can request corrections or resubmit.
7. Quality control (QMS): `file_validation → print_setup → in_production → post_processing → quality_check → ready → delivered` (`redo` loops back). Photos, checklists and a `ProductionLog` are recorded.
8. Delivery: pickup or delivery to a saved address, with a tracking link; customer confirms delivery and rates the job.
9. Admin marks maker/designer payouts (`maker-paid`, `designer-paid`); seller commissions are computed.

**Job statuses** (`PrintJob.status`, constants in `lib/print-jobs/status.ts`): `pending, pending_assignment, in_progress, assigned, accepted, printing, completed, ready_to_ship, shipped, delivered, cancelled, needs_revision, correction_requested`.

**Where the rules live**: `lib/print-jobs/rules.ts` (`ACTION_RULES`) says which status/priceStatus each
action requires; `lib/print-jobs/service.ts` performs each action in a transaction with a
conditional update (so concurrent requests can't apply it twice → 409), debits credits atomically
(never below zero), and sends notifications/emails after commit. The print-job and worker-job
routes are thin wrappers around it. QMS (`/api/qms/*`) and the queue (`lib/queue.ts`) still update
jobs directly.

**Service types** (`PrintJob.serviceType`): `print_3d, resin, laser, plans` (blueprint/banner printing, color or B/W by sheet size), `design, armado_maqueta, planimetria, asesoria`. Allowed file types per service are in `SERVICE_TYPES` (`lib/print-constants.ts`).

## Money
- Prices are primarily in **RD$ (DOP)**.
- **Credits**: 1 credit = RD$15 (RD$10 to the maker, RD$5 to the platform). Packages come from `PricingConfig.creditPackages`, falling back to `DEFAULT_CREDIT_PACKAGES`.
- **Plans** (`lib/stripe.ts` `PLANS`): BASIC RD$2,000 / 300 credits, PRO RD$5,000 / 900 credits (highlighted), PREMIUM RD$8,000 / 1,800 credits. Subscriptions and credit purchases can also be paid by bank transfer with admin confirmation.
- **Pricing config** (`PricingConfig`, single row id=1, editable in admin): material density/price per gram/margin, machine rate per hour, platform margin (default 30%), maker split (default 70%), plan sheet prices, credit packages.
- **Referrals**: each user has an 8-char `referralCode`; rewards go to `discountBalance`.
- **Seller commissions**: 10% on a referred client's first service, 3% recurring, plus a bonus every 5 referred clients.

## Database Models (prisma/schema.prisma)
`User, UserAddress, ChatMessage, WorkerProfile, PrinterMachine, Account, Session, VerificationToken,
Subscription, Referral, Contact, CreditPurchase, PrintJob, QualityInspection, QualityPhoto,
ProductionLog, Event, Course, CourseLesson, PricingConfig, Notification, SellerCommission`

SQLite has no enums or JSON columns: statuses and roles are plain strings, and lists/objects are
stored as JSON strings (e.g. `PrinterMachine.supportedColors`, `PrintJob.deliveryAddress`,
`PricingConfig.*`). Parse/stringify explicitly.

## Auth & Access Control
- New accounts start with `emailVerified = false` and login is refused until verified. The register route does not send the email itself: the verification email goes out via `/api/auth/resend-verification`, triggered from the login form and `/verify-email`.
- Non-admin users must complete their profile (phone, cédula, birth date, at least one address) — `middleware.ts` redirects to `/complete-profile`.
- `middleware.ts` protects `/dashboard, /admin, /settings, /profile, /complete-profile, /worker` and rate-limits the credentials login (10 per 15 min per IP).
- New/edited API routes should use `apiHandler({ roles, body }, handler)` from `lib/api/handler.ts`: it accepts both the web cookie and the mobile `Authorization: Bearer <jwt>` (issued by `POST /api/auth/mobile-token`), checks roles, validates the body with Zod, and maps `HttpError` to JSON. Many older routes still check `getServerSession` by hand (web only) — migrate them when touched.

## API Routes (app/api)
Grouped by area; see each `route.ts` for methods and auth.
- **auth**: `[...nextauth]`, `register`, `verify-email`, `resend-verification`, `forgot-password`, `reset-password`, `mobile-token`
- **user**: `user`, `user/profile`, `user/addresses[/id]`, `notifications`, `payment-history`, `referrals`, `chat`
- **print jobs**: `upload`, `analyze-stl`, `quote`, `print-jobs`, `print-jobs/all` (admin), `print-jobs/[id]` and its actions: `price-decision`, `payment-proof`, `pay-with-credits`, `request-correction`, `resubmit`, `tracking`, `confirm-delivery`, `rate`, `maker-paid`, `designer-paid`, `designer-earnings`
- **workers**: `register`, `contract`, `profile`, `machines[/id]`, `jobs`, `jobs/[id]/{accept,start,complete,feedback}`, `earnings`, `all` (admin)
- **queue / QMS**: `queue/process` (admin), `qms/jobs[/id]`, `qms/jobs/[id]/{advance,checklist,photos}`, `qms/analytics`
- **payments**: `credits/{packages,checkout,capture,purchases}`, `credits/[id]/{payment-proof,confirm}`, `subscriptions`, `subscriptions/manage`, `subscriptions/[id]/{payment-proof,confirm}`, `paypal/capture`, `stripe/{checkout,webhook,cancel-subscription}`, `pricing/plans`
- **admin**: `admin/{metrics,pricing,files,chat,sellers,sellers/commissions,workers/pending,workers/[id]}`, `users[/id]`, `stats`
- **content & misc**: `courses[/id]`, `events[/id]`, `store/cart` (Shopify), `seller/dashboard`, `contact`, `platform-stats`, `chatwoot/hmac`, `octoprint/[jobId]`, `download/[...filePath]`, `print-file/[fileName]`

## Environment Variables
Local development only needs the first block; the rest enable optional integrations.
```env
DATABASE_URL="file:./dev.db"            # SQLite, relative to prisma/
NEXTAUTH_URL="http://localhost:3000"
NEXTAUTH_SECRET="..."
NEXT_PUBLIC_APP_URL="http://localhost:3000"
NEXT_PUBLIC_WHATSAPP_NUMBER="18099998469"
ADMIN_EMAIL="admin@alternative3d.com"   # used by the seed

RESEND_API_KEY=  RESEND_FROM_EMAIL=
PAYPAL_CLIENT_ID=  PAYPAL_CLIENT_SECRET=  PAYPAL_MODE=sandbox|live
STRIPE_SECRET_KEY=  STRIPE_WEBHOOK_SECRET=  STRIPE_PRICE_BASIC=  STRIPE_PRICE_PRO=  STRIPE_PRICE_PREMIUM=
SHOPIFY_STORE_DOMAIN=  SHOPIFY_STOREFRONT_ACCESS_TOKEN=
CHATWOOT_HMAC_TOKEN=
```
`.env`, `.env.production`, `prisma/*.db` and `public/uploads/` are gitignored.

## Local Development
```bash
npm ci
npx prisma generate
npx prisma db push      # creates prisma/dev.db
npm run db:seed         # admin user (see prisma/seed.ts) + PricingConfig row
npm run dev             # http://localhost:3000
```
- The Content-Security-Policy in `next.config.js` allows `unsafe-eval` only when `NODE_ENV=development` (needed by Fast Refresh).
- Without Resend/PayPal/Stripe/Shopify keys those features fail, but the rest of the app works.
- Tests: `npx vitest run` (`tests/`). DB tests use a throwaway `prisma/test.db` recreated on each run (`tests/setup/global-db.ts`). Add tests for any money or status logic you change.

## Deployment
`deploy.sh` packs `git archive HEAD`, copies it to the VPS (`/opt/alt3d`), restores `.env.production`,
and runs `docker compose build && up -d`, then `prisma db push`. The Docker image (`Dockerfile`,
Node 20 Alpine) runs the standalone build behind Traefik (TLS via Let's Encrypt) for
alt3dstudio.com. The SQLite database (`/data`) and `public/uploads` live in Docker volumes.
Only committed code is deployed.

## Conventions
- Spanish UI text and commit messages; code identifiers in English.
- Schema changes are applied with `prisma db push` (no migrations folder).
- Shared constants (statuses, labels, service types, materials) live in `lib/print-jobs/status.ts`, `lib/print-constants.ts` and `lib/qms-constants.ts`; reuse them instead of hard-coding strings.
- Client components must import status constants from `@/lib/print-jobs/status`, not `@/lib/print-jobs` (the index also exports server code that uses Prisma).
