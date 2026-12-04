# Disha Partner Dashboard

Partners see counts and coded student records; identifiable data is downloadable only for a request that
Disha approved and the partner paid for. Admins see aggregated counts and manage partners, requests and logs.

**Stack:** Vite + React (TypeScript) · Clerk (login) · Postgres (Neon) · Vercel functions · Razorpay

## Setup
1. `npm install`
2. Create a Neon database. Copy `.env.example` to `.env.local` and fill it in.
3. `npm run db:migrate`
4. In Clerk, enable username + password, **disable public sign-up**, and give each admin
   `publicMetadata: { "role": "admin" }`.
5. `npm run dev` (UI and API on http://localhost:5173).

`npm test` runs the privacy and payment checks against an in-process Postgres (no services needed).
`npm run build` and `npm run lint` must also pass.

## Using it
1. **Import Data**: upload a CSV and map its columns. Unmapped columns are stored privately.
2. **Partners**: create a partner (ID, authorized email, login, allowed data). New partners are on Trial.
3. Partner applies for approval; admin sets status to Approved.
4. Partner requests a filtered segment; admin approves it with a price.
5. Partner pays (or admin marks it paid) and downloads CSV/Excel.

## Privacy rules (enforced in `server/`)
- A partner sees and can buy only students on its own lists (`sources`). No list means no students.
- Every endpoint verifies the Clerk session; partner identity never comes from request parameters.
- Filter fields are allowlisted. Personal columns are selected only in `entitledRows` (`server/partner.ts`).
- Partner counts of 1–9 show as `<10`. This is cosmetic: the coded list of a larger segment, or
  subtracting two counts, still reveals small numbers. It never exposes personal details.

## Payments
`PAYMENTS_MODE=mock` or `razorpay`; same order, signature and webhook contract. For live Razorpay, set the
real keys and add a webhook to `https://<domain>/api/payments?action=webhook` for `payment.captured`,
`payment.failed` and `order.paid`, with automatic capture on.

**Never run mock mode with real student data:** a partner can "pay" for free and download it.
