# Bâb

[![CI](https://github.com/abzu-studio/bab/actions/workflows/ci.yml/badge.svg)](https://github.com/abzu-studio/bab/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/abzu-studio/bab)](https://github.com/abzu-studio/bab/releases/latest)
[![License: AGPL-3.0](https://img.shields.io/github/license/abzu-studio/bab)](LICENSE)

Bâb is ticketing for live events that you host yourself. Organizers turn each purchase receipt into
unique tickets, every guest opens a personal link with a 4-digit PIN to see only their own tickets,
and the door redeems them from any phone. What sets it apart is the door: it keeps working when the
connection or the server drops, and syncs every redemption once it is back.

![Bâb: the admin and a guest's tickets](docs/media/hero.webp)

| | | |
|:-:|:-:|:-:|
| <img src="docs/media/clip-gate.webp" width="260" alt="A guest types their PIN, the stub tears off and their tickets are dealt"> | <img src="docs/media/clip-stamp.webp" width="260" alt="The ticket is redeemed while its large QR is open: the dots fall and the stamp lands"> | <img src="docs/media/clip-door.webp" width="260" alt="The door's camera reads a ticket held up to it and lets the guest in"> |
| **The PIN.** The stub tears off and the tickets are dealt. | **Live.** Redeemed at the door while the QR is open. | **The door.** The camera reads the QR and flashes the answer. |

## Highlights

- **Offline-proof.** The door keeps a private copy of tonight's list and redeems without a server.
- **Private.** Each screen receives only what its user needs; the door never sees links, PINs or receipts.
- **Physical.** Every ticket is a die-cut stub with its own generated art, a dotted QR and a real stamp.
- **Lean.** About 115 kB of script on first load; the guest's page never downloads the admin or the camera.
- **Multi-tenant.** Separate workspaces per organizer, with their own limits, accounts and backgrounds.
- **Bilingual.** Spanish and English throughout, following the device until someone picks one.

## Tour

**The tickets.** Bâb's own designs are the default: **Water** (a dot screen of moving water over paper),
**Marquee** (the event's name lit up like a sign) and **Print** (a large Nº over halftone water). Each one
is drawn from code at a smooth, low frame rate, only while it is on screen. Seven more backgrounds,
from Guilloché to Constellation, are one tap away.

![Water, Marquee and Print tickets](docs/media/designs.webp)

**Light and dark.** Both editions share every rule; tickets follow them as white paper or black card.
The language and edition switches are liquid glass over the live background.

![Light and dark editions](docs/media/editions.webp)

**The guest's page.** One link and a PIN. Tonight's tickets come first, the QR opens large by itself
from three hours before, and a redemption shows up live. Guests can share a ticket live, pass it to
someone else with the same code, add it to their calendar or open the map.

![The guest's page on a phone](docs/media/person.webp)

**The door.** The dashboard follows the clock to tonight's event, redeems by camera or code, lists who
is still missing and shows how many each door has let in. Several doors can work at once.

![The door dashboard on phones](docs/media/door.webp)

**The admin.** Events, people, receipts, issuing, workspaces, accounts, messages, reports and backups,
on one strip that rearranges itself to any width.

![The admin](docs/media/admin.webp)

| | |
|---|---|
| ![Live activity wall](docs/media/wall.webp) | ![Large QR](docs/media/qr.webp) |
| **Activity wall.** Redeemed versus total per event, per door, and the latest arrivals, full screen. | **Large QR.** Each piece travels from the small ticket; light dots on dark, never white. |
| ![Workspaces](docs/media/workspaces.webp) | ![Tickets](docs/media/tickets.webp) |
| **Workspaces.** Access dates, event and ticket limits, and allowed backgrounds per organizer. | **Tickets.** Filter, void, reassign, change the background and send each guest their link and PIN. |
| ![Before opening](docs/media/check.webp) | |
| **Before opening.** Each door phone checks its saved list, server, camera, sound and battery. | |

The complete picture of how it works is in [ARCHITECTURE.md](ARCHITECTURE.md).

## Install

Requirements: a web host with **PHP 8.3** (`pdo_mysql`, `openssl`, `zlib`), **MySQL or MariaDB**
(CI tests MariaDB 11.4) and HTTPS. Node is not needed on the server.

1. Create an empty database and user in your host's panel.
2. Download the latest `bab-vX.Y.Z.zip` from [Releases](https://github.com/abzu-studio/bab/releases/latest)
   and unzip it into the web folder.
3. Run the installer once on the host:

```bash
cd ~/public_html/tickets           # your web folder
php install.php <database> <user> <password>
```

The installer rotates the database password to one only the server knows, creates the tables and
prints a one-time setup code. It is safe to run again: the second time nothing changes.

**First steps.** Open `/admin`, enter the setup code and create the first admin. Then create an event,
add people, issue tickets from a receipt and send each person their link and PIN. Before the event,
open `/panel` on every door phone while online so it saves the list.

**Update.** Unzip the new release over the old one. Data lives outside the web folder and the schema
upgrades itself on the first request.

**Uninstall.** Delete the web folder, `~/bab-data`, `~/bab-backups` and the database. Nothing else is
installed.

### Try it locally

Node 22, no database needed:

```bash
npm install
npm run seed-demo        # a fictional evening dated today; prints each guest's link and PIN
npm run build && PORT=8788 BAB_DATA=demo-data npx tsx src/server/main.ts
```

Then open http://localhost:8788/admin (`admin` / `bab-demo-2026`). `npm run dev` runs Vite with hot
reload on :5173.

## Configuration

Everything specific to an installation lives outside the repository. On the server, the only required
file is `~/bab-data/mysql.php`, written by the installer. Optional settings:

```bash
BAB_DATA=/srv/bab-data                       # connection, setup code and Wallet certificate
BAB_BACKUPS=/srv/bab-backups                 # where backup.php writes
BAB_SOURCE_URL=https://example.com/my-fork   # build time: the "Source" link of a modified copy
```

| Module | Adds |
|---|---|
| Apple Wallet (`~/bab-data/wallet/`) | "Add to Apple Wallet" on each valid ticket, signed with your pass certificate |
| Own identities (`identities/<id>/`, build time) | An organizer's exclusive ticket art, card stock and live page background ([format](identities/README.md)) |
| Daily backup (`php backup.php` from a cron job) | A compressed SQL dump per day, kept 30 days |
| Health check (`/api/health`) | `{"ok":true}` only while the database answers, for any uptime monitor |

## Maintenance

```bash
php backup.php                                        # dump the database now (also the daily cron job)
gunzip -c bab-mysql-YYYY-MM-DD.sql.gz | mysql <database>   # restore a dump
cat RELEASE                                           # the commit this installation serves
```

Admins can also download a JSON backup of their workspace from the admin, which reminds them after a week.

## Documentation

- [Architecture](ARCHITECTURE.md): layers, data, the offline door, security and tests.
- [Web rules](docs/web-rules.md): the design and engineering rules every change follows.
- [Identities](identities/README.md): how to give an organizer their own look.
- [Changelog](CHANGELOG.md).

## Releases

A new version ships every Monday when there were changes, versioned with [SemVer](https://semver.org)
(a minor version per week, a patch for urgent fixes). Each [release](https://github.com/abzu-studio/bab/releases)
carries its notes and the production package. A release never deploys: each installation decides when
to update.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md); report
vulnerabilities privately as [SECURITY.md](SECURITY.md) describes. Every screenshot and clip here shows
a fictional evening: the venues, guests and organizers are made up by `npm run seed-demo`.

## License

[AGPL-3.0](LICENSE): use it, change it and offer it as a service, as long as you publish your changes
under the same license (the web links to its own source code). Fonts: [Geist and Geist Mono](https://vercel.com/font)
and [Doto](https://fonts.google.com/specimen/Doto), under the SIL Open Font License. QR codes by
[qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT) and QR reading by
[jsQR](https://github.com/cozmo/jsQR) (Apache-2.0).

Built by Enki · Abzu Studio
