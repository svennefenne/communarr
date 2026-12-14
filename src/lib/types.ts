/** Types shared by the server and the browser. */

export type Role = "admin" | "moderator" | "member";
export type Presence = "auto" | "away" | "busy" | "invisible";
/** what others see */
export type LiveState = "online" | "away" | "busy" | "offline";

export interface UserSummary {
  id: number;
  username: string;
  name: string;
  avatar: string | null;
  accent: string;
  /** a ring around the picture (rings.ts: its name), or null */
  ring: string | null;
  role: Role;
  statusText: string;
  statusEmoji: string;
}

export interface ThemePrefs {
  scheme: string;
  mode: "dark" | "light" | "system";
  /** a custom theme (themes table) instead of the scheme */
  custom: number | null;
  wipes: boolean;
  motion: boolean;
  /** the site's sounds (Admin → Sounds): off for this member with the menu's switch; voice chat is never touched */
  sounds: boolean;
  /** text size: 90..125 (%) */
  textSize: number;
  /** compact lists */
  density: "comfy" | "compact";
  /** wide: the pages fill the screen, their side columns at its edges (else they stop at 1320px, the chat at 1480px) */
  wide: boolean;
  /** the middle in px (the front page's feed, the chat's room, a forum, polls, lists), when not wide (0: the standard, FEED_WIDTH.standard; FEED_WIDTH's range) */
  feedWidth: number;
  /** the header's sections as their icons, not their names (Home is always its house) */
  navIcons: boolean;
  /** the forum's front: its categories as cards, or as rows with their counts and latest post */
  forumView: "cards" | "list";
  /** the chat: who's in a room's voice shown under the room in the list (as on Discord), or in the room (a bar at its top, and in its members) */
  chatVoice: "list" | "room";
  /** the same look on all your devices (else each device keeps its own: lib/look.ts) */
  mirror: boolean;
}

export const NOTIFY_KINDS = {
  mention: "Someone mentions you",
  dm: "Direct messages",
  room: "New messages in your chat rooms",
  reply: "Comments on your posts, polls and events",
  forum: "Replies in forum threads you follow",
  invite: "Invitations (rooms, groups, events)",
  event: "Event reminders and changes",
  news: "News from the admins",
  poll: "Polls you voted in close",
  group: "Activity in your groups",
  groupMail: "Mailings from your groups' admins",
  reaction: "Reactions to your posts",
  listFill: "Someone fills in your list",
  listNew: "New lists",
  listRow: "Someone changes your row in a list",
  listEdit: "Changes to lists you're on",
  loan: "Borrowing and lending games",
  costs: "Shared costs: your part, and payments",
} as const;
export type NotifyKind = keyof typeof NOTIFY_KINDS;
/** for each kind: in the bell, as a push notification on your devices, and by mail while you're away */
export type NotifyPrefs = Record<NotifyKind, { app: boolean; push: boolean; mail: boolean }> & { quietFrom: string; quietTo: string };

export interface NotificationItem {
  id: number;
  kind: string;
  title: string;
  body: string;
  url: string;
  read: boolean;
  createdAt: number;
  actor: UserSummary | null;
}

/** What a server action returns: ok (maybe with data), or an error to show. */
export type ActionResult<T = unknown> = { ok: true; data: T } | { ok: false; error: string };

export interface Reaction {
  /** an emoji, or one of the site's own as ":name:" */
  emoji: string;
  count: number;
  mine: boolean;
  users: string[];
}

/** A board game on BoardGameGeek (bgg: in the editor). */
/** A post or a forum thread saved as a draft, as the list of drafts shows it. */
export interface DraftSummary {
  id: number;
  kind: DraftKind;
  /** where it was going: a post's "all", "me" or "g:<group id>"; a thread's "c:<category id>" */
  target: string;
  news: boolean;
  /** its title, or the start of its text */
  preview: string;
  updatedAt: number;
}

export type DraftKind = "post" | "thread";

/** A draft whole, to open in the composer (or the new thread's form). */
export interface PostDraft extends DraftSummary {
  title: string;
  html: string;
  cover: string | null;
  notifyAll: boolean;
}

/** A board game someone owns on BoardGameGeek, on their game shelf (as their collection there gives it). */
export interface ShelfGame {
  id: number;
  name: string;
  year: number | null;
  thumb: string | null;
  players: [number, number] | null;
  time: [number, number] | null;
  /** the average rating on BGG, 1–10, and the game's rank there */
  rating: number | null;
  rank: number | null;
  /** their own rating, 1–10 */
  mine: number | null;
  plays: number;
  /** when they last changed it in their collection (about when they got it) */
  added: number | null;
}

/** A game on a group's shelf as the group sees it: its average rating among us, how many rated it, how many want to play it. */
export interface GameStats {
  avg: number | null;
  rated: number;
  wants: number;
}

/** A game's box opened on a shelf: who owns it, who rated it what (on BGG, for those who haven't here), who wants to play it, and the viewer's own. */
export interface GameTalk {
  owners: UserSummary[];
  ratings: { user: UserSummary; rating: number; fromBgg: boolean }[];
  avg: number | null;
  wants: UserSummary[];
  mine: { rating: number | null; bggRating: number | null; want: boolean };
}

/** A game brought to an event: the game (off the bringer's shelf), who brings it, how many of those coming want to play it, and whether it's the viewer's. */
export interface BroughtGame {
  game: ShelfGame;
  by: UserSummary;
  wants: number;
  mine: boolean;
}

/** A coming event a game could be brought to (from its box), and whether it's on its way there. */
export interface BringOption {
  id: number;
  title: string;
  startAt: number;
  allDay: boolean;
  bringing: boolean;
}

export type LoanStatus = "asked" | "lent" | "declined" | "returned" | "cancelled";

/** A game lent (or asked for) off someone's shelf. */
export interface GameLoan {
  id: number;
  gameId: number;
  game: string;
  owner: UserSummary;
  borrower: UserSummary;
  status: LoanStatus;
  askedAt: number;
  /** when it was lent (or answered) */
  since: number | null;
}

/** A member's game shelf: their name on BGG, and how fetching their collection went (pending: not in yet; unknown: no such user on BGG) */
export interface ShelfAccount {
  username: string;
  status: "pending" | "ok" | "unknown" | "error";
  games: number;
  fetchedAt: number | null;
}

export interface BggGame {
  id: number;
  name: string;
  year: number | null;
  /** BGG's pictures (their image server) */
  thumb: string | null;
  image: string | null;
  players: [number, number] | null;
  /** playing time in minutes, from–to */
  time: [number, number] | null;
  age: number | null;
  /** complexity, 1–5 */
  weight: number | null;
  /** average rating, 1–10 */
  rating: number | null;
  usersRated: number;
  rank: number | null;
}

/** bgg: in the editor: off, a link to a search on BGG (no token yet), or games suggested and shown */
export type BggMode = "off" | "search" | "full";

/** One of the site's own emoji: written :name:, shown as its picture. */
export interface CustomEmoji {
  name: string;
  url: string;
  animated: boolean;
  /** who added it (null: they're gone) */
  by: number | null;
  byName: string | null;
  /** one of Google's animated Noto Emoji (CC BY 4.0: the site credits them) */
  noto: boolean;
}
