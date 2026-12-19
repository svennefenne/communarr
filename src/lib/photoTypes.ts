import type { UserSummary } from "./types";

/** Photo albums, as the pages show them (photos.ts makes them). */

export interface PhotoView {
  id: number;
  albumId: number;
  thumb: string;
  view: string;
  /** the whole (up to 4096 px): the viewer swaps to it when zoomed in */
  full: string;
  width: number;
  height: number;
  caption: string;
  takenAt: number | null;
  createdAt: number;
  by: UserSummary | null;
  /** yours, or you're one of the group's admins: you may take it away and change its caption */
  canEdit: boolean;
}

export interface AlbumCard {
  id: number;
  title: string;
  description: string;
  year: number | null;
  count: number;
  cover: { thumb: string; width: number; height: number } | null;
  /** a few more of its photos, for the card */
  peek: string[];
  /** who added photos, most first */
  people: UserSummary[];
  /** its photos' first and last day (when the camera says they were taken; null: none dated) */
  from: number | null;
  to: number | null;
  updatedAt: number;
}
