import { Bookmark, CalendarDays, House, ListChecks, MessageCircle, MessagesSquare, Newspaper, Palette, Settings, ShieldCheck, UserRound, Users, UsersRound, Vote, type LucideIcon } from "lucide-react";
import type { Features } from "@/lib/bootTypes";

export interface Section {
  href: string;
  label: string;
  icon: LucideIcon;
  feature?: keyof Features;
  exact?: boolean;
  /** in the header, its icon instead of its name (the name still said to screen readers, and on hover) */
  iconOnly?: boolean;
  /** other pages that are its too (theirs and the ones under them) */
  also?: string[];
}

/** Polls and lists: one place, on the polls page (the lists page leads there), shown while either is on. Shared costs of their own are there too (/costs). */
const POLLS_LISTS: Section = { href: "/polls", label: "Polls & lists", icon: Vote, also: ["/lists", "/costs"] };

/** The place for polls and lists, named after what's switched on (null: neither). */
export function pollsAndLists(f: Pick<Features, "polls" | "lists">): Section | null {
  if (f.polls && f.lists) return POLLS_LISTS;
  if (f.polls) return { ...POLLS_LISTS, label: "Polls" };
  if (f.lists) return { ...POLLS_LISTS, label: "Lists", icon: ListChecks };
  return null;
}

/** The sections in the header, in its order (the phone's bottom bar has its own: barSections). */
export const SECTIONS: Section[] = [
  { href: "/", label: "Home", icon: House, exact: true, iconOnly: true },
  { href: "/groups", label: "Groups", icon: UsersRound, feature: "groups" },
  { href: "/forum", label: "Forum", icon: MessagesSquare, feature: "forum" },
  { href: "/chat", label: "Chat", icon: MessageCircle, feature: "chat" },
  { href: "/calendar", label: "Calendar", icon: CalendarDays, feature: "calendar" },
  POLLS_LISTS,
];

/** More places, in the drawer. */
export const MORE: Section[] = [
  { href: "/news", label: "News", icon: Newspaper, feature: "news" },
  { href: "/members", label: "Members", icon: Users },
  { href: "/me", label: "My stuff", icon: UserRound },
  { href: "/saved", label: "Saved", icon: Bookmark },
  { href: "/settings/theme", label: "Theme", icon: Palette },
  { href: "/settings", label: "Settings", icon: Settings, exact: true },
];

export const ADMIN: Section = { href: "/admin", label: "Admin", icon: ShieldCheck };

/** switched on, and named after what's on */
function on(list: Section[], features: Features) {
  return list.flatMap((s) => (s === POLLS_LISTS ? (pollsAndLists(features) ?? []) : !s.feature || features[s.feature] ? s : []));
}

export function visibleSections(features: Features) {
  return on(SECTIONS, features);
}

/** the phone's bottom bar, in its order (one that's switched off makes room for the next in the header's order) */
const BAR = ["/", "/groups", "/chat", "/calendar"];

/** The phone's bottom bar: Home, Groups, Chat, Calendar (the rest, the forum too, are under More), then More. */
export function barSections(features: Features) {
  const on = visibleSections(features);
  const first = BAR.map((href) => on.find((s) => s.href === href)).filter((s): s is Section => !!s);
  return [...first, ...on.filter((s) => !BAR.includes(s.href))].slice(0, 4);
}

/** Every place in the menus that's switched on (the editor's Link offers them). */
export function allSections(features: Features) {
  return on([...SECTIONS, ...MORE], features);
}

export function isActive(s: Section, pathname: string) {
  if (s.exact) return pathname === s.href;
  return [s.href, ...(s.also ?? [])].some((h) => pathname === h || pathname.startsWith(h + "/"));
}

/** Pages that are only their window (no header, frame or bars). */
export function isBare(pathname: string) {
  return pathname === "/login" || pathname === "/setup" || pathname === "/signup" || pathname === "/forgot" || pathname.startsWith("/invite/") || pathname.startsWith("/reset/") || pathname.startsWith("/mail/");
}

/** Where each section's live dot comes from. */
export const CHAT_HREF = "/chat";
