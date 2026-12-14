/**
 * Shared costs, worked out (costs.ts keeps them): who paid what for whom, everyone's balance, and who
 * pays whom to settle. Here, not in costs.ts, so the page can show an expense's split as it's typed.
 *
 * Amounts are whole öre throughout. An expense is split equally, by the days each was there (of the days
 * it's for: the house, the whole stay; the dinner, one day. Someone there three of its seven days pays
 * three sevenths of a whole week's share), in shares (a
 * couple as two) or in exact amounts, among the people ticked. Someone marked "pays nothing" (they fell
 * ill and went home on the first day) has no share of anything: what would have been theirs is split
 * among the others, while what they paid themselves is still paid back to them in full. A person's balance is what they paid
 * and gave, minus their share and what they got: positive is owed to them. Settling pays the largest
 * debt to the largest claim first, so n people settle in at most n − 1 payments.
 */

import type { UserSummary } from "./types";

export type SplitMode = "equal" | "days" | "shares" | "exact";

export interface SplitPerson {
  id: number;
  name: string;
  /** their account here (null for someone written in) */
  user: UserSummary | null;
  /** a Swish number, as written */
  phone: string;
  /** the split's days they were there (null: all of them) */
  days: string[] | null;
  /** pays nothing, but gets back what they paid */
  exempt: boolean;
  /** why (shown beside them): "Fell ill on the first day" */
  note: string;
  /** (to whoever runs it) where someone without an account gets the summary by mail */
  email?: string;
  /** (to whoever runs it) how the summary reaches them: their bell, a mail with the PDF; hidden: a member who doesn't see the section yet (it's the admins' to try out), so nothing does */
  reach?: { bell: boolean; mail: boolean; hidden?: boolean };
}

export interface SplitExpense {
  id: number;
  /** YYYY-MM-DD: the first of its days (the split's first, when it's for all of them) */
  day: string;
  /** the split's days it's for (null: all of them, or the split has no days) */
  days: string[] | null;
  text: string;
  amount: number;
  paidBy: number;
  mode: SplitMode;
  /** person id → 1 (equal, days: who's in), a weight (shares) or öre (exact) */
  parts: Record<number, number>;
  createdBy: number | null;
  createdAt: number;
  canEdit: boolean;
}

export interface SplitPayment {
  id: number;
  from: number;
  to: number;
  amount: number;
  day: string;
  canUndo: boolean;
}

/** What a mail asked someone to pay, when it was sent out (it may have changed since) */
export interface SentPay {
  from: number;
  to: number;
  amount: number;
  /** when it was sent (ms) */
  at: number;
}

export interface SplitView {
  id: number;
  /** null: one of its own, not a group's */
  groupId: number | null;
  group: { id: number; name: string; slug: string; section: string | null } | null;
  /** (one of its own) only whoever started it sees it: not those in it, not the site's admins */
  private: boolean;
  /** its page */
  href: string;
  title: string;
  /** to everyone in it, from whoever runs it: on the page, in the mail and in the PDF ('' for none) */
  message: string;
  /** a picture behind the PDF's pages (an upload's /media/… path) */
  background: string | null;
  /** how much of the picture shows, in % (5–100) */
  backgroundOpacity: number;
  /** the whole calculation is shown to everyone who sees it (else only to whoever runs it) */
  calcPublic: boolean;
  /** its days (YYYY-MM-DD), or null when none are given */
  firstDay: string | null;
  lastDay: string | null;
  createdBy: number | null;
  sentAt: number | null;
  sentBy: string | null;
  /** not published yet: only whoever runs it sees it, and nobody hears of it */
  draft: boolean;
  /** the site can send mail */
  mailOn: boolean;
  /** the section isn't open to its members yet: only the site's admins see it (and hear of it) */
  trying: boolean;
  people: SplitPerson[];
  expenses: SplitExpense[];
  payments: SplitPayment[];
  /** what the mails asked to pay (whoever runs it sees all; others what's theirs to pay or get), the latest of each */
  sent: SentPay[];
  /** the person who's you, if you're in it */
  me: number | null;
  /** change who's in it, the name, who pays nothing; send it out; delete it */
  manage: boolean;
  /** add expenses */
  add: boolean;
  /** the ?key= for its PDF links: they open without the log-in cookie for a while (the apps hand them to the system's browser) */
  pdfKey: string;
}

/** A split as the list shows it */
export interface SplitCard {
  id: number;
  title: string;
  total: number;
  people: number;
  expenses: number;
  from: string;
  to: string;
  /** your balance (null: not in it) */
  mine: number | null;
  /** nothing left to pay between anyone */
  settled: boolean;
  /** your payments to make (biggest first) */
  pay: { to: string; amount: number }[];
  draft: boolean;
  /** you started it */
  own: boolean;
  /** the group it's in (null: one of its own) */
  group: { name: string } | null;
  /** only you see it */
  private: boolean;
  /** its page */
  href: string;
  updatedAt: number;
}

export interface Balance {
  person: SplitPerson;
  /** what they paid for everyone */
  paid: number;
  /** their part of it all */
  share: number;
  /** payments they've made (+) and had (−) since */
  settled: number;
  /** paid − share + settled: positive is owed to them, negative they owe */
  net: number;
}

export interface Transfer {
  from: number;
  to: number;
  amount: number;
}

export const NAME_MAX = 60;
export const TEXT_MAX = 120;
/** (a sane ceiling: 10 million kronor) */
export const AMOUNT_MAX = 1_000_000_000;

/** What an expense's split depends on besides itself: who pays nothing, and the days each was there. */
export interface SplitCtx {
  exempt: ReadonlySet<number>;
  /** days there in all, for every person (1 each when the split has no days) */
  days: ReadonlyMap<number, number>;
  /** the split's days (none: it has none) */
  period: readonly string[];
  /** the days each was there (null: all of them) */
  there: ReadonlyMap<number, ReadonlySet<string> | null>;
}

const MAX_DAYS = 62;

/** The days from first to last (YYYY-MM-DD), at most two months of them; none without both. */
export function periodDays(first: string | null, last: string | null): string[] {
  if (!first || !last || last < first) return [];
  const out: string[] = [];
  const d = new Date(`${first}T12:00:00Z`);
  while (out.length < MAX_DAYS) {
    const day = d.toISOString().slice(0, 10);
    if (day > last) break;
    out.push(day);
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

/** How many of the split's days someone was there (all of them unless said; 1 when it has no days). */
export function daysThere(p: Pick<SplitPerson, "days">, period: string[]): number {
  if (!period.length) return 1;
  if (!p.days) return period.length;
  const set = new Set(p.days);
  return period.filter((d) => set.has(d)).length;
}

export function ctxOf(v: { people: Pick<SplitPerson, "id" | "days" | "exempt">[]; firstDay: string | null; lastDay: string | null }): SplitCtx {
  const period = periodDays(v.firstDay, v.lastDay);
  return {
    exempt: new Set(v.people.filter((p) => p.exempt).map((p) => p.id)),
    days: new Map(v.people.map((p) => [p.id, daysThere(p, period)])),
    period,
    there: new Map(v.people.map((p) => [p.id, p.days ? new Set(p.days) : null])),
  };
}

const noCtx: SplitCtx = { exempt: new Set(), days: new Map(), period: [], there: new Map() };

/**
 * The split's days an expense is for: those picked, or all of them (also when none picked is among them
 * any more: the split's days were changed since).
 */
export function spanOf(days: readonly string[] | null | undefined, period: readonly string[]): readonly string[] {
  if (!days) return period;
  const picked = new Set(days);
  const span = period.filter((d) => picked.has(d));
  return span.length ? span : period;
}

/** How many of an expense's days someone was there (1 when the split has no days). */
export function daysOf(ctx: SplitCtx, id: number, days: readonly string[] | null | undefined): number {
  if (!ctx.period.length) return 1;
  const span = spanOf(days, ctx.period);
  const there = ctx.there.get(id);
  return there ? span.filter((d) => there.has(d)).length : span.length;
}

/**
 * Who pays how much of one expense, in öre, summing to its amount exactly (or nothing, when it's for
 * nobody who pays). Equal, days and shares split by weight (1 each, the days of it each was there, the shares
 * given), the öre left over going one each to the largest remainders (then in the people's order); exact
 * takes the amounts as written, and what they leave over (or take too much) is split equally among them.
 * Those who pay nothing are left out first, so their part is the others'; and by days, so is anyone who
 * wasn't there on any of them.
 */
export function sharesOf(e: Pick<SplitExpense, "amount" | "mode" | "parts"> & { days?: readonly string[] | null }, order: number[], ctx: SplitCtx = noCtx): Map<number, number> {
  const days = (id: number) => daysOf(ctx, id, e.days);
  const ids = order.filter((id) => (e.parts[id] ?? 0) > 0 && !ctx.exempt.has(id) && (e.mode !== "days" || days(id) > 0));
  const out = new Map<number, number>();
  if (ids.length === 0 || e.amount <= 0) return out;
  if (e.mode === "exact") {
    const written = ids.reduce((s, id) => s + e.parts[id]!, 0);
    for (const id of ids) out.set(id, e.parts[id]!);
    const left = e.amount - written;
    if (left !== 0) for (const [id, n] of byWeight(left, ids, () => 1)) out.set(id, out.get(id)! + n);
    return out;
  }
  return byWeight(e.amount, ids, (id) => (e.mode === "shares" ? e.parts[id]! : e.mode === "days" ? days(id) : 1));
}

/** amount split by weight, exactly (amount may be negative: what an exact split took too much) */
function byWeight(amount: number, ids: number[], weight: (id: number) => number): Map<number, number> {
  const sign = amount < 0 ? -1 : 1;
  const abs = Math.abs(amount);
  const total = ids.reduce((s, id) => s + weight(id), 0);
  const rows = ids.map((id, i) => {
    const exact = (abs * weight(id)) / total;
    return { id, i, n: Math.floor(exact), rest: exact - Math.floor(exact) };
  });
  let left = abs - rows.reduce((s, r) => s + r.n, 0);
  for (const r of [...rows].sort((a, b) => b.rest - a.rest || a.i - b.i)) {
    if (left <= 0) break;
    r.n++;
    left--;
  }
  return new Map(rows.map((r) => [r.id, sign * r.n]));
}

/** Everyone's balance, in the people's order. */
export function balances(v: Pick<SplitView, "people" | "expenses" | "payments" | "firstDay" | "lastDay">): Balance[] {
  const order = v.people.map((p) => p.id);
  const ctx = ctxOf(v);
  const paid = new Map<number, number>();
  const share = new Map<number, number>();
  const settled = new Map<number, number>();
  const add = (m: Map<number, number>, id: number, n: number) => m.set(id, (m.get(id) ?? 0) + n);
  for (const e of v.expenses) {
    if (!order.includes(e.paidBy)) continue;
    const shares = sharesOf(e, order, ctx);
    // (an expense nobody shares isn't counted: the page says so beside it)
    if (shares.size === 0) continue;
    add(paid, e.paidBy, e.amount);
    for (const [id, n] of shares) add(share, id, n);
  }
  for (const p of v.payments) {
    if (!order.includes(p.from) || !order.includes(p.to)) continue;
    add(settled, p.from, p.amount);
    add(settled, p.to, -p.amount);
  }
  return v.people.map((person) => {
    const pd = paid.get(person.id) ?? 0;
    const sh = share.get(person.id) ?? 0;
    const st = settled.get(person.id) ?? 0;
    return { person, paid: pd, share: sh, settled: st, net: pd - sh + st };
  });
}

/** Who pays whom to settle everything: the largest debt to the largest claim, until all are even. */
export function settle(v: Pick<SplitView, "people" | "expenses" | "payments" | "firstDay" | "lastDay">): Transfer[] {
  const rank = new Map(v.people.map((p, i) => [p.id, i]));
  const bs = balances(v);
  const owed = bs.filter((b) => b.net > 0).map((b) => ({ id: b.person.id, n: b.net }));
  const owing = bs.filter((b) => b.net < 0).map((b) => ({ id: b.person.id, n: -b.net }));
  const out: Transfer[] = [];
  const byBiggest = (a: { id: number; n: number }, b: { id: number; n: number }) => b.n - a.n || rank.get(a.id)! - rank.get(b.id)!;
  while (owed.length && owing.length) {
    owed.sort(byBiggest);
    owing.sort(byBiggest);
    const to = owed[0]!;
    const from = owing[0]!;
    const n = Math.min(to.n, from.n);
    out.push({ from: from.id, to: to.id, amount: n });
    to.n -= n;
    from.n -= n;
    if (to.n === 0) owed.shift();
    if (from.n === 0) owing.shift();
  }
  return out;
}

/** The total of what counts (an expense nobody shares doesn't). */
export function splitTotal(v: Pick<SplitView, "people" | "expenses" | "firstDay" | "lastDay">): number {
  const order = v.people.map((p) => p.id);
  const ctx = ctxOf(v);
  return v.expenses.reduce((s, e) => s + (order.includes(e.paidBy) && sharesOf(e, order, ctx).size ? e.amount : 0), 0);
}

/** The first and last day of the expenses ("" when there are none). */
export function splitDays(v: Pick<SplitView, "expenses">): { from: string; to: string } {
  const ds = v.expenses.map((e) => e.day).filter(Boolean).sort();
  return { from: ds[0] ?? "", to: ds[ds.length - 1] ?? "" };
}

// ── days, as a language writes them ──

const at = (day: string) => new Date(`${day}T12:00:00Z`);

/** "lör 15 juli" (with the year when asked; without the weekday when asked) */
export function dayText(day: string, locale: string | undefined, o: { year?: boolean; weekday?: boolean } = {}) {
  if (!day) return "";
  return new Intl.DateTimeFormat(locale, { timeZone: "UTC", weekday: o.weekday === false ? undefined : "short", day: "numeric", month: "short", year: o.year ? "numeric" : undefined }).format(at(day));
}

/**
 * The days an expense is for, as short as they go: all the split's days, "lör 15 juli" for one (its day,
 * when the split has no days), "10–12 juli" for days in a row; otherwise how many they are.
 */
export function spanText(e: Pick<SplitExpense, "day" | "days">, period: readonly string[], locale: string | undefined, o: { year?: boolean; weekday?: boolean } = {}): { all: true } | { text: string } | { count: number } {
  if (!period.length) return { text: dayText(e.day, locale, o) };
  const span = spanOf(e.days, period);
  if (span.length === period.length) return { all: true };
  if (span.length === 1) return { text: dayText(span[0]!, locale, o) };
  const inRow = span.every((d, i) => i === 0 || period.indexOf(d) === period.indexOf(span[i - 1]!) + 1);
  if (inRow) return { text: new Intl.DateTimeFormat(locale, { timeZone: "UTC", day: "numeric", month: "short" }).formatRange(at(span[0]!), at(span.at(-1)!)) };
  return { count: span.length };
}

/** "10–17 juli 2026", "30 juni–3 juli 2026", "" for none */
export function rangeText(from: string | null, to: string | null, locale: string | undefined) {
  if (!from) return "";
  const f = at(from);
  const l = at(to || from);
  const full = (d: Date) => new Intl.DateTimeFormat(locale, { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" }).format(d);
  if (from === (to || from)) return full(f);
  const sameYear = f.getUTCFullYear() === l.getUTCFullYear();
  const sameMonth = sameYear && f.getUTCMonth() === l.getUTCMonth();
  const first = new Intl.DateTimeFormat(locale, { timeZone: "UTC", day: "numeric", month: sameMonth ? undefined : "long", year: sameYear ? undefined : "numeric" }).format(f);
  return `${first}–${full(l)}`;
}

// ── amounts ──

/** 85000 → "850", 28333 → "283,33" (a whole krona without its öre); with the locale's spaces */
export function kr(ore: number, locale = "sv-SE"): string {
  const whole = ore % 100 === 0;
  return new Intl.NumberFormat(locale, { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 }).format(ore / 100);
}

/** What someone typed as an amount ("76,80", "76.8", "1 234", "1 234 kr") → öre, or null. */
export function readAmount(s: string): number | null {
  let t = s.replace(/\s|kr|sek| | /gi, "").replace(/−/g, "-");
  if (!t) return null;
  // (with both, the last one is the decimal mark: "1.234,50" or "1,234.50")
  if (t.includes(",") && t.includes(".")) t = t.lastIndexOf(",") > t.lastIndexOf(".") ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  else if (t.includes(",")) t = t.replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

// ── Swish ──

/**
 * A phone number as Swish takes it, or "" if it isn't one: a Swedish mobile number (07…, also written
 * +46 7… or 0046 7…) or a Swish number of a business or association (123…, 10 digits).
 */
export function swishNumber(phone: string): string {
  let d = phone.replace(/[\s\-().]/g, "");
  if (d.startsWith("+46")) d = `0${d.slice(3)}`;
  else if (d.startsWith("0046")) d = `0${d.slice(4)}`;
  else if (/^467\d{8}$/.test(d)) d = `0${d.slice(2)}`;
  if (/^07\d{8}$/.test(d)) return d;
  if (/^123\d{7}$/.test(d)) return d;
  return "";
}

/** 0701234567 → 070-123 45 67 (as Swedes write a mobile number); others as they are. */
export function formatPhone(phone: string): string {
  const n = swishNumber(phone);
  if (/^07\d{8}$/.test(n)) return `${n.slice(0, 3)}-${n.slice(3, 6)} ${n.slice(6, 8)} ${n.slice(8)}`;
  if (/^123\d{7}$/.test(n)) return `${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6, 8)} ${n.slice(8)}`;
  return phone.trim();
}

/** Swish's message: at most 50 characters, of the ones it allows (letters, digits, and !?(),.-:; and space). */
export function swishMessage(text: string): string {
  return text
    .replace(/[^0-9A-Za-zÅÄÖåäöÉéÜü!?(),.\-:; ]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 50)
    .trim();
}

/**
 * A Swish QR code's text, payee, amount and message filled in and locked (Swish's own "C" format, which
 * the Swish app's scanner reads, for a private mobile number too): C0701234567;1861,12;Fjallresan;0. The
 * message is in plain letters: a QR code doesn't say which character set its text is in, and a reader
 * guessing wrong turns "ä" into something else.
 */
export function swishQrText(o: { to: string; amount: number; message: string }): string {
  const amount = `${Math.floor(o.amount / 100)},${String(o.amount % 100).padStart(2, "0")}`;
  const plain = swishMessage(o.message)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
  return `C${swishNumber(o.to)};${amount};${plain};0`;
}

/** A link that opens the Swish app with the payment filled in, for someone on their phone. */
export function swishLink(o: { to: string; amount: number; message: string }): string {
  const q = new URLSearchParams({
    sw: swishNumber(o.to),
    amt: (o.amount / 100).toFixed(2),
    cur: "SEK",
    msg: swishMessage(o.message),
    src: "qr",
  });
  return `https://app.swish.nu/1/p/sw/?${q.toString()}`;
}
