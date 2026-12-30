# ClientPort

Client portals for agencies. Each project gets one private link where the client uploads onboarding files, approves milestones or asks for revisions, and sees what is due. The agency runs everything from a dashboard.

- **Agency dashboard** (`/dashboard`): create clients and projects from three built-in templates (website build, brand identity, consulting) or duplicate an existing project; issue, reissue, expire and revoke portal links; see progress and everything that is waiting on a client. With no projects yet, the first screen explains the three steps and offers a sample project with a working client portal.
- **Client portal** (`/p/[token]`): no login. Onboarding checklist (file uploads, written answers, confirmations), milestone approval with revision comments, invoice schedule with external payment links. Shows the agency's logo and brand color on the Agency plan.
- **Plans**: Free (1 active portal), Pro ($49/mo, 15 portals), Agency ($99/mo, unlimited plus custom branding), enforced server-side.
- **Billing webhook** (`/api/webhooks/billing`): one endpoint for Stripe, Polar and Creem that verifies the signature and updates the agency's plan.
- **Sign-in**: email and password, plus Google, Microsoft, GitHub and Kakao buttons, each shown once its keys are set. A plan picked on the landing page (`/signup?plan=pro`) carries through signup or login to `/dashboard/billing?plan=pro`.
- **Languages**: English (default), Korean, Japanese and Spanish, chosen from a menu in the header of every screen. The address never changes with the language.

## 한국어 요약

```bash
npm install
cp .env.example .env.local      # SEED_ADMIN_PASSWORD 입력 (8자 이상)
npm run db:migrate              # ./.data/clientport.db 생성 및 마이그레이션
npm run db:seed                 # 관리자 계정 생성 (admin@clientport.test)
npm run dev                     # http://localhost:3000
npm test                        # 단위 테스트 (Vitest)
npm run test:e2e                # E2E 테스트 (Playwright, 최초 1회 npx playwright install chromium)
```

DB 전환, 배포, 결제 환경변수는 아래 영문 섹션을 참고하세요.

소셜 로그인(Google · Microsoft · GitHub · 카카오)은 해당 공급자의 `*_CLIENT_ID`/`*_CLIENT_SECRET`과 `APP_URL`을 모두 설정한 경우에만 그 버튼이 나타납니다(카카오의 Client ID는 REST API 키). 각 콘솔에 Redirect URI `<APP_URL>/api/auth/oauth/<google|microsoft|github|kakao>/callback`을 등록하세요. 카카오는 동의항목에 계정 이메일을, Microsoft는 앱 등록의 토큰 구성에 선택적 클레임 `email`과 `xms_edov`를 추가해야 합니다. 한국어 화면에서는 카카오 버튼이 맨 위에 옵니다. 자세한 내용은 아래 "Social login" 섹션을 참고하세요.

## Stack

| | |
| --- | --- |
| Framework | Next.js 16 (App Router, Cache Components), React 19, TypeScript |
| Styling | Tailwind CSS 4 |
| Database | Drizzle ORM on SQLite: better-sqlite3 locally, Turso/libSQL in production. A Cloudflare D1 driver exists but is experimental and untested |
| Auth | Email and password for agency users (scrypt, database sessions); unguessable token links for clients |
| Tests | Vitest (unit), Playwright (end to end) |

Requires Node.js 22 or newer.

## Run it locally

```bash
npm install
cp .env.example .env.local
```

Set `SEED_ADMIN_PASSWORD` in `.env.local` (at least 8 characters), then:

```bash
npm run db:migrate   # creates ./.data/clientport.db and applies migrations
npm run db:seed      # creates the admin account from SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD
npm run dev          # http://localhost:3000
```

Log in at `/login` with the seeded account, or create a new agency at `/signup` (unless `ALLOW_SIGNUP=false`). New agencies start on the Free plan.

### Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server |
| `npm run lint` | ESLint |
| `npm run typecheck` | Generate route types, then `tsc --noEmit` |
| `npm test` | Unit tests |
| `npm run test:e2e` | End-to-end tests |
| `npm run db:generate` | Generate a SQL migration from `src/db/schema.ts` |
| `npm run db:migrate` | Apply pending migrations |
| `npm run db:seed` | Create the admin account if it does not exist |

## Tests

```bash
npm test                          # unit tests
npx playwright install chromium   # once
npm run test:e2e                  # end-to-end scenarios
```

**CI** (`.github/workflows/ci.yml`) runs on every push and pull request to `master`, on Node 22: one job for `npm ci`, typecheck, lint, unit tests and the production build, and a second job that installs Chromium and runs the Playwright suite. Neither job needs secrets.

**Unit tests** (`tests/unit`) run against an in-memory SQLite database with the real migrations applied. They cover plan limits, progress, link expiry and reissue, templates, the client portal actions and upload ceilings, milestone approval, invoices, tenant isolation, login and signup throttling, webhook signatures for all three providers, event handling and idempotency, startup configuration checks, the S3 storage driver, social login (provider configuration, the `state` check, profile parsing and the code exchange against a fake provider for all four providers, the checks on a Microsoft ID token, first login, account linking, refusal of unverified emails), the sample project (its starting state, one per agency, giving up its slot to a real project on a full plan and only then), the legal documents (same structure in English and Korean, prices taken from the plan table, the refund terms), the quick help (which screen a path belongs to, three tips per screen in every language) and the guide's answers using the real upload and plan limits, and the four dictionaries: identical key sets with every missing or extra key named, no empty text, matching `{placeholders}`, no copied-over English. One test runs the same migrations and service code through the libSQL driver.

**End-to-end tests** (`tests/e2e`) build the app, start it on port 3100 (set `E2E_PORT` if something else is listening there) with a fresh database at `./.data/e2e.db`, and drive a real browser through: admin login, project creation from a template, the client opening the portal link in a separate cookie-less browser context, completing the checklist, approving one milestone and requesting a revision on another, the invoice tab, the Free plan blocking a second portal, a signed webhook upgrading the plan and the subscription-management link that then appears, link reissue, Agency branding, the legal pages answering 200 without a session and being linked from the landing, login and signup footers, the security headers on pages and API routes, and signup. `onboarding.spec.ts` signs up a new agency and checks the empty dashboard (the introduction and its three steps instead of the four counters, in all four languages and at 375px), creates the sample project in one click, approves its milestone from the client portal in a cookie-less browser, and then creates a real project on the Free plan to see the sample archived. `guide.spec.ts` checks the sidebar's support area and its order, the contact dialog and its address, the "?" panel showing three different tips on each screen and leading to the guide, the guide's four parts and every answer, all of it in four languages on a desktop and at 375px, and that steps 3 and 4 point at a project once one exists. `signup-flow.spec.ts` covers the Korean hero at 375px (font size, no word cut across two lines, no sideways scroll), the four social buttons on login and signup and their order (Kakao first in Korean), the example text in every login and signup field in all four languages, the redirect to each provider with its `state` cookie, a callback with the wrong `state` being refused, and the path from "Start Pro" on the landing page through signup to the checkout button on the billing page. No test signs in at a provider itself. `i18n.spec.ts` switches EN → KO → JA → ES on the landing page, login, signup, the dashboard and a client portal, reloads after each switch to see that it was kept, clears the cookie to see localStorage restore it, and at 375px checks that no screen scrolls sideways in any language.

## Social login

Sign-in with Google, Microsoft, GitHub and Kakao is optional and off by default. Each provider's button is shown, at the top of the login and signup forms, only when its client id, its client secret and `APP_URL` are all set; with any of them missing that button is hidden and its routes answer 404, and nothing else changes. The startup check logs an `[env]` warning for a half-filled pair. The buttons appear in the order below, except that Kakao comes first when the page is in Korean.

| Provider | Console | Redirect URI to register | Notes |
| --- | --- | --- | --- |
| Google | Google Cloud Console → APIs & Services → Credentials → OAuth client ID (Web application) | `<APP_URL>/api/auth/oauth/google/callback` | Scopes requested: `openid email profile` |
| Microsoft | Entra admin center → App registrations → Authentication (Web) | `<APP_URL>/api/auth/oauth/microsoft/callback` | Scopes: `openid email profile`. Under Token configuration add the optional ID token claims `email` and `xms_edov`. `MICROSOFT_TENANT_ID` defaults to `common` (work, school and personal accounts); set `organizations`, `consumers`, or one tenant's id or domain to narrow it, matching the "supported account types" of the registration |
| GitHub | GitHub → Settings → Developer settings → OAuth Apps | `<APP_URL>/api/auth/oauth/github/callback` | An OAuth App, not a GitHub App. Scopes: `read:user user:email` |
| Kakao | Kakao Developers → your app → Kakao Login | `<APP_URL>/api/auth/oauth/kakao/callback` | `KAKAO_CLIENT_ID` is the REST API key. Enable the client secret, and add the account email to the consent items |

How a login is handled (`src/lib/auth/oauth.ts`, `src/lib/services/accounts.ts`):

- `/api/auth/oauth/[provider]` stores a random `state` in an HttpOnly cookie (`cp_oauth_state`, 10 minutes, sent only to the OAuth routes) and redirects to the provider. `/api/auth/oauth/[provider]/callback` does nothing unless the returned `state` matches that cookie, then exchanges the code server-side. The redirect URI comes from `APP_URL` only.
- **First login** creates the user and a default agency workspace on the Free plan and opens `/dashboard`. This counts as a signup: it is refused when `ALLOW_SIGNUP=false` and shares the signup rate limit.
- **An email that already has an account** is linked to it, so the person lands in their existing workspace. Because email signup does not verify addresses, linking retires that account's password and signs out its other sessions: whoever proves ownership of the address at the provider keeps the account, and from then on signs in with that provider.
- **The provider must vouch for the email.** Without that the login is refused with a message, and no account is created or linked:
  - Google: `email_verified`.
  - Microsoft: the `xms_edov` claim of the ID token, or a personal account (the consumer tenant). The plain `email` claim of a work or school account is whatever its directory holds, and a directory's admin can write any address there, so it is not trusted on its own. If `xms_edov` is not added to the app registration, only personal Microsoft accounts can sign in. The ID token's audience, issuer, tenant and expiry are checked; its signature is not, because the token is only ever read from Microsoft's token endpoint over TLS.
  - GitHub: the primary address in `/user/emails` with `verified: true`. The public email on the profile is ignored.
  - Kakao: `is_email_valid` and `is_email_verified`, which is what fails if the email consent item is missing or declined.
- Only the provider's user id, the email and the display name are stored (`oauth_accounts` table, migration `0002`). Access tokens are used once and not kept.

This flow is covered by unit tests against a fake provider; it has not been run against the real Google, Microsoft, GitHub and Kakao services from this repository. Sign in once with each provider you enable after deploying.

## Languages

The interface is in English (default), Korean, Japanese and Spanish. There are no `/en/` or `/ko/` paths: every URL, including portal links and the billing webhook, is the same in all four.

- **Text** lives in `locales/{en,ko,ja,es}.json`, one flat `"key": "text"` file per language with `{name}` placeholders. The four files must hold the same keys; `npm test` names any key that is missing or extra.
- **The choice** is stored in a `lang` cookie (one year) and, as a second copy, in `localStorage` under `lang`. The server reads the cookie and renders the page in that language, so nothing flashes in English first. If the cookie is gone but `localStorage` still has the choice, the page puts the cookie back and re-renders.
- **In the browser**, `LocaleScope` (`src/components/ui.tsx`) wraps each screen in `I18nProvider`, a React context holding the active language, its dictionary and `setLocale`. Client components read it with `useI18n()`; server components call `getI18n()` (`src/lib/i18n/server.ts`).
- **The menu** (`src/components/LanguageSwitcher.tsx`) sits at the right of the header on the landing page, login, signup, the dashboard, the client portal and the legal pages. Picking a language saves it and re-renders the page at once. It needs JavaScript.
- **Also per language**: dates and amounts (`Intl`, `INTL_LOCALES` in `src/lib/i18n/config.ts`), the three project templates (`src/lib/templates.ts`), and the default currency of a new project (KRW for Korean, JPY for Japanese, otherwise USD). Plan names and the `$49` / `$99` prices are the same everywhere.

To add a language: add its code to `LOCALES`, `LOCALE_NAMES` and `INTL_LOCALES` in `src/lib/i18n/config.ts`, add `locales/<code>.json` and import it in `src/lib/i18n/dictionaries.ts`, and add its text to the templates. TypeScript and the unit tests point at everything still missing.

## Legal pages and business information

`/terms`, `/privacy` and `/refund` are public (no login), written in English (the original) and Korean, and linked from the footer of the landing, login and signup pages and from `/dashboard/billing`. Each page ends with the seller's business details, and the footer repeats them.

- **Business details** (name, representative, registration number, address, contact email) are in `src/lib/legal/business.ts`. Change them there; pages, footer and policy text all read from it.
- **Policy text** is in `src/lib/legal/content.ts`, one builder per page and language. Japanese and Spanish readers get the English original with a one-line notice; only the header and footer around it are translated. Prices and upload limits are read from `src/lib/plans.ts` and `src/lib/storage.ts`, and the refund policy names `BILLING_PORTAL_URL` as the place to cancel when it is set.
- The text describes this deployment: Creem as Merchant of Record, Hostinger hosting, Cloudflare in front, Korean governing law. **It is a draft written without legal review.** Read it against how you actually operate, and update `PAYMENT_PROVIDER`, the processors listed in the privacy policy and `LEGAL_UPDATED` when that changes.
- Not included because they were not provided: a mail-order sales registration number (통신판매업 신고번호) and a phone number. Add them to `business.ts` and the footer if they apply to you.

## Database

The schema lives in `src/db/schema.ts`; SQL migrations are in `drizzle/`. The app talks to one `Db` type (`src/db/index.ts`) and the driver is chosen by environment:

| `DB_DRIVER` | Use | Connection |
| --- | --- | --- |
| `better-sqlite3` (default) | Local development, tests, a single Node server with a disk | `DATABASE_URL=file:./.data/clientport.db` |
| `libsql` | Turso or any libSQL server | `DATABASE_URL=libsql://<db>.turso.io`, `DATABASE_AUTH_TOKEN=...` |
| `d1` | Cloudflare D1. **Experimental, untested** (see Deploying) | Binding named by `D1_BINDING` (default `DB`) |

Leave `DB_DRIVER` unset unless you need to force a choice: a `libsql://`, `https://` or `wss://` URL selects libSQL and anything else selects better-sqlite3. Contradictions are rejected with a message that says what to change: `DB_DRIVER=better-sqlite3` with a remote URL, or a remote libSQL URL without `DATABASE_AUTH_TOKEN` (a server on `localhost`, such as `turso dev`, is exempt).

### Startup check

`src/instrumentation.ts` runs `validateEnv()` (`src/lib/env.ts`) once when the server starts, and the server refuses to start if the configuration is invalid, listing every problem: an unknown or contradictory database driver, missing `S3_*` values for `STORAGE_DRIVER=s3`, or no `APP_URL` in production. The check is skipped during `next build`, so building needs no runtime secrets.

Settings that work but are probably wrong are logged as `[env]` warnings and do not stop the server:

- `APP_URL` is `http://` in production (cookies are then not marked Secure).
- `APP_URL` has a path, query or fragment, such as `https://example.com/dashboard`. Only its origin is used for portal links; set it to the origin.
- Billing is partly configured: only one of `CHECKOUT_URL_PRO` / `CHECKOUT_URL_AGENCY` is set or one is not an `http(s)` URL; checkout links are set but the provider's `<PROVIDER>_WEBHOOK_SECRET` is not (payments would be taken and never applied); a webhook secret is set with no checkout links; the provider's product ids are missing (for Creem with neither id set, the plan would come from link metadata the buyer can edit); the two links belong to different providers; `BILLING_PROVIDER` is not `creem`, `polar` or `stripe`; or no `BILLING_PORTAL_URL` is set, so paying agencies get no cancel link.

With no billing variable set at all there are no billing warnings: the app runs with upgrades switched off.

`better-sqlite3` is a native addon and is listed under `optionalDependencies`. Where it cannot be compiled (no `make`, `python` or C++ compiler), `npm ci` skips it instead of failing, the app still builds, and the libSQL driver works as usual; only selecting the better-sqlite3 driver then fails, with a message that says so. `drizzle-orm` is in `serverExternalPackages` in `next.config.ts` for this reason: it keeps the optional module out of the bundle. Local development, `npm test` and the E2E suite all need it installed.

Two rules keep the code portable across the three: every query is awaited, and nothing uses `db.transaction()` (its callback is synchronous on better-sqlite3 and it is not available on D1).

### Migrations

```bash
npm run db:generate   # after editing src/db/schema.ts; commit the new file in drizzle/
npm run db:migrate    # better-sqlite3 or libSQL, using DATABASE_URL from .env.local
```

For Turso, run `db:migrate` with the production `DATABASE_URL` and `DATABASE_AUTH_TOKEN` set. `db:migrate` does not support D1; see the note on Cloudflare under Deploying.

## Plans and limits

| Plan | Price | Active portals | Custom branding |
| --- | --- | --- | --- |
| Free | $0 | 1 | No |
| Pro | $49 / month | 15 | No |
| Agency | $99 / month | Unlimited | Yes |

Defined in `src/lib/plans.ts`. A portal is *active* when its project is not archived and its link is neither revoked nor expired. The limit is checked whenever an action would add an active portal: creating or duplicating a project, reissuing a dead link, or restoring an archived project. Swapping a live link for a new one is always allowed.

The limit also holds when requests race. The database layer has no transactions, so each of those actions checks, writes, then counts again; a request that finds the agency over its limit undoes its own change (a new project is archived and its link revoked, a restore is re-archived, a reissued link is revoked) and fails with the plan-limit error. Two requests competing for the last slot at the same instant can both be turned away; the limit is never left exceeded.

After a downgrade, existing portals keep working; new ones are blocked until the agency is back under the limit.

**The sample project.** While an agency has no projects, the dashboard shows a short introduction with two buttons: create a first project, or "Try a sample portal". The second creates one website project in the reader's language that is already under way (one answer given, the first milestone waiting for approval, the deposit paid) and opens it, with a button to open its client portal in a new tab. The sample is an ordinary project marked `is_sample` (migration `0003`): it holds a portal slot and can be edited, archived or duplicated like any other. The one difference is that it gives way: when a new project is created on a plan with no free slot, live samples are archived first, so on Free the sample never blocks the first real project. An agency has one live sample at a time, and duplicating or restoring never archives a sample.

## User guide and support menu

Every dashboard screen has three ways to get help, in all four languages:

- **Menu.** On screens 1280px and wider the dashboard has a left sidebar: Projects, Settings, Plan and billing, then a divider and a support area with **User guide** (`/dashboard/guide`), **Contact us** and one small line of links to the terms, privacy policy and refund policy. On narrower screens the same menu is a row under the header and the legal links sit below the page.
- **Contact us** opens a dialog with the support address (`SUPPORT_EMAIL` in `src/lib/support.ts`), a copy button and a button that opens the mail app. Nothing is sent from the app itself.
- **"?" in the header** opens a panel with three tips for the screen you are on (project list, new project, project page, settings, billing, guide) and a link to the full guide. Which tips appear is decided from the path by `helpContext()`.

The guide page has four parts: three terms (portal link, milestone, feedback request), a four-step checklist whose buttons jump to the right screen (steps 3 and 4 open the newest open project at its milestones and portal-link sections, or the new-project form when there is none), a preview of what the client sees, and five questions with a contact button. Its answers quote the product's own numbers: upload limits come from `src/lib/storage.ts` and portal limits from `src/lib/plans.ts`. Two answers describe what the product does not have: clients have no login or password (the link is the key), and there is no team-member invitation yet.

## Billing webhook

`POST /api/webhooks/billing` accepts events from Stripe, Polar and Creem. The provider comes from `?provider=stripe|polar|creem` or is inferred from the signature header. A provider is rejected with 503 until its webhook secret is configured.

| Provider | Signature | Plan comes from |
| --- | --- | --- |
| Stripe | `Stripe-Signature` (`t=…,v1=…`, HMAC-SHA256 over `t.body`, 5 minute tolerance) | `STRIPE_PRICE_PRO` / `STRIPE_PRICE_AGENCY` matched against the subscription's price |
| Polar | Standard Webhooks (`webhook-id`, `webhook-timestamp`, `webhook-signature`); both the current and the legacy key derivation are tried | `POLAR_PRODUCT_PRO` / `POLAR_PRODUCT_AGENCY` |
| Creem | `creem-signature` (hex HMAC-SHA256 of the raw body) | `CREEM_PRODUCT_PRO` / `CREEM_PRODUCT_AGENCY` |

How an event finds its agency: our agency id is echoed back by the provider, in the place each one uses (table below). The first event stores the provider's customer and subscription ids on the agency, so later events that carry no metadata are matched by those.

How an event finds its plan: by the product (Stripe: price) that was bought, matched against the configured ids. `metadata.plan_tier` (`pro` or `agency`) is used only when no product id at all is configured for that provider. **Configure the product ids in production**: on a Creem payment link the metadata is part of a URL the buyer can edit, so without them a buyer could pay for Pro and claim Agency. With them set, an event for any other product changes no plan.

An active or trialing subscription sets `plan_tier`; a deleted, revoked or expired one returns the agency to Free. Each delivery is claimed by inserting its `(provider, event id)` row into `billing_events` before anything else happens. The unique index lets one insert win, so a retried delivery, or the same delivery arriving twice at once, is applied once and the rest are answered `{"status":"duplicate"}`. If applying the event fails, the claim is removed so the provider's retry is processed.

Paying agencies see a "Manage or cancel subscription" button on `/dashboard/billing` when `BILLING_PORTAL_URL` (or the per-plan `BILLING_PORTAL_URL_PRO` / `BILLING_PORTAL_URL_AGENCY`) points at the provider's hosted customer portal; without it the page tells them to use the link in the provider's receipt email. The app does not cancel subscriptions itself: the plan changes when the provider's webhook arrives.

Upgrade buttons on `/dashboard/billing` link to `CHECKOUT_URL_PRO` and `CHECKOUT_URL_AGENCY`, the provider's hosted payment links, with the agency attached the way that provider returns it to the webhook (`src/lib/billing/checkout.ts`):

| Provider | Link | Parameters added | Read back from the webhook as |
| --- | --- | --- | --- |
| Creem | Product payment link (`https://www.creem.io/payment/prod_…`) | `metadata[agency_id]`, `metadata[plan_tier]` | `object.metadata.agency_id` on `checkout.completed` and on the subscription events (Creem copies checkout metadata to the subscription) |
| Polar | Checkout link (`https://buy.polar.sh/polar_cl_…`) | `reference_id`, `customer_email` | `data.metadata.reference_id` on `subscription.*`; also accepted: `metadata.agency_id`, `metadata.referenceId`, `customer.external_id`, `external_customer_id` |
| Stripe | Payment Link (`https://buy.stripe.com/…`) | `client_reference_id`, `prefilled_email` | `client_reference_id` on `checkout.session.completed` |

The provider is `BILLING_PROVIDER` (`creem`, `polar` or `stripe`) when set. Otherwise it is inferred from the link's host, then from the only provider that has a webhook secret configured, and defaults to Stripe. Set `BILLING_PROVIDER` if you use a custom checkout domain. Creem documents no parameter for prefilling the email on a payment link, so none is sent; a Polar link cannot carry `plan_tier`, so Polar needs `POLAR_PRODUCT_PRO` / `POLAR_PRODUCT_AGENCY`.

The pricing cards on the landing page link to `/signup` (Free), `/signup?plan=pro` and `/signup?plan=agency`. The plan travels through the signup or login form, and through a social login, to `/dashboard/billing?plan=…`, where that plan's checkout button is shown first. Only `pro` and `agency` are accepted; anything else is ignored. Under the cards a line names the payment provider (taken from the checkout links, Creem when none is set) and says it accepts credit cards and Apple Pay: check that this is true for your provider account before going live, and edit `pricing.payment` in `locales/*.json` if not.

For Creem the full set is: `CHECKOUT_URL_PRO`, `CHECKOUT_URL_AGENCY`, `CREEM_WEBHOOK_SECRET`, `CREEM_PRODUCT_PRO`, `CREEM_PRODUCT_AGENCY`, and `BILLING_PORTAL_URL=https://creem.io/my-orders/login` (Creem's customer portal login, where a customer signs in with the email they paid with). Register `https://<your domain>/api/webhooks/billing` as the webhook URL in the Creem dashboard.

**Before going live:** the signature checks follow each provider's documentation and are tested against signatures generated in this repo. They have not been run against live provider traffic. Send a test event from each provider's dashboard and confirm it is accepted.

Send yourself a local Stripe-style event (this one names the plan through `metadata.plan_tier`, so it only upgrades while `STRIPE_PRICE_PRO` / `STRIPE_PRICE_AGENCY` are unset):

```bash
node -e '
const crypto = require("crypto");
const body = JSON.stringify({ id: "evt_local_1", type: "customer.subscription.updated",
  data: { object: { id: "sub_1", customer: "cus_1", status: "active",
    metadata: { agency_id: process.argv[1], plan_tier: "pro" }, items: { data: [] } } } });
const t = Math.floor(Date.now() / 1000);
const v1 = crypto.createHmac("sha256", process.env.STRIPE_WEBHOOK_SECRET).update(t + "." + body).digest("hex");
fetch("http://localhost:3000/api/webhooks/billing", { method: "POST", body,
  headers: { "stripe-signature": `t=${t},v1=${v1}` } }).then(r => r.text()).then(console.log);
' <agency-id>
```

## Security notes

- **Portal links** carry a 256-bit random token. The token is checked on every page load, form submission and file download, so revoking, reissuing or expiring a link takes effect on the next request. Portal pages send `Referrer-Policy: no-referrer` and `X-Robots-Tag: noindex`.
- **Tokens are stored as issued**, not hashed, so the dashboard can show the link again. Anyone with read access to the database can open portals.
- **Tenant isolation**: every dashboard query and mutation is scoped to the signed-in user's agency; every portal mutation is scoped to the project the token resolves to.
- **Uploads** are limited to 10 MB per file, 3 files per checklist item (a new upload replaces the oldest, in the table and in storage), and 50 files or 200 MB per project, after which uploads are refused. They are stored under a server-generated key (`<project id>/<uuid>`, on disk or in a private bucket), and always served through the app as `application/octet-stream` attachments. The bucket is never exposed directly.
- **Links typed by the agency** (deliverables, payment pages, logo) must be `http(s)`.
- **Social login** honours a callback only when its `state` matches the HttpOnly cookie set when the login started, attaches a provider identity only to an email the provider reports as verified, and never builds the redirect URI from request headers. See "Social login" for what linking does to an existing password.
- **Sessions** are random tokens in an HttpOnly cookie; only their SHA-256 hash is stored. The cookie is marked Secure in production unless `APP_URL` is `http://`.
- **`APP_URL` must be your `https://` origin in production.** Portal links are built from it and from nothing else: the `Host` and `X-Forwarded-Host` headers are set by the sender, so they are never used for links in production. Without `APP_URL` the server does not start, and `getBaseUrl()` throws rather than fall back to a header.
- **Response headers** (`next.config.ts`): `Strict-Transport-Security: max-age=63072000; includeSubDomains`, `Content-Security-Policy: frame-ancestors 'none'; object-src 'none'; base-uri 'self'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` on every route; `Referrer-Policy: no-referrer` and `X-Robots-Tag: noindex, nofollow` on `/p/*` and `/api/*`. The CSP does not restrict scripts or styles. `includeSubDomains` applies HSTS to every subdomain of the host you serve from; drop it in `next.config.ts` if some of them are http-only.
- **Login and signup are throttled** with fixed-window counters in the `rate_limits` table, so the limit holds across instances: 10 login attempts per email and 30 per address every 15 minutes (a successful login clears the email's counter), and 5 signups per address per hour. Over the limit the form answers "Too many attempts".
  - The address is the first entry of `X-Forwarded-For`. Deploy behind a proxy or platform that sets that header itself (Vercel, Cloudflare, nginx with `proxy_set_header X-Forwarded-For $remote_addr`); if clients can reach the app directly and send their own header, the per-address limits can be sidestepped and only the per-email limit holds.
  - The per-email limit means someone who knows an admin's email can keep that login locked by failing on purpose. There is no CAPTCHA or email-based unlock.
- **The billing webhook** rejects bodies over 1 MB with `413 {"error":"payload_too_large"}` before verifying anything, checking the declared `Content-Length` first and the bytes actually read second.

## Deploying

The app needs a Node.js runtime, a database, and somewhere to keep uploaded files.

**A Node server with a disk** (VPS, Fly.io, Railway, Render): keep the defaults (`STORAGE_DRIVER=local`). Point `DATABASE_URL` and `UPLOAD_DIR` at a persistent volume, run `npm run db:migrate`, then `npm run build && npm start`.

**Serverless Node (for example Vercel) with Turso**: set `DATABASE_URL` (`libsql://…`; the driver follows from it) and `DATABASE_AUTH_TOKEN`, and run `npm run db:migrate` against the production database from CI or your machine. `STORAGE_DRIVER=s3` is required here: a serverless filesystem is discarded between requests, so files written by the local driver are lost. Create a private bucket (AWS S3 or Cloudflare R2) and set `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, plus `S3_ENDPOINT` for R2.

Uploads travel through a server action, so the host's request-body limit applies before the app's 10 MB limit does. Vercel Functions cap request bodies at 4.5 MB; larger files are rejected by the platform there.

**Cloudflare Workers with D1: experimental, not deployable from this repository as is.** The D1 driver (`createD1Db()` in `src/db/index.ts`) is written but has never been run, and the deployment setup is not included: there is no `wrangler.jsonc`, no `open-next.config.ts`, and `@opennextjs/cloudflare` is not a dependency. Treat the following as a starting point, not a tested recipe:

- Add `@opennextjs/cloudflare` and its config, and a `wrangler.jsonc` with a `d1_databases` entry (`"binding": "DB"`, `"migrations_dir": "drizzle"`). The driver reads the binding from the global that this adapter sets per request (`Symbol.for("__cloudflare-context__")`), so it works with no other adapter.
- Set `DB_DRIVER=d1`, apply the SQL in `drizzle/` with `npx wrangler d1 migrations apply <database-name> --remote`, and use `STORAGE_DRIVER=s3` pointed at R2.
- Unverified on Workers: Cache Components (if the adapter does not support it, set `cacheComponents: false` in `next.config.ts`; the app does not use `use cache`), the `scrypt` password hashing under `nodejs_compat`, the AWS SDK, and the startup check in `instrumentation.ts`.

If you need Cloudflare today, the tested route is any Node host with Turso and R2 (through `STORAGE_DRIVER=s3`).

In every case `APP_URL` must be set to the public `https://` origin. A production server does not start without it.

### Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `APP_URL` | Production | Public `https://` origin. Portal links are built from it; `http://` turns off Secure cookies. The server does not start in production without it |
| `DB_DRIVER` | No | Normally unset (inferred from `DATABASE_URL`). `better-sqlite3`, `libsql` or `d1` to force one |
| `DATABASE_URL` | No | `file:` path or `libsql://` URL. Default `file:./.data/clientport.db` |
| `DATABASE_AUTH_TOKEN` | Remote libSQL | Turso auth token |
| `D1_BINDING` | No | D1 binding name for the experimental `d1` driver. Default `DB` |
| `STORAGE_DRIVER` | Serverless | `local` (default) or `s3`. Use `s3` wherever the filesystem does not persist |
| `UPLOAD_DIR` | No | `local` driver: where uploads are written. Default `./.data/uploads` |
| `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | `s3` driver | Bucket and credentials. The app fails with the missing names if any is unset |
| `S3_ENDPOINT` | R2, MinIO | Custom endpoint, e.g. `https://<account-id>.r2.cloudflarestorage.com`. Empty for AWS |
| `S3_REGION` | No | Default `auto` (R2). For AWS, the bucket's region |
| `S3_FORCE_PATH_STYLE` | No | `true` for stores without per-bucket hostnames (MinIO) |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_AGENCY_NAME` | For `db:seed` | Admin account created by the seed script |
| `ALLOW_SIGNUP` | No | `false` closes public signup; accounts then come from `npm run db:seed`. Default open |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | For Google login | OAuth client of type Web application. Both, plus `APP_URL`, or the button stays hidden |
| `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` | For Microsoft login | Application (client) ID and a client secret value. Both, plus `APP_URL`, or the button stays hidden |
| `MICROSOFT_TENANT_ID` | No | `common` (default), `organizations`, `consumers`, or a tenant id or domain |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | For GitHub login | OAuth App credentials. Both, plus `APP_URL`, or the button stays hidden |
| `KAKAO_CLIENT_ID`, `KAKAO_CLIENT_SECRET` | For Kakao login | REST API key and client secret. Both, plus `APP_URL`, or the button stays hidden |
| `CHECKOUT_URL_PRO`, `CHECKOUT_URL_AGENCY` | For upgrades | Hosted payment links behind the Upgrade buttons |
| `BILLING_PROVIDER` | No | `creem`, `polar` or `stripe`: which parameters are added to the payment links. Inferred from the link's host when unset |
| `BILLING_PORTAL_URL`, `BILLING_PORTAL_URL_PRO`, `BILLING_PORTAL_URL_AGENCY` | No | Provider-hosted page where a paying agency manages or cancels its subscription. Per-plan value wins |
| `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO`, `STRIPE_PRICE_AGENCY` | For Stripe | Webhook signing secret and price ids |
| `POLAR_WEBHOOK_SECRET`, `POLAR_PRODUCT_PRO`, `POLAR_PRODUCT_AGENCY` | For Polar | Webhook secret and product ids |
| `CREEM_WEBHOOK_SECRET`, `CREEM_PRODUCT_PRO`, `CREEM_PRODUCT_AGENCY` | For Creem | Webhook secret and product ids |

Real keys go in `.env.local` or your host's secret store. `.env.example` is the only env file committed.

## Project layout

```
drizzle/                 SQL migrations
scripts/                 migrate, seed, E2E database reset
src/app/                 routes: landing, (auth), (legal), dashboard, p/[token], api
locales/                 en.json, ko.json, ja.json, es.json: the interface text
src/components/          shared UI (forms, progress track, language menu and context, footer)
src/db/                  schema, driver selection, migrations runner
src/lib/                 plans, progress, portal links, templates, validation, i18n, billing, legal
src/lib/services/        database operations: accounts, projects, portal, billing
src/proxy.ts             redirects signed-out visitors away from /dashboard
tests/unit, tests/e2e    Vitest and Playwright
.github/workflows/       CI
```

## Limitations

- File storage is the local disk or an S3-compatible bucket (`src/lib/storage.ts`). The S3 driver is tested with the real AWS SDK against a local stub server, not against AWS or R2 themselves; upload a file once after deploying. Files are proxied through the app in both directions (no presigned URLs), so the host's request-body limit caps upload size.
- Upload limits are fixed constants in `src/lib/storage.ts` (10 MB per file, 3 files per item, 50 files and 200 MB per project), not per-plan settings. There is no virus scanning and no file-type allowlist; files are only ever served back as downloads. Two uploads arriving at the same instant can each pass the project check, so the ceilings can be overshot by one request's worth.
- Cloudflare D1 is experimental: the driver is implemented but has never been run, and no Workers deployment files are included (see Deploying).
- The webhook signature checks have not been exercised against the real providers (see above).
- No email is sent: the agency copies the portal link and shares it. There is no email verification and no password reset for email accounts; a lost password means signing in with a social provider under the same address (when enabled), or a new hash written to the `users` table by hand.
- Signup is open to anyone unless `ALLOW_SIGNUP=false`, and is protected only by the per-address rate limit. There is no CAPTCHA (Turnstile or similar) and no invite flow; with signup closed, run `npm run db:seed` with a new `SEED_ADMIN_EMAIL` for each account.
- Portal links are not rate limited. The token is 256 bits, so guessing is not the concern; request volume from someone who holds a link is bounded only by the upload ceilings.
- Template text is written into a project in the language the agency was using when it created the project; the portal's language menu translates the interface, not that content.
- The agency logo is a URL to an image hosted elsewhere, not an upload.
