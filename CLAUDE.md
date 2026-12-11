# CLAUDE.md: Bâb handover

The owner (J) writes in Spanish; reply to J in Spanish. Everything public in this repository (code,
comments, docs, commits, PRs, release notes) is in English; the interface stays bilingual. Bâb is a
**web**, not an app: never call it an app.

**Abzu Studio web rules**: [docs/web-rules.md](docs/web-rules.md) govern every change (minimum weight,
nothing hardcoded, every change removes what it replaces, glass only on controls, CI, weekly releases, pull requests titled `area: what changes` with one
label and merged with rebase by whoever opened them, commits authored by `abzu-studio`).
Public repository under the AGPL-3.0: never write operational or customer data here.

## What it is

Abzu Studio's ticketing web. Admin issues tickets from purchase receipts and assigns them to a person
and an event (date and time) from `/admin`. At the door, tickets are redeemed from the **Dashboard**
(«Panel de control» in Spanish) at `/panel` (also `/dashboard`). Each person opens their link
`/t/<link>`, types their 4-digit PIN and sees only their tickets; redemption shows up live (polling
every 3 s).

- Name: «bâb», Akkadian for "door" (Babylon = Bāb-ili). It follows Adê's system (Mesopotamian root,
  gold circumflex as the pilot light).
- Codes `BB-XXXX-XXXX` without ambiguous characters; an increasing serial number (Nº) never reused.
- PIN: salted scrypt locally and argon2id in production; 5 failures lock the link for 15 minutes.
  "New link" invalidates the old one.
- A ticket is redeemed only once (409 if repeated); "Undo" makes it valid again.
- Each Abzu Studio customer works in their own workspace (see "Workspaces, sharing, passing and templates").
- Admin-side accounts, as in Adê: roles `admin` (everything, accounts included), `editor` (everything
  but accounts) and `puerta` (door: redeem only; never sees personal links). There is always at least
  one admin. Temporary passwords of 18 characters in groups of 6; nobody gives themselves a temporary
  password (that once locked the owner out of Adê). With no accounts, `/admin` asks to create the first
  one with the one-time setup code (locally, only when started with `BAB_SETUP_CODE`).
- Redeeming: by code or with the camera (jsQR reads every frame; needs https or localhost), on the
  Dashboard, with sound and vibration.
- The person taps a ticket and its large QR opens, keeping the ticket's background and palette (never
  white; light dots on black, which jsQR reads with `attemptBoth`). If it is redeemed while open, the
  dots fall and the stamp appears live.
- Tickets → "Full screen": a live activity wall (redeemed / total per event, bars, latest redemptions
  with Nº, name, event and time).
- Spanish and English (`src/web/i18n.ts`): strings live next to the code as `L('es', 'en')`. The
  language follows the device until someone picks ES/EN (remembered in that browser). The server
  answers in Spanish; in English, `api.ts` translates its errors by code (`EN_ERR`).
- The gate (`Gate.tsx`) is a ticket of its own: a black dot plate where the mark lights up dot by dot
  and the pilot last, with the form or the PIN keypad as the stub. On entry the stub tears off with
  its sound; then tickets are dealt one by one and the admin sections unfold down the strip, numbers
  counting up.
- No section may scroll sideways. The ticket list is not a table: each ticket is a stub row whose
  fields rearrange by width (container queries).

## Only the essentials

Each screen shows only the information its user needs, and the rest is never sent.

**The Dashboard works on its own**: once admin has created events, people and tickets, the door gets
through the night without anyone opening `/admin`.
- "Auto" event by default: follows the clock (today's event closest to now, otherwise the next one)
  and rechecks every 30 s, so a dashboard open all night moves to the next event by itself. One can be pinned.
- Event counter and a clear notice if the connection drops.
- Three tabs:
  - **Redeem**: camera on by default, with a torch button if the phone has a flash, a large answer,
    manual code and the latest redemptions with "Undo".
  - **List**: guests by person, those still missing first. Each Nº redeems on tap, and "All · n" lets
    a group in at once (`/api/admin/redeem-many`).
  - **Activity**: bars per event, latest redemptions and how many each door has let in.
- Several doors at once: each redemption records which account made it (`redeemedBy`), and "Already
  redeemed" says when and at which door.
- A ticket for another event is not redeemed: "Other event".

The `puerta` account only gets names, Nº, codes, events and redemption state from the server
(`doorView`). It never gets receipts, backgrounds, links, PINs or accounts, and opening `/admin` sends
it to the dashboard. Receipts, backgrounds, issuing, people, links and accounts live in `/admin`.
Before adding anything to a screen, ask whether its user needs it at that moment.

## Polish

Nothing looks generic:
- Notices: a die-cut black plate strip with a pilot (gold on success, raspberry otherwise).
- Delete keys: when armed they show a fuse that burns down in 3 s.
- Empty: the outline of a die-cut ticket with a dotted 0.
- Numbers flip like a departures board when they change.
- Dashboard tabs: the next one comes in from the side of the tab that was pressed.
- Admin does not redeem (that is the dashboard's job); its preview opens the large QR like the person.
- Admin's activity wall is the dashboard's.
- The person can sign out.
- Bâb can be added to the home screen (manifest and icons) so the door opens it without browser chrome.

## Architecture

- `src/core`: pure rules (`rules.ts`) and types. Tested by `tests/rules.test.ts`.
- `src/server/main.ts`: Node server **for local use only**. One `bab.json` file, queued atomic
  writes, in-memory sessions, HttpOnly cookies, POSTs require `X-Bab: 1`.
- `src/web`: React 19 + Vite. `Admin.tsx`, `Person.tsx`, `Ticket.tsx`, `art.ts` (backgrounds).
- `php/`: production (the hosting does not run Node). `api.php` + `bab.php` serve the same API on
  MySQL. Every write is a transaction that locks `meta.rev` and bumps it. PINs and passwords with
  `password_hash` (argon2id). Sessions in the `sessions` table (only the id's hash). Over 30 failures
  per IP in 15 min → wait. `install.php` (CLI only) saves the connection in `~/bab-data/mysql.php`,
  rotates the database password to one only the server knows, creates the tables and leaves a one-time
  setup code in `~/bab-data/setup.code`, which `/admin` asks for to create the first account and then
  deletes. `backup.php` (CLI only, cron) dumps the database to `~/bab-backups`.
- `scripts/api-check.mjs`: the same API checks against any empty server (local Node or local PHP +
  MySQL). Never against production.
- Publishing: `npm run release` builds and pushes `dist/` + `php/` to the `release` branch
  (`BAB_RELEASE_REMOTE`, a private repository when the build carries customer identities); the hosting
  clones it into its web folder. Always get J's explicit OK before deploying.
- Source link (`SourceLink` in `brand.tsx`): AGPL-3.0 section 13; URL from package.json
  `repository` or `BAB_SOURCE_URL`.

## Operations

The operational data of Abzu Studio's instance (hosting, accounts, database, IP, cron, deploys,
backups, monitoring) **never goes in this public repository**: it lives in the project's private notes.
Summary without sensitive data:
- Production on PHP 8.3 + MySQL hosting. `npm run release` leaves `dist/` + `php/` on the `release`
  branch, which the hosting clones into its web folder; `RELEASE` says which commit is served. A deploy
  never touches the data folder (`~/bab-data`) or the backups.
- Daily backup with `backup.php` (30 days); restore with `gunzip -c file | mysql db`.
- Always get J's explicit OK before deploying to production.

## If the server goes down

So that an event night does not depend on the server:
- `src/sw.js` (service worker; `vite.config.ts` gives it each build's file list): the page opens even
  if the server does not answer, falling back to the saved copy after 4 s. Never touches `/api/`.
- `src/web/offline.ts`: the Dashboard keeps on the device what the door already sees (names, Nº,
  codes, events, redemptions). Without the server (no network, over 4–8 s, or 5xx/52x) it redeems
  against that copy and queues redemptions; when back, it uploads them with `/api/admin/redeem-sync`,
  each with its time (at most 3 days back). If another door had redeemed it first, the other wins and
  the dashboard shows it. "Sign out" waits for the queue to empty and then deletes the copy.
- The person keeps their own tickets on their phone after entering the PIN, so their QR opens without
  the server. "Sign out", a new link or an expired session deletes them.
- `/api/health` answers `{"ok":true}` only if the database answers; an external monitor watches it.
- Before each event: open the Dashboard on every door device while online, so it saves the list.

## Hardening (door, admin, person)

Sharing a photo or screenshot of the QR is not a concern (a ticket still redeems once); do not propose
rotating QRs.
- Door: screen kept on with the camera (Wake Lock), a full-screen flash and a distinct vibration per
  answer (`BUZZ` in `redeem.ts`), "Check" (opens on its own once per night), low battery in the header,
  accent-insensitive search tolerating one typo (`door-rules.ts`), redeem by Nº, pick who in a group,
  "Undo · n", "Let in anyway" if the event accepts other events' tickets (`allowOther`). The night lasts
  until 06:00 (`nightOf`), and Auto picks tonight's event.
- Door copy v2: only PBKDF2 fingerprints of the codes with a per-device salt, never the codes; the
  queue goes by Nº (`redeem-sync` accepts `{serial}` or `{code}`).
- "Prepare door" (admin → Doors): a one-time `XXXX-XXXX` code, 15 min, shown as a QR to
  `/panel#par=…`; opens a 16 h session named after that door (`redeemedBy`). Admin sees open doors and
  closes them.
- Admin: "Void"/"Reactivate" (a voided ticket never gets in, not even offline), repeated-receipt
  warning, capacity and place per event, "Send" link and PIN in two messages (share sheet), Report
  with CSV, Log (`log` table, last 2000) and "Download backup" with a reminder after a week. Warning
  if there is only one admin.
- Person: a notice inside Instagram/Facebook/TikTok to open in Safari/Chrome, PIN with attempts left,
  tonight's tickets first and the QR opening only from 3 h before, calendar (.ics) and map, "Time changed".
- Reduced motion: the background is drawn once. Slow phones: `html.quiet` (no decorative motion).

## Workspaces, sharing, passing and templates

- **Workspaces** (`workspaces`): one per Abzu Studio customer; the original data lives in "Abzu
  Studio" (`abzu`). Events, people, tickets, log, templates and accounts carry `ws`; each workspace
  counts its own Nº; codes and usernames stay unique across the whole database.
- Abzu Studio accounts: `ws` null. They see every workspace and pick one in the header (`X-Bab-Ws`
  header, ignored for everyone else). Only they create workspaces, change limits and create "All ·
  Abzu Studio" accounts. Each workspace keeps at least one admin of its own.
- Per-workspace limits: "Access until" (date, last day included), max events, max tickets (voided ones
  count) and pause. Closed (paused or past the date) = its admins and editors can only look (403
  `ws_closed`); its doors and its people's tickets keep working. Limits never bind Abzu Studio.
- A customer's backup is only their workspace, in JSON and without PIN or password hashes; Abzu
  Studio's is the database.
- **Share** (`/s/<link>`): the person gives a link that shows that ticket live, without a PIN; they
  can revoke it.
- **Pass** (`/r/<link>`): a one-time link; whoever opens it enters a name and PIN (or adds it to the
  account open on their phone) and the ticket moves to their name with the same code. Until then it
  stays with the giver, who can cancel. A redeemed or voided ticket cannot be shared or passed; if
  admin reassigns it, it loses its links.
- **Templates** (Messages): per workspace and per kind (link, PIN, share, pass), one default; gaps
  `{nombre} {enlace} {pin} {eventos} {de} {evento} {fecha} {hora} {lugar} {nº}` (or in English). Sending
  a link or PIN opens the message to edit it, with "Save as template". Bâb's own (`base-*`) translate
  themselves.
- **Backgrounds per workspace**: in Workspaces, Abzu Studio picks which backgrounds each customer may
  use (Noche Boricua included) and which one their tickets start with (`bgs`, null = all; `bg`). The
  server rejects a background that is not allowed (400 `bg_off`) when issuing or changing it; tickets
  already issued keep theirs. "Issue" only offers the allowed ones and hides the picker if there is
  only one.
- **Own identity**: a customer's exclusive ticket background, edition and page background. They live
  outside the code, one folder per customer in `identities/<id>/` (format in
  [identities/README.md](identities/README.md)); the public repository only ships the README, and Abzu
  Studio's customers' identities are kept privately. Vite loads them through the `@identities` alias
  (`BAB_IDENTITIES`, default `identities/`; tests use `tests/fixtures/identities`), the Node server
  reads their `identity.json` and PHP reads `dist/identities.json`, written by the build. They never
  enter "all" (`bgs` null = only `BG_PUBLIC`): they reach a workspace only if Abzu Studio ticks them in
  Workspaces → "Own identity" (customers cannot). A ticket with an identity gets its card stock and
  label (class `ed-<id>`). Line art is built carefully (no sloppy SVGs) and every live background must
  stay smooth on a slow phone.
- **Page background per workspace**: `workspaces.theme` (null = Bâb's "Tablero"; `papel` or `umbral`, Bâb's
  other two; otherwise the id of an
  identity with `theme: true`). Only Abzu Studio sets it. `personView`, `shareView`, `passView` and that
  workspace's admin state receive it; the door keeps "Tablero". `src/web/theme.ts` stores it per route
  (so the person's link opens with it before the PIN) and `main.tsx` lazy-loads that identity's
  `Backdrop.tsx`. Shared engine in `src/web/backdrop.ts` (`useBackdrop` + a `Scene`): what is still
  is painted once per size and edition and only slides with the tilt; each frame draws only what
  moves; ~20 fps; a phone that cannot keep up switches to `html.quiet`; still with "Reduce motion".
- **Smoothness**: tickets with an identity keep their scene and still layer and remember the palette
  colour for each tone, so dithering each frame is cheap. Measured with the CPU 6× slower: 0 frames
  over 50 ms in 5 s. Any new live background must follow that pattern.
- **Apple Wallet**: each valid ticket of the person has "Add to Apple Wallet" (iPhone, iPad and Mac
  Safari only, and only if the server has a certificate: `personView.wallet`).
  `GET /api/p/tickets/<code>/wallet` (person session) returns an eventTicket `.pkpass`: QR with the
  code, event, date and time, place, name, Nº, `relevantDate` and expiry at 06:00 the next day;
  redeemed or voided = `voided`. Never carries the PIN, link or receipt. Logic in `src/core/wallet.ts`
  (Node) and `php/wallet.php` (production, `openssl_cms_sign`); own uncompressed zip. Colours and
  images per look (Bâb black and gold; each identity brings its own in `identity.json` and `wallet/`);
  images come from `scripts/wallet-art.mjs`. Certificate outside the repository in `~/bab-data/wallet/`:
  `wallet.php` (`passTypeId`, `teamId`, `password`), `pass.p12` (or `pass.pem` + `pass.key`) and
  `wwdr.cer` (or `.pem`). Locally: `BAB_WALLET=<folder>` with `wallet.json` + `pass.pem` + `pass.key` +
  `wwdr.pem`. `api-check` with `WALLET=1 WALLET_CA=<root>` verifies the signature. Phase 2: update the
  pass by itself (PassKit web service + APNs push) when redeemed or when the time changes.
- MySQL: `BAB_SCHEMA` 6 (6: `workspaces.theme`; 5: `tickets.live`, default 1, and `workspaces.live`;
  4: `workspaces.bgs` and `bg`, old `meta.serial` counter dropped; 3: `workspaces` and `templates`
  tables, `ws`, `share_token`, `pass_token` columns, Nº unique per workspace). `bab_upgrade()` runs the
  upgrades. `api-check` (213 checks) covers isolation, limits, closing, templates, sharing, passing,
  backgrounds, own identity, live scenes and page backgrounds.
- Admin and the Dashboard load separately (`React.lazy` in `main.tsx`): the person's page never
  downloads the admin or the camera reader. If a chunk is missing after a release, the page reloads once.

## Design

Abzu Studio's "Aparato" style (see Adê): gold `#F2A900`, abzu blue `#2152C8`, Geist, Geist Mono, Doto.
The ticket is a physical ticket: a die-cut stub, Nº in a dot matrix, a dotted QR with the code, and
when redeemed the stub tears off and a «CANJEADO» (redeemed) stamp falls.

No generic text like "Live" (the connection shows in the mark's circumflex: lit and breathing, or
off). The admin sections form a single strip separated by dotted perforations, with die-cut corners
(concave like the ticket's notches), never loose rounded boxes with gaps. Page background (`Holo.tsx`,
dithered WebGL, J 2026-12-11), picked per workspace: "Tablero" (default; the tickets' own LED board, unlit
dots with the abzu water below and a gold crest), "Papel" (security stock: faint guilloché and a holographic
thread) or "Umbral" (bâb is a door: gold light coming in under it); all move with the tilt or the mouse. Sound (`sound.ts`, "Rubber stamp"): the stub tears and
a rubber stamp lands with a dull thump; with the large QR open the dots let go with a tick before the
stamp. A refusal is a low, muted bell.

Liquid glass (only on controls over the live background): the ES/EN and edition switches register
lenses (`useLens` in `src/web/glass.ts`, at most 4 on screen) and `Holo.tsx` paints them in the same
WebGL pass: clear row, the pressed plate tinted with the screen's black, swelling while it travels.
`html.glass` is set only while the background moves; otherwise the switches stay flat.

Large QR (`QrSheet`): the same ticket, large. Each piece (art, Nº, title, fields, perforation, code,
QR, stamp) travels from its exact place on the small ticket with a single spring, and returns the same
way when closing. The QR sits in a window with registration corners and microtext. If redeemed while
open, the dots fall and the stamp lands.

**White** and **black** editions like Adê (`data-ed` on `<html>`): follows the device by default; the
two-swatch switch (admin and the person's page) pins one, remembered in that browser. The ticket
follows the edition: white paper in white, black card in black (`--tk-*` tokens in `styles.css`); the
Nº plate is always a black screen and Noche Boricua is indigo in both.

Backgrounds (picked per ticket): Agua, Marquesina, Lámina (Bâb's own tickets, the first is the
default), Ondas, Noche Boricua, Guilloché, Relieve, Constelación, Laberinto, Gota. All are drawn from
the code, so no two are alike.

**Bâb's own tickets** (`src/web/screens.ts`, J 2026-12-10, the product's commercial default; client
identities are no design basis): one grid of dots per ticket with abzustudio.com's abzu water (gold
only on a thin crest), the Nº and the mark set in Bâb's dot face (`src/web/dots.ts`, lowercase on the
mark's 5×8 matrix, leading zeros unlit) and a round liquid-glass key that opens the big QR (painted in
the art, not shown in the big QR). «Agua»: black LED screen + paper. «Marquesina»: the event's name lit
on the screen like abzustudio.com's hero (title hidden in the body). «Lámina»: big Nº on paper with the
water as halftone. Drawn at 360 logical px ×2; dots batched into one path per tone, the water's fixed
sines cached per grid and only cells whose tone changed are repainted (~9 ms a frame with the CPU 6×
slower, Noche Boricua ~40).

**Noche Boricua** (same name in ES and EN) is a special edition and an **exception**: Puerto Rico
themed with its own palettes, but the art stays Abzu's dithered pixel art (no vector illustration). It
does not count for future Abzu Studio or Enki brand decisions. Each ticket gets, at random and fixed by
its code, one of six scenes (they need not be at night): El Yunque, Viejo San Juan, Parque de Bombas
(on Ponce's Plaza Las Delicias, with the Cathedral behind and the Fountain of the Lions; never on the
beach), La Parguera / bioluminescent bay, El Bohío and El Morro (the sentry box never moves). Code in
`src/web/boricua.ts`: each scene is painted at 320×118 and dithered to 240×88 with Bayer 8×8 and the
scene's own palette (median cut of a reference painting + `PAL_ADD` accents). Rule: within a scene,
`r()` is never called depending on `t`, or the sequence changes between frames and things jump.

**Live scene**: each ticket carries `live` (chosen when issuing, changed on the ticket's row; missing =
yes) and each workspace its default (`workspaces.live`, null = yes). Only backgrounds with motion move
(`canMove` in `art.ts`: Bâb's own tickets and Noche Boricua), at about 12 frames per second and only while the
ticket is on screen. Still with "Reduce motion", `html.quiet` or a hidden page.

## Local development

See the README. If 8788 is busy, use another port, e.g. **8789**:
`npm run seed-demo && npm run build && PORT=8789 BAB_DATA=demo-data npx tsx src/server/main.ts`.
`seed-demo` creates the demo accounts `admin` / `bab-demo-2026` (admin) and `puerta` (temporary password printed).
