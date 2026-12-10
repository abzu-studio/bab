# Own identities

An own identity is a customer's exclusive art: the background of their tickets, their edition (colours
and label) and, optionally, the background of their people's pages. It is not part of Bâb's code: each
installation puts its customers' identities here, and the public repository only ships this file.

Bâb looks for identities in this folder, or in the one `BAB_IDENTITIES` names when building and when
starting the local server. The tests use `tests/fixtures/identities`. An identity only reaches a
workspace if an account of the installation turns it on in Workspaces → "Own identity"; it is never
part of "all".

## Format

```
identities/<id>/
  identity.json   required
  ticket.ts       required: the ticket's art
  style.css       the edition's colours (class ed-<id>)
  Backdrop.tsx    optional: page background (needs "theme": true)
  wallet/         optional: icon.png, logo.png (@2x, @3x) and strip/<id>.png for Apple Wallet
  fonts/          optional: the identity's own fonts, imported from ticket.ts with ?url
```

`<id>`: lowercase letters, digits and hyphens, 2 to 24 characters, starting with a letter.

### identity.json

```json
{
  "id": "example",
  "name": "Ejemplo",
  "en": "Example",
  "tag": { "es": "Identidad de ejemplo", "en": "Example identity" },
  "theme": true,
  "wallet": { "bg": "rgb(255,255,255)", "fg": "rgb(17,46,104)", "label": "rgb(12,108,192)" }
}
```

- `name` / `en`: the background's name in Spanish and English.
- `tag`: the label printed on the ticket.
- `theme`: whether it ships a `Backdrop.tsx` and can be a page background.
- `wallet`: the Apple Wallet pass colours.

### ticket.ts

```ts
export function render(cv: HTMLCanvasElement, code: string, t = 0): void;
// Optional, for scripts/wallet-art.mjs: the emblem, how much of the art the strip keeps, and a wait (fonts).
export const wallet = { mark: (ctx, size) => { /* … */ }, crop: 0.7, ready: async () => {} };
```

`render` draws from the code, so no two tickets look the same. With `t` other than 0 the ticket is
moving: within a frame, randomness never depends on `t`.

### Backdrop.tsx

A default-exported component that uses the engine in `src/web/backdrop.ts` (`useBackdrop` + a
`Scene`): what is still is painted once and each frame draws only what moves. It must stay smooth on
a slow phone with the CPU slowed down 6× and stand still with "Reduce motion".

## Keeping your customers' identities

Identities contain third-party brands: keep them in a private repository and clone it here (or point
`BAB_IDENTITIES` at it). This folder ignores everything except this file. A production build carries
them, so publish it to a private place (`BAB_RELEASE_REMOTE` in `scripts/release.sh`).
