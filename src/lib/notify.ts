import "server-only";
import { db, now } from "./db";
import { isLooking, sendTo } from "./hub";
import { pushTo } from "./push";
import { mailNotification } from "./accountMail";
import { getSettings } from "./settings";
import { userT } from "./t";
import type { Vars } from "./i18n";
import { summaries, toUser, type UserRow } from "./users";
import type { NotificationItem, NotifyKind, NotifyPrefs } from "./types";

export interface NotifyInput {
  kind: NotifyKind;
  actorId?: number | null;
  /** English text, translated into each recipient's language: "{name} replied to your post" */
  title: string;
  /** English text too: member content goes in through vars ("{text}") */
  body?: string;
  /** the {placeholders} in title and body (names, excerpts) */
  vars?: Vars;
  url: string;
  /** chat messages: no bell entry (the chat has its own unread counts), only a push */
  pushOnly?: boolean;
  /** collapse pushes with the same tag on the device (a chat room) */
  tag?: string;
  /** a fuller title for the mail than a push needs (English too): "{name} sent you a message" */
  mailTitle?: string;
  /** no mail: the caller mails something fuller itself (a split's summary with its PDF) */
  noMail?: boolean;
}

function inQuietHours(p: NotifyPrefs): boolean {
  if (!p.quietFrom || !p.quietTo) return false;
  const tz = (p as NotifyPrefs & { tz?: string }).tz || getSettings().timezone;
  let hm: string;
  try {
    hm = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: tz }).format(new Date());
  } catch {
    return false;
  }
  const { quietFrom: a, quietTo: b } = p;
  return a <= b ? hm >= a && hm < b : hm >= a || hm < b;
}

/**
 * Tell people about something: an entry in their bell (live), a push notification on their devices
 * unless they're looking at the site right now, and a mail when they're not on the site at all.
 * Each member's settings decide which kinds they get, and quiet hours hold pushes back. The one who
 * did it is never notified. Title and body are English, written in each recipient's own language.
 */
export function notify(userIds: Iterable<number>, n: NotifyInput) {
  const ids = [...new Set(userIds)].filter((id) => id && id !== n.actorId);
  if (!ids.length) return;
  const rows = db()
    .prepare(`select * from users where id in (${ids.map(() => "?").join(",")}) and banned = 0`)
    .all(...ids) as UserRow[];
  const actor = n.actorId ? summaries([n.actorId]).get(n.actorId) ?? null : null;
  const t = now();
  const ins = db().prepare("insert into notifications (user_id, kind, actor_id, title, body, url, created_at) values (?, ?, ?, ?, ?, ?, ?)");
  for (const r of rows) {
    const u = toUser(r);
    const pref = u.notify[n.kind] ?? { app: true, push: true, mail: false };
    const tr = userT(u.id);
    const title = tr(n.title, n.vars);
    const body = n.body ? tr(n.body, n.vars) : "";
    let unread = 0;
    if (!n.pushOnly && pref.app) {
      const id = Number(ins.run(u.id, n.kind, n.actorId ?? null, title, body, n.url, t).lastInsertRowid);
      unread = (db().prepare("select count(*) c from notifications where user_id = ? and read_at is null").get(u.id) as { c: number }).c;
      const item: NotificationItem = { id, kind: n.kind, title, body, url: n.url, read: false, createdAt: t, actor };
      sendTo(u.id, "notify", { item, unread });
    }
    if (pref.push && !isLooking(u.id) && !inQuietHours(u.notify)) {
      void pushTo(u.id, { title, body, url: n.url, tag: n.tag ?? n.kind, badge: unread || undefined }).catch(() => {});
    }
    if (pref.mail && r.email && !n.noMail) mailNotification({ ...u, email: r.email }, { kind: n.kind, title: n.mailTitle ? tr(n.mailTitle, n.vars) : title, body, url: n.url, tag: n.tag });
  }
}

export function listNotifications(userId: number, opts: { before?: number; limit?: number; unread?: boolean } = {}): NotificationItem[] {
  const rows = db()
    .prepare(
      `select * from notifications where user_id = ? ${opts.before ? "and id < ?" : ""} ${opts.unread ? "and read_at is null" : ""} order by id desc limit ?`,
    )
    .all(...[userId, ...(opts.before ? [opts.before] : []), opts.limit ?? 40]) as {
    id: number;
    kind: string;
    actor_id: number | null;
    title: string;
    body: string;
    url: string;
    read_at: number | null;
    created_at: number;
  }[];
  const actors = summaries(rows.map((r) => r.actor_id!).filter(Boolean));
  return rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, url: r.url, read: !!r.read_at, createdAt: r.created_at, actor: r.actor_id ? actors.get(r.actor_id) ?? null : null }));
}

export function markRead(userId: number, ids: number[] | "all") {
  if (ids === "all") db().prepare("update notifications set read_at = ? where user_id = ? and read_at is null").run(now(), userId);
  else if (ids.length) db().prepare(`update notifications set read_at = ? where user_id = ? and id in (${ids.map(() => "?").join(",")})`).run(now(), userId, ...ids);
  const unread = (db().prepare("select count(*) c from notifications where user_id = ? and read_at is null").get(userId) as { c: number }).c;
  sendTo(userId, "notifyCount", { unread });
  return unread;
}

/** The addresses of a member's unread notifications (the page notices when you've seen one of them). */
export function unreadUrls(userId: number): string[] {
  return (db().prepare("select distinct url from notifications where user_id = ? and read_at is null").all(userId) as { url: string }[]).map((r) => r.url);
}

/**
 * The member has seen these things: a page they opened, or a post, comment, reply or message that was on
 * their screen a moment. Their notifications pointing exactly there go read (and the bell and the app's
 * badge count down at once).
 */
export function markSeen(userId: number, urls: string[]) {
  const list = [...new Set(urls)].filter((u) => typeof u === "string" && u.startsWith("/")).slice(0, 50);
  if (!list.length) return;
  const r = db().prepare(`update notifications set read_at = ? where user_id = ? and read_at is null and url in (${list.map(() => "?").join(",")})`).run(now(), userId, ...list);
  if (r.changes) {
    const unread = (db().prepare("select count(*) c from notifications where user_id = ? and read_at is null").get(userId) as { c: number }).c;
    sendTo(userId, "notifyCount", { unread });
  }
}
