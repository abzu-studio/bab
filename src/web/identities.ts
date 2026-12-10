// The client identities this build carries (see core/identities.ts). Vite finds them in the folder that
// @identities points to (identities/, or BAB_IDENTITIES at build time): identity.json, ticket.ts (the art,
// drawn on the ticket's canvas), style.css (the ticket's colours, class ed-<id>) and, for a page background,
// Backdrop.tsx, which only downloads for a page that shows it.
import type { ComponentType } from 'react';
import { setIdentities, type Identity } from '../core/identities';

type Art = { render: (cv: HTMLCanvasElement, code: string, t: number) => void; wallet?: unknown };
const meta = import.meta.glob<Identity>('@identities/*/identity.json', { eager: true, import: 'default' });
const art = import.meta.glob<Art>('@identities/*/ticket.ts', { eager: true });
import.meta.glob('@identities/*/style.css', { eager: true });
const backdrops = import.meta.glob<{ default: ComponentType }>('@identities/*/Backdrop.tsx');

const dir = (path: string) => path.split('/').slice(-2, -1)[0];
const pick = <T,>(all: Record<string, T>, id: string) => Object.entries(all).find(([p]) => dir(p) === id)?.[1];

export const IDS = setIdentities(Object.values(meta).filter(i => pick(art, i.id)));
export const identity = (id: string) => IDS.find(i => i.id === id);
export const identityArt = (id: string) => pick(art, id)?.render;
export const identityModule = (id: string) => pick(art, id);
export const identityBackdrop = (id: string) => pick(backdrops, id);
