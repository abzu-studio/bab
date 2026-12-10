# Bâb

Abzu Studio's ticketing web. Each purchase receipt issues unique tickets, assigned to a person and an
event and redeemed at the door. Each person opens their own link with a 4-digit PIN and sees only
their tickets, live.

## Try it locally

```bash
npm install
npm test               # rules: unique codes, PIN and lockout, single redemption, privacy
npm run seed-demo      # sample data in ./demo-data; prints links and PINs
npm run build && PORT=8788 BAB_DATA=demo-data npx tsx src/server/main.ts
```

- Admin: http://localhost:8788/admin
- Each person: the `/t/<link>` that `seed-demo` prints (or the one admin gives when adding them).

`npm run dev` starts Vite with hot reload on :5173 and the API on :8787 (data in `./data`).

Admin signs in with an account. `seed-demo` creates `j` / `bab-demo-2026` (admin) and a `puerta`
(door) account; with empty data, `/admin` asks to create the first account.

Customer identities (a customer's own ticket art and page background) live outside this repository:
see [identities/README.md](identities/README.md).

## Screenshots

<p><img src="docs/screens/persona.jpg" alt="A person's tickets on a phone" width="300"> <img src="docs/screens/panel.jpg" alt="The door's dashboard" width="520"></p>

## Releases and license

Bâb is an Abzu Studio product licensed under the [AGPL-3.0](LICENSE): you may use it, change it and
offer it as a service, as long as you publish your changes under the same license (the web links to
its source code; set `BAB_SOURCE_URL` at build time for a modified copy). Read
[ARCHITECTURE.md](ARCHITECTURE.md), [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

A new version ships every Monday: the "Weekly release" Action (`.github/workflows/weekly-release.yml`)
runs the tests, bumps the version, writes [CHANGELOG.md](CHANGELOG.md), tags `vX.Y.Z` and publishes
the GitHub release with the production package attached. If there were no commits that week, nothing
ships. It can also be run by hand (Actions → Weekly release → Run workflow) for an urgent fix
(`patch`). A release never deploys: each installation decides when to update.

Built by Enki · Abzu Studio
