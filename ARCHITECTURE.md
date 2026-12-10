# Bâb architecture

Bâb is a ticketing web: admin issues tickets from receipts and assigns them to a person and an event;
each person sees them through their link and a PIN; the door redeems them from the Dashboard.

```
browser (React 19 + Vite)                  server (same API in both)
┌─────────────────────────────┐            ┌──────────────────────────────────┐
│ main.tsx  → Gate (sign-in)  │  /api/...  │ php/api.php + php/bab.php        │
│   Person  /t/<link>         │ ─────────▶ │   production: PHP 8.3 + MySQL    │
│   Admin   /admin  (lazy)    │  JSON,     │ src/server/main.ts               │
│   Door    /panel  (lazy)    │  HttpOnly  │   local: Node, one JSON file     │
│ sw.js · offline.ts          │  cookies   └──────────────────────────────────┘
└─────────────────────────────┘                     ▲
          │                                         │ both apply
          └──────────── src/core/rules.ts ──────────┘ the same rules
```

## Layers

- **`src/core`**: pure rules and types (`BB-XXXX-XXXX` codes, PIN and lockout, single redemption,
  workspaces and limits, templates, Wallet, identities). No UI or I/O. Tested by `tests/rules.test.ts`.
- **`src/server/main.ts`**: Node server for local development. One `bab.json` file, queued atomic
  writes, in-memory sessions.
- **`php/`**: production on hosting without Node. `api.php` routes, `bab.php` stores in MySQL (every
  write is a transaction that locks `meta.rev`), `install.php` installs from the command line,
  `backup.php` dumps the database, `wallet.php` signs Apple Wallet passes.
- **`src/web`**: the interface. `Person.tsx` (person), `Admin.tsx` (admin), `Door.tsx` (door),
  `Ticket.tsx` (the ticket and its large QR), `art.ts`/`boricua.ts` (generative backgrounds),
  `screens.ts`/`dots.ts` (Bâb's own tickets: abzu water, dot face and glass key),
  `backdrop.ts` (shared engine for live backgrounds), `offline.ts` (the door's copy), `i18n.ts`.
- **`identities/`**: customer identities (own ticket art, edition and page background), kept outside
  the public repository and loaded at build time. Format in [identities/README.md](identities/README.md).

## Principles

- **Each screen receives only what it needs**: the door account gets names, serial numbers, codes,
  events and redemptions (`doorView`), never receipts, links, PINs or accounts.
- **Works without the server too**: the service worker opens the page; the door redeems against
  PBKDF2 fingerprints of the codes stored on the device and uploads the queue when it is back
  (`/api/admin/redeem-sync`).
- **Zero idle cost**: PHP per request; the person's polling (3 s) and every animation stop while the
  tab is hidden; a slow phone switches to `html.quiet`.
- **Security**: PINs and passwords with argon2id (scrypt locally), 5 failures lock for 15 min, a
  per-IP limit, HttpOnly + `SameSite` cookies, every POST requires the `X-Bab: 1` header.

## Data

MySQL, tables `meta`, `workspaces`, `events`, `people`, `tickets`, `accounts`, `sessions`, `attempts`,
`templates`, `log` and `pairs`. `bab_upgrade()` upgrades the schema (`meta.schema`) on the first
request after a new version. Each installation's configuration lives outside the web root
(`~/bab-data/`, or `BAB_DATA`).

## Tests

- `npm test`: rules.
- `scripts/api-check.mjs`: over 200 API checks against an empty server; CI runs it against Node and
  against PHP + MySQL (`scripts/php-check.sh`).
- `npm run size-check`: the initial-load budget.

## Releases

Automatic weekly release (`.github/workflows/weekly-release.yml`); see [CHANGELOG.md](CHANGELOG.md).
