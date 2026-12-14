import "server-only";
import { mailOrigin, mailToken, throttled } from "./accountMail";
import { db } from "./db";
import { UserError } from "./errors";
import { groupRow, memberIdsOf, type GroupRow } from "./groups";
import { mailReady, sendMail } from "./mail";
import { groupLetterMail } from "./mailTemplates";
import { notify } from "./notify";
import { createPost } from "./posts";
import { cleanLine } from "./sanitize";
import { getSettings } from "./settings";
import { userT } from "./t";
import type { UserSummary } from "./types";
import { summaries, toUser, type User, type UserRow } from "./users";

/**
 * A mailing from the site's admins or moderators to everyone in a group: news, or something they must know. It's a post in
 * the group (where everyone in it reads it, mail or not), an entry in their bells, and its whole text by
 * mail to everyone who has an address and hasn't turned these mails off.
 */

export class GroupMailError extends UserError {}

export const LETTER_MAX = 5000;

/** Who in it a mailing reaches by mail, and why not the others (no address, or they turned it off). */
export interface LetterReach {
  user: UserSummary;
  mail: boolean;
  why: "address" | "off" | null;
}

// (the site's admins and moderators: not a group's own admins, who aren't either)
function managed(u: User, groupId: number): GroupRow {
  if (!u.isMod) throw new GroupMailError("Only the site's admins and moderators can send mailings.");
  const g = groupRow(Number(groupId));
  if (!g) throw new GroupMailError("That group is gone.");
  return g;
}

function reachOf(g: GroupRow): { row: UserRow; reach: LetterReach }[] {
  const ids = memberIdsOf(g.id);
  if (!ids.length) return [];
  const rows = db()
    .prepare(`select * from users where id in (${ids.map(() => "?").join(",")}) and banned = 0`)
    .all(...ids) as UserRow[];
  const people = summaries(rows.map((r) => r.id));
  const ready = mailReady();
  return rows
    .map((r) => {
      const u = toUser(r);
      const why = !r.email ? ("address" as const) : !u.notify.groupMail.mail ? ("off" as const) : null;
      return { row: r, reach: { user: people.get(r.id)!, mail: ready && !why, why } };
    })
    .filter((x) => x.reach.user)
    .sort((a, b) => a.reach.user.name.localeCompare(b.reach.user.name));
}

/** For the dialog: whether the site can mail at all, and who in the group a mailing would reach. */
export function letterReach(u: User, groupId: number): { mailOn: boolean; people: LetterReach[] } {
  const g = managed(u, groupId);
  return { mailOn: mailReady(), people: reachOf(g).map((x) => x.reach) };
}

const cleanText = (s: unknown) =>
  String(s ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, LETTER_MAX);

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** the text as a post: its paragraphs, its line breaks, its addresses as links */
const asHtml = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((p) => `<p>${esc(p.trim()).replace(/https?:\/\/[^\s<>"]+[^\s<>".,:;!?)]/g, (u) => `<a href="${u}">${u}</a>`).replace(/\n/g, "<br>")}</p>`)
    .join("");

export interface LetterResult {
  postId: number;
  mailed: number;
  failed: string[];
  /** in it, but no mail went to them (no address, turned off, or the site can't mail) */
  missed: string[];
}

/** Send a mailing to everyone in the group: the post, the bells, the mails. */
export async function sendLetter(u: User, groupId: number, o: { title: string; text: string }): Promise<LetterResult> {
  const g = managed(u, groupId);
  const title = cleanLine(o.title, 140);
  const text = cleanText(o.text);
  if (!title) throw new GroupMailError("Give it a subject.");
  if (!text) throw new GroupMailError("Write something first.");
  if (throttled(`group-letter:${g.id}`, 4, 60 * 60_000)) throw new GroupMailError("It was sent a moment ago. Wait a while before sending another.");

  const postId = createPost(u, { title, html: asHtml(text), groupId: g.id }, { quiet: true, staff: true });
  const url = `/posts/${postId}`;
  const people = reachOf(g);
  notify(
    people.map((x) => x.row.id),
    { kind: "groupMail", actorId: u.id, title: "📣 {group}: {title}", body: "{text}", vars: { group: g.name, title, text: text.slice(0, 160) }, url, noMail: true },
  );

  const out: LetterResult = { postId, mailed: 0, failed: [], missed: people.filter((x) => !x.reach.mail).map((x) => x.reach.user.name) };
  const origin = mailOrigin();
  if (!origin) return { ...out, missed: people.map((x) => x.reach.user.name) };
  const site = getSettings().siteName;
  for (const { row, reach } of people) {
    if (!reach.mail || !row.email) continue;
    const token = mailToken(row.id);
    try {
      await sendMail(
        groupLetterMail(userT(row.id), {
          to: row.email,
          site,
          origin,
          by: u.name,
          group: g.name,
          title,
          text,
          link: `${origin}${url}`,
          settings: `${origin}/settings/notifications`,
          unsubscribe: `${origin}/mail/unsubscribe/${token}`,
          oneClick: `${origin}/api/mail/unsubscribe/${token}`,
        }),
        site,
      );
      out.mailed++;
    } catch {
      out.failed.push(reach.user.name);
    }
  }
  return out;
}
