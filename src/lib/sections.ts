import "server-only";
import { db } from "./db";
import { UserError } from "./errors";
import { canSeeGroup, canSeeSection, groupInfo, groupRow, type GroupRow } from "./groups";
import { upcoming } from "./events";
import { photoCount } from "./photos";
import { getSettings } from "./settings";
import { canSeeCategory, type CategoryRow } from "./forum";
import { canSee as canSeeRoom, room, type RoomRow } from "./chat";
import { broadcast } from "./hub";
import type { User } from "./users";
import type { SectionLink } from "./bootTypes";
import type { SectionHeadData } from "./sectionTypes";

/**
 * A group as a section of its own in the menu, for its members: one place for everything that's
 * the group's (its chat, its forum, its photo albums, its events), and for things that stay where
 * they are elsewhere but belong with it too (a forum category, a chat room, another group): they're
 * shown there as well, not moved. Its address is /<section> (the group's slug, unless a page of the
 * site's already has it). Only site admins make a group a section; at first only they see it, to try
 * it out, until they open it to its members.
 */

export interface SectionLinks {
  categories: number[];
  rooms: number[];
  groups: number[];
}

/** the site's own pages, which a section's address can't be */
const RESERVED = new Set([
  "actions", "admin", "api", "cal", "calendar", "chat", "costs", "events", "forgot", "forum", "go", "groups", "icons", "invite", "lists", "login", "mail", "me", "media", "members",
  "news", "notifications", "offline", "polls", "posts", "reset", "saved", "search", "settings", "setup", "signup", "u", "voice", "sw.js", "manifest.webmanifest", "favicon.ico", "robots.txt",
]);

export function sectionLinks(g: Pick<GroupRow, "section_json">): SectionLinks {
  try {
    const j = JSON.parse(g.section_json || "{}") as Partial<SectionLinks>;
    const ids = (a: unknown) => (Array.isArray(a) ? a.map(Number).filter((n) => Number.isInteger(n) && n > 0) : []);
    return { categories: ids(j.categories), rooms: ids(j.rooms), groups: ids(j.groups) };
  } catch {
    return { categories: [], rooms: [], groups: [] };
  }
}

/** The group behind a section's address. */
export function sectionRow(address: string): GroupRow | null {
  return (db().prepare("select * from groups where section = ? collate nocase").get(address) as GroupRow | undefined) ?? null;
}

const color = (g: Pick<GroupRow, "color">) => g.color || "#2f7088";

/** The sections in someone's menu: the groups they're in that are sections (not yet open: the admins'). */
export function sectionsFor(u: User): SectionLink[] {
  const rows = db().prepare("select g.* from groups g join group_members m on m.group_id = g.id and m.user_id = ? where g.section is not null and (g.section_open = 1 or ?) order by g.name collate nocase").all(u.id, u.isAdmin ? 1 : 0) as GroupRow[];
  return rows.map((g) => ({ href: `/${g.section}`, name: g.name, avatar: g.avatar, color: color(g) }));
}

/** What a section gathers that someone may see: its forum categories, its chat rooms, its groups (its own first). */
export function sectionParts(u: User, g: GroupRow): { categories: CategoryRow[]; rooms: RoomRow[]; groups: GroupRow[] } {
  const links = sectionLinks(g);
  const cats = db().prepare("select * from forum_categories where group_id = ? order by position, name").all(g.id) as CategoryRow[];
  for (const id of links.categories) {
    const c = db().prepare("select * from forum_categories where id = ?").get(id) as CategoryRow | undefined;
    if (c && !cats.some((x) => x.id === c.id)) cats.push(c);
  }
  const rooms = db().prepare("select * from rooms where group_id = ? and archived = 0 order by id = ? desc, position, id").all(g.id, g.room_id ?? 0) as RoomRow[];
  for (const id of links.rooms) {
    const r = room(id);
    if (r && !r.archived && r.kind !== "dm" && !rooms.some((x) => x.id === r.id)) rooms.push(r);
  }
  const groups = [g];
  for (const id of links.groups) {
    const x = groupRow(id);
    if (x && !groups.some((y) => y.id === x.id)) groups.push(x);
  }
  return {
    categories: cats.filter((c) => canSeeCategory(u, c)),
    rooms: rooms.filter((r) => canSeeRoom(u, r)),
    groups: groups.filter((x) => canSeeGroup(u, x)),
  };
}

/** What a site admin can link to a section (Group settings → Section): every forum category, room and group but the group's own. */
export function linkChoices(g: GroupRow) {
  return {
    categories: db().prepare("select id, name from forum_categories where group_id is null or group_id != ? order by position, name").all(g.id) as { id: number; name: string }[],
    rooms: db().prepare("select id, name, emoji from rooms where kind != 'dm' and archived = 0 and (group_id is null or group_id != ?) order by name collate nocase").all(g.id) as { id: number; name: string; emoji: string }[],
    groups: db().prepare("select id, name from groups where id != ? order by name collate nocase").all(g.id) as { id: number; name: string }[],
  };
}

function freeAddress(g: GroupRow): string {
  const base = g.slug.toLowerCase();
  const taken = (a: string) => RESERVED.has(a) || !!db().prepare("select 1 from groups where section = ? collate nocase and id != ?").get(a, g.id);
  if (!taken(base)) return base;
  for (let i = 2; ; i++) if (!taken(`${base}-${i}`)) return `${base}-${i}`;
}

/** Make a group a section (or not), open it to its members (or only the admins, to try it), and choose what else it gathers. Site admins only. */
export function setSection(u: User, groupId: number, o: { on: boolean; open?: boolean; links?: SectionLinks }) {
  if (!u.isAdmin) throw new UserError("Only admins can do that.");
  const g = groupRow(groupId);
  if (!g) throw new UserError("That group is gone.");
  const links = o.links ? { categories: [...new Set(o.links.categories.map(Number))], rooms: [...new Set(o.links.rooms.map(Number))], groups: [...new Set(o.links.groups.map(Number))].filter((id) => id !== g.id) } : sectionLinks(g);
  const address = o.on ? (g.section ?? freeAddress(g)) : null;
  const open = o.open ?? !!g.section_open;
  db().prepare("update groups set section = ?, section_json = ?, section_open = ? where id = ?").run(address, JSON.stringify(links), open ? 1 : 0, g.id);
  // (everyone's menu: the members' gains or loses it)
  broadcast("refresh", {});
  return address;
}

/** The section at an address, where someone may see it (else null). */
export function sectionFor(u: User, address: string): GroupRow | null {
  const g = sectionRow(decodeURIComponent(address));
  return g && canSeeSection(u, g) && getSettings().features.groups ? g : null;
}

/** What its head shows. */
export function sectionHead(u: User, g: GroupRow): SectionHeadData {
  const s = getSettings();
  const parts = sectionParts(u, g);
  const info = groupInfo(u, g, true);
  const next = upcoming(u, 1, { groupId: g.id })[0];
  return {
    address: g.section!,
    name: g.name,
    tagline: g.tagline,
    banner: g.banner,
    avatar: g.avatar,
    color: info.color,
    groupSlug: g.slug,
    members: info.members,
    memberCount: info.memberCount,
    next: next ? { id: next.id, title: next.title, startAt: next.startAt, endAt: next.endAt } : null,
    forum: s.features.forum && parts.categories.length > 0,
    chat: s.features.chat && parts.rooms.length > 0,
    photos: photoCount(g.id),
    trying: !g.section_open,
  };
}
