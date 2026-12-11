// Bâb data model. The server stores one Db; people only ever see their own tickets.

import { IDENTITIES } from './identities';

/** Bâb's own backgrounds, for everyone. A client's own identity (core/identities.ts) adds its id to these. */
export const BG_PUBLIC = ['agua', 'marquesina', 'lamina', 'ondas', 'boricua', 'guilloche', 'topo', 'estrellas', 'truchet', 'anillos'] as const;
export type BgId = string;
/** The exclusive ones (a client's own identity) only reach a workspace when Abzu Studio gives them to it, never through «all». */
export const bgOwn = (): BgId[] => IDENTITIES.map(i => i.id);
export const bgIds = (): BgId[] => [...BG_PUBLIC, ...bgOwn()];
/** The page background behind everything, set per workspace by Abzu Studio: one of Bâb's own (the first is the
 *  default, stored as null) or a client's own identity. */
export const PAGE_BGS = ['tablero', 'papel', 'umbral'] as const;
export type ThemeId = string;
export const themes = (): ThemeId[] => [...PAGE_BGS.slice(1), ...IDENTITIES.filter(i => i.theme).map(i => i.id)];

export interface BabEvent {
  id: string;
  name: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  place?: string; // where: an address the person can open in a map
  capacity?: number | null; // plazas; issuing past it asks first
  allowOther?: boolean; // the door may let in a ticket of another event, on purpose
  createdAt: string;
  ws?: string; // the workspace (client) it belongs to
}

export interface Person {
  id: string;
  name: string;
  token: string; // secret part of the personal link
  pinHash: string; // scrypt, hex
  pinSalt: string;
  fails: number;
  lockedUntil: string | null;
  createdAt: string;
  ws?: string;
}

export interface Ticket {
  code: string; // BB-XXXX-XXXX, unique forever
  serial: number; // Nº, increasing, never reused
  personId: string;
  eventId: string;
  receipt: string;
  bg: BgId;
  live?: boolean; // «Escena viva»: the art moves (only the backgrounds that have motion); missing = true
  issuedAt: string;
  redeemedAt: string | null;
  redeemedBy?: string; // the account (door) that let it in
  voidedAt?: string | null; // anulado (refund, cancellation): kept for the numbers, never let in
  ws?: string;
  shareToken?: string | null; // «Compartir»: a link that shows only this ticket; the holder keeps it
  passToken?: string | null; // «Pasar»: a one-time link; whoever opens it first gets the ticket in their name
}

export type Role = 'admin' | 'editor' | 'puerta';
export const ROLES: Role[] = ['admin', 'editor', 'puerta'];

/** Someone who works the admin side. admin: everything, accounts too · editor: everything but accounts · puerta: only redeems. */
export interface Account {
  id: string;
  user: string; // login name, lowercase
  name: string;
  role: Role;
  passHash: string;
  passSalt: string;
  fails: number;
  lockedUntil: string | null;
  stamp: string; // changes with the password, so old sessions end
  createdAt: string;
  ws?: string | null; // null: Abzu Studio, every workspace; otherwise only that client's
}

/** One client of Abzu Studio: its events, people, tickets, accounts, doors and messages live apart.
 *  The limits are the contract: until a date, a number of events or tickets, or paused by hand.
 *  When it ends, its admins and editors can still look but not change anything; its doors and its
 *  people's tickets keep working, so the people at an event never pay for a lapsed contract. */
export interface Workspace {
  id: string;
  name: string;
  until: string | null; // YYYY-MM-DD, last day with full access
  maxEvents: number | null;
  maxTickets: number | null;
  paused: boolean;
  serial: number; // its own Nº, from 0001
  createdAt: string;
  bgs?: BgId[] | null; // the backgrounds (and editions) its tickets can use; null: all the ones for everyone (BG_PUBLIC)
  bg?: BgId | null; // the one each new ticket starts with
  live?: boolean | null; // whether new tickets start with «Escena viva» on; null = on
  theme?: ThemeId | null; // the page background its people (and its admins) see; null = Bâb's own
}

export type TemplateKind = 'link' | 'pin' | 'share' | 'pass';
export const TEMPLATE_KINDS: TemplateKind[] = ['link', 'pin', 'share', 'pass'];
/** A saved message: what is sent with a person's link, their PIN, or a shared or passed ticket. */
export interface Template { id: string; ws?: string; kind: TemplateKind; name: string; body: string; isDefault: boolean; createdAt: string }

/** One line of the change log (admin only): who did what, and to what. */
export interface LogEntry { at: string; who: string; action: string; detail: string; ws?: string }

/** «Preparar puerta»: a one-time code that signs a phone in as a door account, with a name for that device. */
export interface Pair { hash: string; accountId: string; label: string; expiresAt: string }

export interface Db {
  version: 1;
  rev: number; // bumps on every change; clients poll it
  serial: number; // last serial handed out
  events: BabEvent[];
  people: Person[];
  tickets: Ticket[];
  accounts: Account[];
  log?: LogEntry[];
  pairs?: Pair[];
  workspaces?: Workspace[];
  templates?: Template[];
  exportedAt?: string; // the last «Descargar copia», so the admin is reminded after a week
}

/** What a person's screen receives: their own tickets and nothing else. */
export interface PersonView {
  name: string;
  rev: number;
  tickets: Array<Pick<Ticket, 'code' | 'serial' | 'bg' | 'live' | 'receipt' | 'issuedAt' | 'redeemedAt' | 'voidedAt' | 'shareToken' | 'passToken'> & {
    event: Pick<BabEvent, 'name' | 'date' | 'time' | 'place'>;
  }>;
  msgs: { share: string; pass: string }; // the messages this workspace sends with a shared or passed ticket
  theme: ThemeId | null; // the workspace's page background
}

/** A shared ticket: whoever has the link sees that one ticket, live, and nothing else. */
export interface ShareView {
  rev: number;
  from: string; // the holder's first name
  theme: ThemeId | null;
  ticket: Pick<Ticket, 'code' | 'serial' | 'bg' | 'live' | 'redeemedAt' | 'voidedAt'> & { event: Pick<BabEvent, 'name' | 'date' | 'time' | 'place'> };
}

/** What the admin receives: everything except PIN material. */
export interface AdminView {
  rev: number;
  events: BabEvent[];
  people: Array<Pick<Person, 'id' | 'name' | 'token' | 'createdAt'> & { locked: boolean }>;
  tickets: Ticket[];
}

/** What the door receives (Panel de control): only what it takes to let people in.
 *  No receipts, backgrounds, links, PINs, issue dates or accounts. */
export interface DoorView {
  rev: number;
  events: Array<Pick<BabEvent, 'id' | 'name' | 'date' | 'time' | 'allowOther'>>;
  people: Array<Pick<Person, 'id' | 'name'>>;
  tickets: Array<Pick<Ticket, 'code' | 'serial' | 'personId' | 'eventId' | 'redeemedAt' | 'redeemedBy' | 'voidedAt'>>;
}

export const emptyDb = (): Db => ({ version: 1, rev: 0, serial: 0, events: [], people: [], tickets: [], accounts: [] });

export type AccountView = Pick<Account, 'id' | 'user' | 'name' | 'role' | 'createdAt'> & { locked: boolean };
