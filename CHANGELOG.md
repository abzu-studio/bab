# Changelog

Bâb ships a version every week (on Mondays). Each version follows [SemVer](https://semver.org/):
the weekly release bumps the middle number (1.1.0, 1.2.0…); an urgent fix bumps the last one (1.1.1)
and a change that breaks something for existing users, the first one (2.0.0). The weekly release
writes this file from the commits; new versions go on top.

## [1.0.0] · 2026-12-10

First public version of Bâb, Abzu Studio's ticketing web, licensed under the AGPL-3.0.

- Unique tickets (`BB-XXXX-XXXX`, serial numbers that are never reused) issued from receipts and assigned to a person and an event.
- Each person signs in with their link and a 4-digit PIN, sees only their tickets and redemptions live; a large QR that keeps the ticket's look.
- Dashboard for the door: camera, manual code, guest list, groups, activity, several doors at once and an automatic event all night.
- Keeps working without the server: the door redeems against its own copy and uploads the queue when it is back; the person opens their QR offline.
- Accounts with roles (admin, editor, door), doors paired with a one-time code, an activity log, a CSV report and a downloadable backup.
- Per-customer workspaces with limits, message templates, sharing and passing tickets, and per-workspace backgrounds and own identities.
- Generative backgrounds per ticket (Noche Boricua included) with live scenes, white and black editions, Spanish and English.
- Tickets in Apple Wallet (when the server has a certificate).
- A Source link on every page (AGPL-3.0 section 13).
