import "server-only";
import { mailOrigin, throttled } from "./accountMail";
import { linkKey } from "./auth";
import { costPdf, letterFile, personPart, wholeFile, wholePdf } from "./costLetter";
import { db, now, tx } from "./db";
import { UserError } from "./errors";
import { canManageGroup, groupRow, inSection, memberIdsOf, type GroupRow } from "./groups";
import { sendToMany } from "./hub";
import { mailReady, maskEmail, normEmail, sendMail, validEmail, type Mail } from "./mail";
import { costMail } from "./mailTemplates";
import { notify } from "./notify";
import { cleanLine } from "./sanitize";
import { getSettings } from "./settings";
import { serverT, userT } from "./t";
import { summaries, toUser, type User, type UserRow } from "./users";
import { AMOUNT_MAX, NAME_MAX, TEXT_MAX, balances, ctxOf, daysOf, formatPhone, kr, periodDays, settle, splitDays, splitTotal, swishLink, swishNumber, type SplitCard, type SplitMode, type SplitView } from "./costMath";

/**
 * Shared costs in a group's section (as in a trip's or a week's): a split has who's in it, what each of
 * them paid for whom, and the money that has changed hands since; costMath.ts works out the rest. The
 * group's members see and are put in its splits; anyone in the group can start one. A split can have its
 * days (the week in the house), and each in it the days they were there, so what's for the whole stay is
 * shared by days. Whoever started it
 * and the group's admins say who's in it and who pays nothing, and send it out (each gets their part in
 * their bell, and by mail with a PDF of it all); everyone in it adds what they paid, and marks what
 * they've paid or been paid. A split can start as a draft, which only whoever runs it sees: they put
 * people and expenses in, look at what each will get, and publish it (sending it out, or not yet).
 */

interface SplitRow {
  id: number;
  group_id: number;
  title: string;
  first_day: string | null;
  last_day: string | null;
  created_by: number | null;
  sent_at: number | null;
  sent_by: number | null;
  published_at: number | null;
  created_at: number;
  updated_at: number;
  message: string;
  background: string | null;
  background_opacity: number;
  calc_public: number;
}

interface PersonRow {
  id: number;
  split_id: number;
  user_id: number | null;
  name: string;
  phone: string;
  days: string | null;
  exempt: number;
  note: string;
  email: string;
  ord: number;
}

interface ExpenseRow {
  id: number;
  split_id: number;
  day: string;
  /** JSON: the split's days it's for (null: all of them) */
  days: string | null;
  text: string;
  amount: number;
  paid_by: number;
  mode: SplitMode;
  parts: string;
  created_by: number | null;
  created_at: number;
  updated_at: number;
}

interface PaymentRow {
  id: number;
  split_id: number;
  from_id: number;
  to_id: number;
  amount: number;
  day: string;
  created_by: number | null;
  created_at: number;
}

export class CostError extends UserError {}

const isDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

/** today where the site is */
function today(): string {
  try {
    return new Intl.DateTimeFormat("sv-SE", { timeZone: getSettings().timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function splitRow(id: number): SplitRow | null {
  return (db().prepare("select * from splits where id = ?").get(id) as SplitRow | undefined) ?? null;
}
const peopleRows = (splitId: number) => db().prepare("select * from split_people where split_id = ? order by ord, id").all(splitId) as PersonRow[];
const personRow = (id: number) => (db().prepare("select * from split_people where id = ?").get(id) as PersonRow | undefined) ?? null;

/** the group's members, once its section is open to them (and the site's admins) */
export const canSeeCosts = (u: User, g: GroupRow) => inSection(u, g);
const canManage = (u: User, g: GroupRow, s: SplitRow) => s.created_by === u.id || canManageGroup(u, g);

/** A split and its group, where someone may see it (else it "is gone": not theirs to know about). */
function access(u: User, splitId: number): { s: SplitRow; g: GroupRow } {
  const s = splitRow(splitId);
  const g = s ? groupRow(s.group_id) : null;
  // (a draft is only theirs who run it)
  if (!s || !g || !canSeeCosts(u, g) || (s.published_at == null && !canManage(u, g, s))) throw new CostError("That split is gone.");
  return { s, g };
}

function managed(u: User, splitId: number) {
  const a = access(u, splitId);
  if (!canManage(u, a.g, a.s)) throw new CostError("Only whoever started it (or the group's admins) can change that.");
  return a;
}

/** the split's page, and everyone looking at one of the group's splits sees it change */
function changed(s: SplitRow) {
  db().prepare("update splits set updated_at = ? where id = ?").run(now(), s.id);
  sendToMany(memberIdsOf(s.group_id), "split", { id: s.id, group: s.group_id });
}

const pageOf = (g: GroupRow, splitId: number) => `/${g.section ?? `groups/${g.slug}`}/costs/${splitId}`;

/** the Swish number from someone's latest split, for the next one */
function lastPhone(userId: number): string {
  return (db().prepare("select phone from split_people where user_id = ? and phone != '' order by id desc limit 1").get(userId) as { phone: string } | undefined)?.phone ?? "";
}

/** of these members, those who see the group's costs (not all, while its section is the admins' to try out) */
function seers(g: GroupRow, ids: (number | null)[]): number[] {
  const want = ids.filter((x): x is number => !!x);
  if (g.section_open || !want.length) return want;
  return (db().prepare(`select id from users where role = 'admin' and id in (${want.map(() => "?").join(",")})`).all(...want) as { id: number }[]).map((r) => r.id);
}

/**
 * How a split's summary reaches each in it: members in their bell (as they've chosen) and by mail if
 * they have a confirmed address and haven't turned off shared costs by mail; someone without an account
 * by mail, if whoever runs it gave an address. (Only with a mail server set up.) Members who don't see
 * the section yet (it's the admins' to try out) get nothing.
 */
function reachOf(g: GroupRow, people: PersonRow[]): Map<number, { bell: boolean; mail: boolean; hidden: boolean; address: string }> {
  const ready = mailReady();
  const ids = people.map((p) => p.user_id).filter((x): x is number => !!x);
  const rows = ids.length ? (db().prepare(`select * from users where id in (${ids.map(() => "?").join(",")})`).all(...ids) as UserRow[]) : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  type Reach = { bell: boolean; mail: boolean; hidden: boolean; address: string };
  return new Map(
    people.map((p): [number, Reach] => {
      if (p.user_id) {
        const r = byId.get(p.user_id);
        if (!r || r.banned) return [p.id, { bell: false, mail: false, hidden: false, address: "" }];
        const u = toUser(r);
        if (!canSeeCosts(u, g)) return [p.id, { bell: false, mail: false, hidden: true, address: "" }];
        const mail = ready && !!r.email && u.notify.costs.mail;
        return [p.id, { bell: true, mail, hidden: false, address: mail ? r.email! : "" }];
      }
      const mail = ready && validEmail(p.email);
      return [p.id, { bell: false, mail, hidden: false, address: mail ? p.email : "" }];
    }),
  );
}

/** the days someone was there, as stored (null: all) */
function readDays(json: string | null): string[] | null {
  if (json == null) return null;
  try {
    const a = JSON.parse(json) as unknown;
    return Array.isArray(a) ? a.filter(isDay) : null;
  } catch {
    return null;
  }
}

/** a split's days as given: both, in order, at most two months; else none */
function cleanPeriod(first: unknown, last: unknown): { first: string | null; last: string | null } {
  if (!isDay(first) || !isDay(last)) return { first: null, last: null };
  const [a, b] = first <= last ? [first, last] : [last, first];
  if (periodDays(a, b).at(-1) !== b) throw new CostError("At most two months of days.");
  return { first: a, last: b };
}

function readParts(json: string): Record<number, number> {
  try {
    const o = JSON.parse(json) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(o).flatMap(([k, n]) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? [[Number(k), Math.round(n)]] : [])));
  } catch {
    return {};
  }
}

// ── reading ──

export function splitView(u: User, splitId: number): SplitView | null {
  let a: { s: SplitRow; g: GroupRow };
  try {
    a = access(u, splitId);
  } catch {
    return null;
  }
  const { s, g } = a;
  const people = peopleRows(s.id);
  const users = summaries(people.map((p) => p.user_id!).filter(Boolean));
  const meRow = people.find((p) => p.user_id === u.id) ?? null;
  const manage = canManage(u, g, s);
  const mine = (personId: number) => people.find((p) => p.id === personId)?.user_id === u.id;
  const expenses = db().prepare("select * from split_expenses where split_id = ? order by day, created_at, id").all(s.id) as ExpenseRow[];
  const payments = db().prepare("select * from split_payments where split_id = ? order by day, id").all(s.id) as PaymentRow[];
  const sentBy = s.sent_by ? summaries([s.sent_by]).get(s.sent_by)?.name ?? null : null;
  const reach = manage ? reachOf(g, people) : null;
  return {
    id: s.id,
    groupId: g.id,
    title: s.title,
    message: s.message,
    background: s.background,
    backgroundOpacity: s.background_opacity,
    calcPublic: !!s.calc_public,
    firstDay: s.first_day,
    lastDay: s.last_day,
    createdBy: s.created_by,
    sentAt: s.sent_at,
    sentBy,
    draft: s.published_at == null,
    mailOn: mailReady(),
    trying: !g.section_open,
    people: people.map((p) => {
      const user = p.user_id ? users.get(p.user_id) ?? null : null;
      const r = reach?.get(p.id);
      return {
        id: p.id,
        name: user?.name ?? p.name,
        user,
        phone: p.phone,
        days: readDays(p.days),
        exempt: !!p.exempt,
        note: p.note,
        ...(manage && !p.user_id ? { email: p.email } : {}),
        ...(r ? { reach: { bell: r.bell, mail: r.mail, ...(r.hidden ? { hidden: true } : {}) } } : {}),
      };
    }),
    expenses: expenses.map((e) => ({
      id: e.id,
      day: e.day,
      days: readDays(e.days),
      text: e.text,
      amount: e.amount,
      paidBy: e.paid_by,
      mode: e.mode === "days" || e.mode === "shares" || e.mode === "exact" ? e.mode : "equal",
      parts: readParts(e.parts),
      createdBy: e.created_by,
      createdAt: e.created_at,
      canEdit: manage || e.created_by === u.id || mine(e.paid_by),
    })),
    payments: payments.map((p) => ({ id: p.id, from: p.from_id, to: p.to_id, amount: p.amount, day: p.day, canUndo: manage || p.created_by === u.id || mine(p.from_id) || mine(p.to_id) })),
    me: meRow?.id ?? null,
    manage,
    add: manage || !!meRow,
    pdfKey: linkKey(u.id, `/api/costs/${s.id}/pdf`),
  };
}

function cardOf(u: User, v: SplitView, updatedAt: number): SplitCard {
  const bs = balances(v);
  const transfers = settle(v);
  const name = (id: number) => v.people.find((p) => p.id === id)?.name ?? "?";
  const days = splitDays(v);
  return {
    id: v.id,
    title: v.title,
    total: splitTotal(v),
    people: v.people.length,
    expenses: v.expenses.length,
    from: v.firstDay ?? days.from,
    to: v.lastDay ?? days.to,
    mine: v.me ? bs.find((b) => b.person.id === v.me)?.net ?? 0 : null,
    settled: v.expenses.length > 0 && transfers.length === 0,
    pay: transfers.filter((t) => t.from === v.me).map((t) => ({ to: name(t.to), amount: t.amount })),
    draft: v.draft,
    updatedAt,
  };
}

/** A group's splits, the newest first. */
export function splitsOf(u: User, groupId: number): SplitCard[] {
  const rows = db().prepare("select id, updated_at from splits where group_id = ? order by created_at desc, id desc").all(groupId) as { id: number; updated_at: number }[];
  return rows.flatMap((r) => {
    const v = splitView(u, r.id);
    return v ? [cardOf(u, v, r.updated_at)] : [];
  });
}

/** The front's word on it: the newest split you're in that isn't settled (else the newest you're in). */
export function myLatestSplit(u: User, groupId: number): SplitCard | null {
  const mine = splitsOf(u, groupId).filter((c) => c.mine !== null && !c.draft);
  return mine.find((c) => !c.settled && c.expenses > 0) ?? mine[0] ?? null;
}

/** The group's members, to put in a split (the site's admins can put them in from outside). */
export function membersToPick(groupId: number) {
  const ids = memberIdsOf(groupId);
  const s = summaries(ids);
  return ids.flatMap((id) => (s.get(id) ? [s.get(id)!] : [])).sort((a, b) => a.name.localeCompare(b.name, "sv"));
}

// ── a split ──

function insertPeople(splitId: number, groupId: number, userIds: number[], names: string[]) {
  const members = new Set(memberIdsOf(groupId));
  const had = peopleRows(splitId);
  const taken = new Set(had.map((p) => p.user_id).filter(Boolean));
  let ord = Math.max(-1, ...had.map((p) => p.ord)) + 1;
  const ins = db().prepare("insert into split_people (split_id, user_id, name, phone, ord) values (?, ?, ?, ?, ?)");
  const users = summaries(userIds);
  for (const id of userIds) {
    if (taken.has(id) || !members.has(id)) continue;
    const s = users.get(id);
    if (!s) continue;
    ins.run(splitId, id, s.name, lastPhone(id), ord++);
    taken.add(id);
  }
  for (const n of names) {
    const name = cleanLine(n, NAME_MAX);
    if (name) ins.run(splitId, null, name, "", ord++);
  }
}

export function createSplit(u: User, groupId: number, o: { title: string; firstDay?: string | null; lastDay?: string | null; userIds: number[]; names?: string[]; draft?: boolean }): number {
  const g = groupRow(groupId);
  if (!g || !canSeeCosts(u, g)) throw new CostError("That group is gone.");
  const title = cleanLine(o.title, 80);
  if (!title) throw new CostError("Give it a name.");
  const period = cleanPeriod(o.firstDay, o.lastDay);
  const ids = [...new Set([u.id, ...o.userIds.filter((x) => Number.isInteger(x))])].slice(0, 200);
  const t = now();
  return tx(() => {
    const id = Number(
      db()
        .prepare("insert into splits (group_id, title, first_day, last_day, created_by, published_at, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?, ?)")
        .run(g.id, title, period.first, period.last, u.id, o.draft ? null : t, t, t).lastInsertRowid,
    );
    insertPeople(id, g.id, ids, (o.names ?? []).slice(0, 50));
    return id;
  });
}

/** its name, and its days (the days people were there are kept: those outside the new ones don't count) */
export function updateSplit(u: User, splitId: number, o: { title: string; firstDay: string | null; lastDay: string | null; message: string; background: string | null; backgroundOpacity: number }) {
  const { s } = managed(u, splitId);
  const name = cleanLine(o.title, 80);
  if (!name) throw new CostError("Give it a name.");
  const period = cleanPeriod(o.firstDay, o.lastDay);
  const background = o.background || null;
  // (a picture uploaded here, or the one it has)
  if (background && background !== s.background && !/^\/media\/img\/\d{4}\/\d{2}\/[\w-]+\.webp$/.test(background)) throw new CostError("That picture can't be used.");
  const opacity = Math.min(100, Math.max(5, Math.round(Number(o.backgroundOpacity) || 100)));
  db().prepare("update splits set title = ?, first_day = ?, last_day = ?, message = ?, background = ?, background_opacity = ? where id = ?").run(name, period.first, period.last, cleanMessage(o.message), background, opacity, s.id);
  // (what's for all its days is dated by its first, so it stays first in the list)
  if (period.first) db().prepare("update split_expenses set day = ? where split_id = ? and days is null").run(period.first, s.id);
  changed(s);
}

/** a message to everyone in it: plain text, its lines kept (at most a few, and not too long) */
const cleanMessage = (s: string) =>
  String(s ?? "")
    .split(/\r?\n/)
    .map((l) => cleanLine(l, 1000))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 1000);

/** Only the message (written as it's sent out). */
export function setSplitMessage(u: User, splitId: number, message: string) {
  const { s } = managed(u, splitId);
  db().prepare("update splits set message = ? where id = ?").run(cleanMessage(message), s.id);
  changed(s);
}

/** show the whole calculation to everyone who sees the split, or only to whoever runs it again */
export function setCalcPublic(u: User, splitId: number, on: boolean) {
  const { s } = managed(u, splitId);
  db().prepare("update splits set calc_public = ? where id = ?").run(on ? 1 : 0, s.id);
  changed(s);
}

export function deleteSplit(u: User, splitId: number): GroupRow {
  const { s, g } = managed(u, splitId);
  db().prepare("delete from splits where id = ?").run(s.id);
  sendToMany(memberIdsOf(s.group_id), "split", { id: s.id, group: s.group_id });
  return g;
}

// ── who's in it ──

export function addPeople(u: User, splitId: number, o: { userIds: number[]; names: string[] }) {
  const { s, g } = managed(u, splitId);
  tx(() => insertPeople(s.id, g.id, o.userIds.filter((x) => Number.isInteger(x)).slice(0, 200), o.names.slice(0, 50)));
  changed(s);
}

/**
 * Someone's details: their Swish number (they, or whoever runs the split), and from whoever runs it, the
 * name and mail address of someone without an account, the days they were there, and whether they pay
 * nothing (and why).
 */
export function updatePerson(u: User, personId: number, o: { name?: string; phone?: string; days?: string[] | null; exempt?: boolean; note?: string; email?: string }) {
  const p = personRow(personId);
  if (!p) throw new CostError("They're not in it any more.");
  const { s, g } = access(u, p.split_id);
  const manage = canManage(u, g, s);
  const self = p.user_id === u.id;
  if (!manage && !(self && o.name === undefined && o.days === undefined && o.exempt === undefined && o.note === undefined && o.email === undefined)) throw new CostError("Only whoever started it (or the group's admins) can change that.");
  let phone = p.phone;
  if (o.phone !== undefined) {
    const raw = cleanLine(o.phone, 30);
    phone = raw ? swishNumber(raw) : "";
    if (raw && !phone) throw new CostError("That doesn't look like a mobile number for Swish (07…).");
  }
  const name = o.name !== undefined && !p.user_id ? cleanLine(o.name, NAME_MAX) || p.name : p.name;
  const exempt = o.exempt === undefined ? p.exempt : o.exempt ? 1 : 0;
  const note = o.note === undefined ? p.note : cleanLine(o.note, 120);
  let email = p.email;
  if (o.email !== undefined && !p.user_id) {
    email = normEmail(cleanLine(o.email, 254));
    if (email && !validEmail(email)) throw new CostError("That doesn't look like a mail address.");
  }
  let days = p.days;
  if (o.days !== undefined) {
    const period = periodDays(s.first_day, s.last_day);
    const picked = o.days === null ? null : [...new Set(o.days.filter((d) => period.includes(d)))].sort();
    if (picked && !picked.length && !exempt) throw new CostError("Pick the days they were there (or that they pay nothing).");
    // (every day picked is all of them, which stays so if the days change)
    days = picked && picked.length < period.length ? JSON.stringify(picked) : null;
  }
  db().prepare("update split_people set name = ?, phone = ?, days = ?, exempt = ?, note = ?, email = ? where id = ?").run(name, phone, days, exempt, note, email, p.id);
  changed(s);
}

export function removePerson(u: User, personId: number) {
  const p = personRow(personId);
  if (!p) return;
  const { s } = managed(u, p.split_id);
  const used =
    db().prepare("select 1 from split_expenses where split_id = ? and paid_by = ? limit 1").get(s.id, p.id) ||
    db().prepare("select 1 from split_payments where split_id = ? and (from_id = ? or to_id = ?) limit 1").get(s.id, p.id, p.id) ||
    (db().prepare("select parts from split_expenses where split_id = ?").all(s.id) as { parts: string }[]).some((e) => (readParts(e.parts)[p.id] ?? 0) > 0);
  if (used) throw new CostError("They're in expenses or payments, so they can't be taken out. Mark them as paying nothing instead, or change those first.");
  db().prepare("delete from split_people where id = ?").run(p.id);
  changed(s);
}

// ── expenses ──

export interface ExpenseInput {
  /** (when the split has no days) */
  day: string;
  /** the split's days it's for (null: all of them) */
  days: string[] | null;
  text: string;
  amount: number;
  paidBy: number;
  mode: SplitMode;
  parts: Record<number, number>;
}

export function saveExpense(u: User, splitId: number, expenseId: number | null, e: ExpenseInput): number {
  const { s, g } = access(u, splitId);
  const people = peopleRows(s.id);
  const manage = canManage(u, g, s);
  const me = people.find((p) => p.user_id === u.id);
  const had = expenseId ? ((db().prepare("select * from split_expenses where id = ? and split_id = ?").get(expenseId, s.id) as ExpenseRow | undefined) ?? null) : null;
  if (expenseId && !had) throw new CostError("That expense is gone.");
  if (had ? !(manage || had.created_by === u.id || (me && had.paid_by === me.id)) : !(manage || me)) throw new CostError("Only those in it can add what they paid.");

  const amount = Math.round(Number(e.amount));
  if (!Number.isFinite(amount) || amount <= 0) throw new CostError("Write an amount.");
  if (amount > AMOUNT_MAX) throw new CostError("That's more than it can take.");
  const ids = new Set(people.map((p) => p.id));
  if (!ids.has(Number(e.paidBy))) throw new CostError("Pick who paid.");
  const mode: SplitMode = e.mode === "days" || e.mode === "shares" || e.mode === "exact" ? e.mode : "equal";
  const parts: Record<number, number> = {};
  for (const [k, v] of Object.entries(e.parts ?? {})) {
    const id = Number(k);
    const n = Math.round(Number(v));
    if (!ids.has(id) || !Number.isFinite(n) || n <= 0) continue;
    parts[id] = mode === "equal" || mode === "days" ? 1 : mode === "shares" ? Math.min(20, n) : Math.min(AMOUNT_MAX, n);
  }
  const ctx = ctxOf({ people: people.map((p) => ({ id: p.id, days: readDays(p.days), exempt: !!p.exempt })), firstDay: s.first_day, lastDay: s.last_day });
  const period = ctx.period;
  // (all of them is said as none picked)
  const picked = Array.isArray(e.days) && period.length ? [...new Set(e.days.filter((d) => period.includes(d)))].sort() : null;
  if (picked && !picked.length) throw new CostError("Pick the days it was for.");
  const days = picked && picked.length < period.length ? picked : null;
  const sharing = Object.keys(parts).map(Number).filter((id) => !ctx.exempt.has(id) && (mode !== "days" || daysOf(ctx, id, days) > 0));
  if (!sharing.length) throw new CostError("Pick who it's for (someone who pays).");
  if (mode === "exact") {
    const written = sharing.reduce((sum, id) => sum + parts[id]!, 0);
    if (written !== amount) throw new CostError("The amounts don't add up: {left} kr left to share out.", { left: kr(amount - written) });
  }
  const day = period.length ? (days?.[0] ?? period[0]!) : isDay(e.day) ? e.day : today();
  const text = cleanLine(e.text, TEXT_MAX);
  const t = now();
  let id = expenseId ?? 0;
  if (had) {
    db().prepare("update split_expenses set day = ?, days = ?, text = ?, amount = ?, paid_by = ?, mode = ?, parts = ?, updated_at = ? where id = ?").run(day, days && JSON.stringify(days), text, amount, e.paidBy, mode, JSON.stringify(parts), t, had.id);
  } else {
    id = Number(
      db()
        .prepare("insert into split_expenses (split_id, day, days, text, amount, paid_by, mode, parts, created_by, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(s.id, day, days && JSON.stringify(days), text, amount, e.paidBy, mode, JSON.stringify(parts), u.id, t, t).lastInsertRowid,
    );
  }
  changed(s);
  return id;
}

export function removeExpense(u: User, expenseId: number) {
  const e = db().prepare("select * from split_expenses where id = ?").get(expenseId) as ExpenseRow | undefined;
  if (!e) return;
  const { s, g } = access(u, e.split_id);
  const me = peopleRows(s.id).find((p) => p.user_id === u.id);
  if (!(canManage(u, g, s) || e.created_by === u.id || (me && e.paid_by === me.id))) throw new CostError("Only whoever added it (or paid it, or runs the split) can take it away.");
  db().prepare("delete from split_expenses where id = ?").run(e.id);
  changed(s);
}

// ── settling ──

/** Money that has changed hands (a payment the page proposed, or part of one): the payer, the payee or whoever runs it says so. */
export function markPaid(u: User, splitId: number, o: { from: number; to: number; amount: number }) {
  const { s, g } = access(u, splitId);
  const people = peopleRows(s.id);
  const from = people.find((p) => p.id === Number(o.from));
  const to = people.find((p) => p.id === Number(o.to));
  if (!from || !to || from.id === to.id) throw new CostError("They're not in it any more.");
  if (!(canManage(u, g, s) || from.user_id === u.id || to.user_id === u.id)) throw new CostError("Only the two of them (or whoever runs it) can say it's paid.");
  const amount = Math.round(Number(o.amount));
  if (!Number.isFinite(amount) || amount <= 0 || amount > AMOUNT_MAX) throw new CostError("Write an amount.");
  db().prepare("insert into split_payments (split_id, from_id, to_id, amount, day, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?)").run(s.id, from.id, to.id, amount, today(), u.id, now());
  changed(s);
  // (a draft is quiet: nobody hears of it before it's published)
  if (s.published_at == null) return;
  const names = summaries([from.user_id!, to.user_id!].filter(Boolean));
  const nameOf = (p: PersonRow) => (p.user_id ? names.get(p.user_id)?.name : null) ?? p.name;
  notify(seers(g, [from.user_id, to.user_id]), {
    kind: "costs",
    actorId: u.id,
    title: "{title}: {from} has paid {amount} kr to {to}",
    vars: { title: s.title, from: nameOf(from), to: nameOf(to), amount: kr(amount) },
    url: pageOf(g, s.id),
  });
}

export function undoPayment(u: User, paymentId: number) {
  const p = db().prepare("select * from split_payments where id = ?").get(paymentId) as PaymentRow | undefined;
  if (!p) return;
  const { s, g } = access(u, p.split_id);
  const people = peopleRows(s.id);
  const mine = (id: number) => people.find((x) => x.id === id)?.user_id === u.id;
  if (!(canManage(u, g, s) || p.created_by === u.id || mine(p.from_id) || mine(p.to_id))) throw new CostError("Only the two of them (or whoever runs it) can change that.");
  db().prepare("delete from split_payments where id = ?").run(p.id);
  changed(s);
}

export interface SendResult {
  /** in their bell */
  notified: number;
  /** by mail, with the PDF */
  mailed: number;
  /** whose mail couldn't be sent */
  failed: string[];
}

const firstName = (name: string) => name.split(" ")[0] || name;

/** someone's summary as a mail with its PDF, in their language */
async function letterMail(v: SplitView, personId: number, o: { to: string; by: string; member: boolean; url: string; t: ReturnType<typeof serverT> }): Promise<Mail> {
  const { t } = o;
  const site = getSettings().siteName;
  const origin = mailOrigin();
  const person = (id: number) => v.people.find((p) => p.id === id)!;
  const k = (n: number) => kr(n, t.locale ?? "en-GB");
  const part = personPart(v, personId);
  const me = person(personId);
  const pdf = await costPdf(v, personId, { t, by: o.by, site });
  return costMail(t, {
    to: o.to,
    site,
    origin: origin ?? "",
    name: firstName(me.name),
    by: o.by,
    title: v.title,
    message: v.message,
    pay: part.pay.map((tr) => {
      const q = person(tr.to);
      const number = swishNumber(q.phone);
      return { name: q.name, amount: k(tr.amount), phone: number ? formatPhone(number) : "", swish: number ? swishLink({ to: number, amount: tr.amount, message: v.title }) : "" };
    }),
    get: part.get.map((tr) => ({ name: person(tr.from).name, amount: k(tr.amount) })),
    total: k(part.payTotal || part.getTotal),
    exempt: me.exempt ? me.note : null,
    page: o.member && origin ? `${origin}${o.url}` : null,
    settings: o.member && origin ? `${origin}/settings/notifications` : null,
    pdf: { filename: letterFile(v, personId), content: pdf },
  });
}

/** the language someone in a split reads in (theirs, or the site's for someone without an account) */
const tFor = (userId: number | null) => (userId ? userT(userId) : serverT());

/**
 * Each one picked (everyone, unless some are) gets their part: in their bell, and by mail with the PDF
 * of it all where it can reach them (sendOut, publishSplit).
 */
async function deliver(u: User, s: SplitRow, g: GroupRow, only: number[] | null): Promise<SendResult> {
  const v = splitView(u, s.id)!;
  if (!v.expenses.length) throw new CostError("There's nothing in it yet.");
  const pick = only ? new Set(only.map(Number)) : null;
  const people = v.people.filter((p) => !pick || pick.has(p.id));
  if (!people.length) throw new CostError("Pick who gets it.");
  if (throttled(`split-send:${s.id}`, 6, 60 * 60_000)) throw new CostError("It was sent out a moment ago. Wait a while before sending it again.");
  const reach = reachOf(g, peopleRows(s.id));
  const bs = balances(v);
  const transfers = settle(v);
  const name = (id: number) => v.people.find((p) => p.id === id)?.name ?? "?";
  const url = pageOf(g, s.id);
  const out: SendResult = { notified: 0, mailed: 0, failed: [] };
  const site = getSettings().siteName;
  for (const p of people) {
    const r = reach.get(p.id) ?? { bell: false, mail: false, address: "" };
    const b = bs.find((x) => x.person.id === p.id)!;
    if (p.user && r.bell && p.user.id !== u.id) {
      out.notified++;
      const pays = transfers.filter((t) => t.from === p.id);
      const gets = transfers.filter((t) => t.to === p.id);
      // (the mail with the PDF is the mail: no second one for the bell's entry)
      const base = { kind: "costs" as const, actorId: u.id, url, tag: `split-${s.id}`, noMail: true };
      if (pays.length)
        notify([p.user.id], { ...base, title: "{title}: you pay {amount} kr", body: "{list}. Open it for Swish.", vars: { title: s.title, amount: kr(-b.net), list: pays.map((t) => `${kr(t.amount)} kr → ${name(t.to)}`).join(", ") } });
      else if (gets.length)
        notify([p.user.id], { ...base, title: "{title}: you get {amount} kr back", body: "{list}.", vars: { title: s.title, amount: kr(b.net), list: gets.map((t) => `${name(t.from)}: ${kr(t.amount)} kr`).join(", ") } });
      else notify([p.user.id], { ...base, title: "{title}: you're even", vars: { title: s.title } });
    }
    if (r.mail) {
      try {
        await sendMail(await letterMail(v, p.id, { to: r.address, by: u.name, member: !!p.user, url, t: tFor(p.user?.id ?? null) }), site);
        out.mailed++;
      } catch {
        out.failed.push(p.name);
      }
    }
  }
  db().prepare("update splits set sent_at = ?, sent_by = ? where id = ?").run(now(), u.id, s.id);
  changed(s);
  return out;
}

/** Send everyone (or those picked) their part: in their bell, and by mail with the PDF. */
export async function sendOut(u: User, splitId: number, only: number[] | null = null): Promise<SendResult> {
  const { s, g } = managed(u, splitId);
  if (s.published_at == null) throw new CostError("Publish it first.");
  return deliver(u, s, g, only);
}

/**
 * A draft goes out: everyone in it sees it from now on. With send, each gets their part at once (as
 * sendOut); without, those in it hear that it's there, to add what they paid.
 */
export async function publishSplit(u: User, splitId: number, o: { send: boolean; only?: number[] | null }): Promise<SendResult | null> {
  const { s, g } = managed(u, splitId);
  if (s.published_at != null) throw new CostError("It's already published.");
  const t = now();
  db().prepare("update splits set published_at = ? where id = ?").run(t, s.id);
  const live = { ...s, published_at: t };
  if (o.send) {
    try {
      return await deliver(u, live, g, o.only ?? null);
    } catch (e) {
      // (not sent: still a draft)
      db().prepare("update splits set published_at = null where id = ?").run(s.id);
      throw e;
    }
  }
  notify(
    seers(g, peopleRows(s.id).map((p) => p.user_id)),
    { kind: "costs", actorId: u.id, title: "{name} put you in {title}", body: "Add what you paid. Your part is worked out as you go.", vars: { name: u.name, title: s.title }, url: pageOf(g, s.id), tag: `split-${s.id}` },
  );
  changed(live);
  return null;
}

// ── what each gets, before it goes ──

/** May this one have that person's PDF: whoever runs the split, or the person themself. */
function letterAccess(u: User, splitId: number, personId: number) {
  const { s, g } = access(u, splitId);
  const p = peopleRows(s.id).find((x) => x.id === personId);
  if (!p || !(canManage(u, g, s) || p.user_id === u.id)) throw new CostError("That split is gone.");
  return { s, g, p };
}

/** Someone's PDF, as it's mailed (as sent, by whoever sent it; before that, as you'd send it). */
export async function letterPdf(u: User, splitId: number, personId: number): Promise<{ file: string; bytes: Uint8Array }> {
  const { s, p } = letterAccess(u, splitId, personId);
  const v = splitView(u, s.id)!;
  const by = (s.sent_by && v.sentBy) || u.name;
  return { file: letterFile(v, p.id), bytes: await costPdf(v, p.id, { t: tFor(p.user_id), by, site: getSettings().siteName }) };
}

/** The whole calculation: everyone's balance, who pays whom, and each one's share of each expense. For whoever runs the split, and for all who see it once it's shown to them. */
export async function calculationPdf(u: User, splitId: number): Promise<{ file: string; bytes: Uint8Array }> {
  const { s, g } = access(u, splitId);
  if (!s.calc_public && !canManage(u, g, s)) throw new CostError("That split is gone.");
  const v = splitView(u, s.id)!;
  const t = tFor(u.id);
  return { file: wholeFile(v, t), bytes: await wholePdf(v, { t, by: u.name, site: getSettings().siteName }) };
}

/** What someone's mail will be, for whoever runs the split to look at first: where it goes, and the mail itself. */
export async function letterPreview(u: User, splitId: number, personId: number): Promise<{ to: string; subject: string; html: string } | null> {
  const { s, g, p } = letterAccess(u, splitId, personId);
  if (!canManage(u, g, s)) return null;
  const v = splitView(u, s.id)!;
  // (as it'll go once the section is open to its members, if it isn't yet)
  const r = reachOf({ ...g, section_open: 1 }, [p]).get(p.id)!;
  const m = await letterMail(v, p.id, { to: r.address, by: u.name, member: !!p.user_id, url: pageOf(g, s.id), t: tFor(p.user_id) });
  return { to: r.address ? (p.user_id ? maskEmail(r.address) : r.address) : "", subject: m.subject, html: m.html };
}

/** a split's group (the actions revalidate its section) */
export function splitGroupOf(splitId: number): GroupRow | null {
  const s = splitRow(splitId);
  return s ? groupRow(s.group_id) : null;
}
