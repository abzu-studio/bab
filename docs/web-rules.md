# Abzu Studio web rules

December 2026. These rules apply to every Abzu Studio web (Adê, Bâb and whatever comes next). Each web is
treated as a commercial, public Abzu Studio product, never as personal configuration. Signature:
"Built by Enki"; Abzu Studio is the house.

## Engineering

- **Minimum weight first.** Each screen downloads only what it uses: heavy routes and views with
  `React.lazy`, no libraries for what CSS or 20 lines can do. Budget enforced in CI: initial JS
  ≤ 130 kB gzip and CSS ≤ 40 kB gzip per web; a PR that goes over says why.
- **Stack:** TypeScript + React in the browser, PHP + MySQL on the server (the hosting runs no
  long-lived processes). Rust/WebAssembly only when a specific computation justifies it with
  measurements: in an interface it weighs more and starts slower. Any new stack is justified by
  performance or experience.
- **Zero idle cost.** PHP answers per request and ends; no always-on process. In the browser: no
  polling or animation while the tab is hidden, one shared drawing loop per page that **stops
  completely when nothing moves**, and `requestAnimationFrame` only while something changes. Cron
  jobs only for backups and monitoring.
- **Every change removes what it replaces:** code, dependencies, files, API routes, columns, cron
  jobs. Nothing dead or commented out "just in case". The repository reflects what runs in production.
- **Measured smoothness:** every animation is tested with the CPU slowed down 6×; zero frames over
  50 ms in 5 s. A phone that cannot keep up switches to still mode on its own (`html.quiet`).

## Product

- **Every change is a feature with a product name**, written for any customer ("Own identity",
  "Pass a ticket"), never a tweak for one person.
- **Nothing hardcoded:** no users, domains, IPs, server paths, time zones or customers. They are
  detected (`Intl`, `HTTP_HOST`, `__DIR__`) or live in per-installation configuration outside the
  repository (`~/<web>-data/`). Customer brands live outside the public repository.
- **One command from a clean install to a working web:** `npm run demo` locally; `php install.php`
  on the hosting (creates the tables, rotates the password, leaves the one-time setup code).
- **Every companion client ships in the same PR:** if the ticket changes, the Wallet pass, the large
  QR, the offline copy and the door view change with it. Spanish and English in the same PR.
- **Only the essentials:** each screen shows and receives only what its user needs.

## Design: Aparato with glass

One design language across every web, with shared tokens (colour, type, spacing, radius, motion) in
a single file that all of them use. It stays **Aparato**: flat black modules, a dot-matrix screen,
Doto/Geist/Geist Mono, gold `#F2A900` as the pilot light, white and black editions. What is new is
**glass**, inspired by (never copied from) Liquid Glass (liquidglass.onemorethink.dev). How it fits
the flat black: glass is **not a texture** or a decorative gradient; it is a transparent lens that
exists only on **controls**, and what it bends is what is already behind it (the live backgrounds:
Bâb's page backgrounds, Noche Boricua, customer identities). Panels, the black screen and the ticket stay flat.

- **Glass only on controls.** Buttons, tabs, switches, sliders, the travelling pilot light. Panels,
  strips and tickets are flat on their token background. Never a whole glass panel.
- **One verb per control, never repeated:** press (key), travel (tabs: the selection crosses as a
  lens that bends the labels and settles flat), flip (switch: the knob swells into a lens as it
  crosses), slide (the thumb is a pill at rest and a wide lens while held), drag (slide to confirm,
  springs back if released early), sprout (delete splits off as a drop and melts back when cleared),
  grow (menus and popovers come out of their own button with a neck that stretches and snaps, and
  close with the same gesture in reverse), arrive (notices: the page tilts toward where it will
  appear and a ripple comes out). Pick a control by its verb.
- **Two materials:** *clear* (bends and frosts what is behind) when there is something to bend;
  *tinted* (takes the token colour: Aparato black, gold for the main action) on a flat background.
  Clear glass on a flat background looks like a grey pill: not allowed.
- **One gold action per screen**, the one that justifies the screen.
- **Row heights:** 32, 40 or 48 px; everything in a row has the same height, by size, never by
  scaling. Glass controls 8 px apart or more (closer, they melt together) or joined in a group that
  shares one lens.
- **Icons for actions, words for choices**, with `aria-label` on every icon-only control.
- **One engine:** one WebGL2 context per page draws all the glass, stops when nothing moves and is
  shared with `backdrop.ts`. Without WebGL2, with "Reduce motion" or with `html.quiet`: the same
  control in flat CSS, never an empty box. The canvas is `aria-hidden`.
- **Accessible behaviour first:** keyboard, focus, forms and ARIA are real HTML; the glass only paints
  on top.
- **HiDPI:** every canvas draws at `devicePixelRatio`; strokes are built with precise geometry (no
  sloppy SVGs).
- **Motion with springs, not arbitrary durations**, through tokens (`--spring-*`). With reduced
  motion: clean jumps.

## Repository quality

- LICENSE, README with screenshots, CONTRIBUTING, SECURITY, CODE_OF_CONDUCT, ARCHITECTURE and CHANGELOG.
- CI on every PR: tests, typecheck, build, ESLint, `php -l`, shellcheck, the size budget and the API
  suite against MySQL. Weekly Dependabot.
- Issue and PR templates; protected `main` (required CI, no force-push); private vulnerability reporting.
- Pull request titles read `area: what changes` (for example `door: redeem a group at once`), with
  the description filled in from the template for public readers, in English, and exactly one label:
  `feature`, `fix` or `performance`. A versioned release every Monday with notes (SemVer); a release
  never deploys.
- Never rewrite published history.
- Everything public is in English (code, comments, docs, commits, PRs, release notes); the interface
  stays bilingual, Spanish and English.

## Process

- Every change is tested before merging: CI (lint, typecheck, tests, build, size budget, API suite)
  and a live run of the build in the browser and on an emulated phone. Whoever opens a pull request
  merges it once that passes, in dependency order, with **rebase** (no merge commits, no squash).
- Never rewrite history or force-push without the owner's explicit approval.
- Commit subjects follow the same `area: what changes` form, since they become the release notes.
- Commits are authored by the project account (`abzu-studio`, its GitHub noreply address), never by
  a person or a tool.
- Every change is a generic product feature: no personal names, devices, time zones, paths, hosts or
  secrets in the repository. Per-instance values live in the server's config outside the web root or
  are detected at install.
- Nothing runs when nobody is using the web: no background workers or polling servers; work happens
  on request, and the only scheduled job is the backup.
- Any server-level change (web server rules, database schema, scheduled jobs) says in its pull
  request what it changes and how to undo it.
- Production only with the owner's explicit OK, and the same for making a repository public.
- Do the work yourself; hand the owner only the steps that truly need them (a password or a physical
  action), batched into one.
