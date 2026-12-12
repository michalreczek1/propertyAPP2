# PropertyApp2

Private rental property management app.

## Browser application

The server assembles the classic script at startup from the ordered list in [src/browser-script.js](src/browser-script.js). Each view lives in [src/browser](src/browser). Shared declarations live in core, forms and navigation. The sections share a single scope. Keep initialization last, register new views in navigation and restart the Node server after editing browser scripts. No generated bundle is committed.

The authenticated HTML page references a content-versioned `/app.js`. The server prepares gzip and plain responses once, varies on Accept-Encoding and only enables immutable caching for the matching version. The navigation counters come from `/api/dashboard/badges` and use the same owner scope and overdue rules as the lists.

Run `npm run test:ci` for sequential checks, including backup rotation, account isolation and Playwright. [Deployment and recovery](DEPLOY-PROXMOX.md) describes the local retention limits.

## Core workflows

- Bank reconciliation imports CSV statements, skips duplicates, scores payment matches and requires confirmation before updating a payment. Confirmed matches can be undone.
- Contract workflow covers draft, document collection, signature, activation, ending and archive stages. Document versions, approval/signature state and expiry dates are tracked separately.
- The owner statement summarizes 12 months of collection, revenue, costs, tax, net result, property performance and operational risks.
- Guarded automations create an approval queue from deterministic signals. Financial actions always require explicit confirmation and every mutation is included in the audit log.

Bank CSV files must contain a date and amount column. Recognized optional columns include title/description, counterparty, account and currency. Polish and English column names, semicolon/comma/tab separators and common Polish date/amount formats are supported.

This repository intentionally excludes business data, imported spreadsheets,
server credentials, deployment notes, local plans, generated files, and uploaded
documents. Keep operational/infrastructure documentation outside git or in an
ignored private note.

## User accounts

New regular accounts with no rental data are guided through a first setup wizard:
property, unit/room, tenant, contract and the first month's payment schedule.
Tenant, contract and payment steps can be skipped. Completed steps are saved per
account; use Account → Setup wizard (Konto → Kreator konfiguracji) to resume later.
Existing accounts with data keep their usual dashboard. The wizard uses the same
permissions and save rules as the regular forms. Generated payments start as pending.

An administrator can create users in the app. Self-registration is available when
`APP_REGISTRATION_ENABLED=1` is set on the server together with `RESEND_API_KEY`,
`RESEND_FROM_EMAIL`, `TURNSTILE_SITE_KEY`, and `TURNSTILE_SECRET_KEY`. It is disabled by
default. New accounts receive the regular `user` role. The registration form asks for a
name, login, email and password of at least 12 characters. A six-digit code sent through
Resend confirms the email and activates the account automatically. The code expires after
10 minutes, allows five attempts, and may be resent after one minute. Cloudflare Turnstile
is checked on the server for registration and code requests. Password recovery uses the
same email service and invalidates existing sessions after the password changes.

The [user data access audit](docs/USER-DATA-ACCESS-AUDIT.md) describes the ownership
rules and remaining limitations. The current administrator role can see all users' data.
Regular accounts cannot use the server SMSPlanet or Groq credentials. Account deletion
and invitation workflows are not available yet. The original environment based admin
account has no email address and cannot use self-service password recovery.

Regular users who want SMS must [register with SMSPlanet](https://panel.smsplanet.pl/register),
fund their SMSPlanet account, and generate a Bearer API token in the
[SMSPlanet API panel](https://panel.smsplanet.pl/s/api). In PropertyApp, open Settings →
SMS notifications, save the token, choose the sender, and send a test SMS. The token is
encrypted in the database using `APP_SESSION_SECRET` and never returned by the API.
Keep that secret stable and include it in recovery backups; rotating it requires users
to add their SMS tokens again. Automated scheduled SMS currently runs only for the
server owner account; regular users can trigger a scan manually.

## Development

The public dashboard image is captured from the real UI with a fresh, isolated database
containing only synthetic properties, tenants, payments, and expenses. Regenerate it with
`node scripts/generate-landing-dashboard.js`, then review the screenshot before committing.

```bash
npm install
npm run migrate
npm run dev
```

## Payment history and reporting

Payments are charges for a rental period. Book a receipt with its amount and actual
receipt date using the `+` action. Each receipt adds to the balance and has an immutable
entry. Closing a month saves an immutable report version with its figures and
calculation parameters. Later changes are shown as pending corrections; saving a
correction requires a reason and keeps every earlier version available, including
version-specific PDF exports. The assistant's
"mark as paid" action confirms full settlement and adds only the remaining amount,
preserving earlier receipts and any overpayment.

Reports show both settlement by charge period and cash received by receipt date.
CSV exports use the same balances and statuses; a separate receipts CSV includes
receipt dates and charge periods. Late fees remain separately settled.

Migration preserves existing `total_paid` as a legacy opening entry with the recorded
date, when present. It cannot reconstruct earlier individual receipts or money already
overwritten before migration. Unknown dates remain explicitly unknown and are excluded
from dated cash totals. Tenant names are captured on charges; generated charges also
retain the contract ID. Contract turnover has a preview with separate, daily prorated
charges. Whole-account erasure remains an explicit administrator operation.

Generation never falls back to unit defaults without a matching contract. Uncontracted
assignments are listed for manual review. Start dates govern the start of occupancy and charging;
future signed contracts do not occupy units early, and invalid date ranges are rejected.
A nominal contract end date never ends an assigned tenancy: an active tenancy continues
indefinitely until the manager explicitly ends it. Original document dates and signed terms
remain in history. Calendar reconciliation never detaches a tenant or reactivates an inactive one.
Properties and units with history must be archived rather than deleted. Their contracts,
receipts, reports and documents remain linked; archived units are excluded from new charges.

Old close markers did not store report parameters. Their migration baseline is explicitly
labelled as using data and parameters known on the migration date; unknown earlier
settings cannot be reconstructed. Whole-account erasure also removes report versions
containing the erased account's data.

## Checks

```bash
npm run smoke
npm run test:finance
npm run test:payment-history
npm run test:audit-round-two
npm run test:auth
npm run test:rental-model
npm run test:ui
```
