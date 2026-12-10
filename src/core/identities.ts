// «Identidad propia»: a client's own ticket art, page background and Wallet colours. Bâb ships none: each one
// lives in its own folder (identities/<id>/, or the folder in BAB_IDENTITIES), outside the public repo, and is
// described by identity.json. The server reads those files at start (Node) or the identities.json the build
// writes (PHP); the web gets them from the build. An identity never reaches a workspace through «all»: only
// Abzu Studio gives it (Espacios → Identidad propia).

export type Identity = {
  id: string;
  name: string;
  en?: string;
  tag?: { es: string; en: string };
  /** it also has a page background (Backdrop.tsx) */
  theme?: boolean;
  wallet?: { bg: string; fg: string; label: string };
};

export const IDENTITIES: Identity[] = [];
const ID_RE = /^[a-z][a-z0-9-]{1,23}$/;

/** Replaces the known identities (the server at start, the web at load, the tests). Bad entries are skipped. */
export function setIdentities(list: unknown[]): Identity[] {
  const ok = list.filter((x): x is Identity => !!x && typeof x === 'object' && ID_RE.test(String((x as Identity).id)) && typeof (x as Identity).name === 'string');
  IDENTITIES.splice(0, IDENTITIES.length, ...ok.filter((x, i) => ok.findIndex(y => y.id === x.id) === i));
  return IDENTITIES;
}
