import type { Clock } from "./clock";
import type { AppRelease, Platform } from "./apps";
import type { SoundSettings } from "./sounds";
import type { Lang, Own } from "./i18n";
import type { BggMode, CustomEmoji, Presence, ThemePrefs, UserSummary } from "./types";

export interface Me extends UserSummary {
  isAdmin: boolean;
  isMod: boolean;
  presence: Presence;
  theme: ThemePrefs;
  /** the groups they're in (when the page loaded) */
  groups: number[];
  /** their groups that are sections of their own in the menu (sections.ts) */
  sections: SectionLink[];
}

/** a group's own section in the menu, at /<section> */
export interface SectionLink {
  href: string;
  name: string;
  avatar: string | null;
  color: string;
}

export interface Features {
  forum: boolean;
  polls: boolean;
  lists: boolean;
  calendar: boolean;
  groups: boolean;
  chat: boolean;
  voice: boolean;
  news: boolean;
}

export interface SiteInfo {
  /** the viewer's language (their own choice, else the site's) */
  lang: Lang;
  /** the admin's own wording for that language (Admin → Texts) */
  texts: Own;
  name: string;
  /** the admin's own logo, in place of the stripes (null: the stripes) */
  logo: string | null;
  tagline: string;
  footer: string;
  features: Features;
  /** what this member may start (emojis: add the site's own) */
  can: { groups: boolean; rooms: boolean; events: boolean; polls: boolean; news: boolean; emojis: boolean; lists: boolean };
  /** the site's own emoji (logged in only) */
  emojis: CustomEmoji[];
  /** Google's animated emoji to pick from when adding one (Admin → Features & permissions) */
  emojiLibrary: boolean;
  /** bgg: in the editor (board games on BoardGameGeek) */
  bgg: BggMode;
  allowCustomThemes: boolean;
  vapidKey: string | null;
  maxUploadMb: number;
  announcement: { text: string; style: "info" | "warn" | "party"; id: number } | null;
  registration: "invite" | "open" | "closed";
  /** 24-hour or 12-hour times, and the first day of the week */
  clock: Clock;
  /** the server's own Android app to download (/friends-0.1.0.apk), or null: the one on GitHub */
  androidApp: string | null;
  /** the desktop app to download for each kind of computer: the server's own copy, else Communarr's */
  desktopApps: Record<Platform, string>;
  /** each of the apps' newest version (by the app's name, lower case, and kind), for an app to offer an update */
  apps: AppRelease[];
  /** the site's sounds (Admin → Sounds; logged in only) */
  sounds: SoundSettings | null;
}

export interface Boot {
  me: Me | null;
  site: SiteInfo;
  /** rooms: each room's unread messages; chat: how many rooms have some; dms: the direct messages among them */
  counts: { notifications: number; chat: number; rooms: Record<number, number>; dms: number[] };
}
