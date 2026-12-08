import type { UserSummary } from "./types";

/** What a section's head shows (sections.ts makes it; SectionHead draws it). */
export interface SectionHeadData {
  /** its address: /<address> */
  address: string;
  name: string;
  tagline: string;
  banner: string | null;
  avatar: string | null;
  color: string;
  groupSlug: string;
  members: UserSummary[];
  memberCount: number;
  /** the next thing the group has planned */
  next: { id: number; title: string; startAt: number; endAt: number } | null;
  forum: boolean;
  chat: boolean;
  photos: number;
  /** not open to its members yet: only the site's admins see it, to try it out */
  trying: boolean;
}
