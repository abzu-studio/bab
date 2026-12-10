// Spanish first, English second. The language follows the device until someone picks one with the
// ES / EN switch; the pick is remembered in this browser. Strings live next to the code as L(es, en).
import { useSyncExternalStore } from 'react';

export type Lang = 'es' | 'en';
const KEY = 'bab-lang';
const subs = new Set<() => void>();

function initial(): Lang {
  try { const v = localStorage.getItem(KEY); if (v === 'es' || v === 'en') return v; } catch { /* no storage */ }
  return /^es\b/i.test(navigator.language || 'es') ? 'es' : 'en';
}
let lang: Lang = typeof navigator === 'undefined' ? 'es' : initial();
if (typeof document !== 'undefined') document.documentElement.lang = lang;

export const getLang = () => lang;
export function setLang(l: Lang) {
  lang = l;
  document.documentElement.lang = l;
  try { localStorage.setItem(KEY, l); } catch { /* no storage */ }
  subs.forEach(f => f());
}
/** Re-renders the caller (the root, so the whole page) when the language changes. */
export function useLang(): Lang {
  return useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f); }, getLang, getLang);
}
/** The text in the language in use. */
export const L = (es: string, en: string) => (lang === 'en' ? en : es);

/** The server answers in Spanish; in English, its error codes get their English text here. */
export const EN_ERR: Record<string, string> = {
  offline: 'No connection. It will retry on its own.',
  error: 'Something went wrong. Try again.',
  server: 'Something went wrong on the server. Try again.',
  event_name: 'The event needs a name.',
  event_date: 'That date is not valid.',
  event_time: 'That time is not valid.',
  event_missing: 'That event no longer exists.',
  event_has_tickets: 'That event has tickets. Move or delete them first.',
  person_name: 'The person needs a name.',
  person_exists: 'There is already a person with that name.',
  person_missing: 'That person no longer exists.',
  person_has_tickets: 'That person has tickets. Move or delete them first.',
  link_unknown: 'This link does not exist or is no longer valid.',
  locked: 'Too many tries. Wait a few minutes and try again.',
  pin_wrong: 'Wrong PIN.',
  receipt: 'Enter the purchase receipt.',
  count: 'The amount goes from 1 to 50.',
  ticket_missing: 'There is no ticket with that code.',
  already_redeemed: 'This ticket was already redeemed.',
  bg: 'That background does not exist.',
  bg_off: 'That background is not available in this workspace.',
  session: 'Your session ended. Sign in again.',
  password_short: 'The password needs at least 10 characters.',
  password_long: 'The password is too long.',
  setup_done: 'This site already has accounts. Sign in with yours.',
  setup_code: 'The setup code is not right.',
  user: 'The username is lowercase, no spaces, up to 32 characters.',
  role: 'That role does not exist.',
  login_wrong: 'Wrong username or password.',
  password_wrong: 'The current password is not right.',
  admin: 'Sign in with your account.',
  account_missing: 'That account no longer exists.',
  user_exists: 'There is already an account with that username.',
  last_admin: 'There must always be at least one admin.',
  reset_self: 'You cannot give yourself a temporary password. Change it in «My password».',
  self_role: 'You cannot remove the admin role from yourself.',
  self_delete: 'You cannot delete your own account.',
  too_big: 'Request too large.',
  json: 'Malformed request.',
  csrf: 'Request not allowed.',
  route: 'Unknown route.',
  voided: 'This ticket is void.',
  void_used: 'That ticket already went in. Undo the redemption before voiding it.',
  capacity: 'Capacity is a number from 1 to 100,000, or empty.',
  pair_role: 'Only a door account can set up a phone.',
  pair_label: 'Give this door a name.',
  pair_code: 'That code is not valid or has expired. Ask for another one in the admin.',
  codes: 'Choose from 1 to 50 tickets.',
  items: 'Send from 1 to 500 redemptions.',
  ws_name: 'The workspace needs a name.',
  ws_exists: 'There is already a workspace with that name.',
  ws_until: 'The end date is not valid.',
  ws_bgs: 'Choose at least one background.',
  ws_bg: 'The default background has to be one of those chosen.',
  ws_events_max: 'Events: a number from 1 up, or empty.',
  ws_tickets_max: 'Tickets: a number from 1 up, or empty.',
  ws_main: 'Abzu Studio\'s workspace cannot be deleted.',
  ws_has_data: 'That workspace has events, people or tickets.',
  ws_missing: 'That workspace no longer exists.',
  ws_closed: 'This workspace is closed: you can see everything but not change anything. Write to Abzu Studio to renew it.',
  ws_events: 'This workspace reached its events limit. Write to Abzu Studio to extend it.',
  ws_tickets: 'This workspace reached its tickets limit. Write to Abzu Studio to extend it.',
  tpl_kind: 'That kind of message does not exist.',
  tpl_name: 'Give the template a name.',
  tpl_body: 'The message is empty.',
  tpl_slot: 'The message needs its gap: {link}, or {pin} for the PIN.',
  tpl_missing: 'That template no longer exists.',
  pass_self: 'This ticket is already yours. Send the link to whoever is going.',
  pin_format: 'The PIN is 4 digits.',
  pin_easy: 'That PIN is too easy to guess. Choose another.',
};
