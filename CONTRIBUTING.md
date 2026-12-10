# Contributing to Bâb

Thanks for helping. Bâb is an Abzu Studio product licensed under AGPL-3.0; by sending a change you
agree to publish it under that license. Issues and pull requests are welcome in English or Spanish.

## Before you start

- Read [ARCHITECTURE.md](ARCHITECTURE.md) and the [web rules](docs/web-rules.md): minimum weight, nothing
  hardcoded, every change removes what it replaces, and every screen shows only what its user needs.
- For anything big, open an issue first and describe it.

## Locally

```bash
npm ci
npm test
npm run typecheck
npm run lint
npm run build
```

## Pull requests

- One per change, titled `area: what changes` (for example `door: redeem a group at once`), with
  the template filled in for any reader and exactly one label: `feature`, `fix` or `performance`.
- Merged with rebase once CI passes and the change was tried live.
- Tests for every new rule; CI must pass.
- Interface text in Spanish and English at the same time.
- If the interface changes, include a screenshot and also try a phone (and "Reduce motion").
- Never rewrite published history; no force-pushes to `main`.

Releases go out on their own every Monday (see [CHANGELOG.md](CHANGELOG.md)); there is no need to touch the version.
