import "server-only";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import sharp, { type Metadata, type OutputInfo } from "sharp";
import { db, now, tx, UPLOAD_DIR } from "./db";
import { UserError } from "./errors";
import { canManageGroup, groupRow, inSection, type GroupRow } from "./groups";
import { cleanLine } from "./sanitize";
import { getSettings } from "./settings";
import { summaries, type User } from "./users";
import type { UserSummary } from "./types";
import type { AlbumCard, PhotoView } from "./photoTypes";
export type { AlbumCard, PhotoView } from "./photoTypes";

/**
 * A group's photo albums (shown in its section): folders like "Summer 2017" that its members fill
 * with photos. Each photo is kept in three sizes, all WebP, turned the right way up and without the
 * camera's metadata (no GPS): the whole (up to 4096 px, what Download gives), one for the viewer
 * (2048 px) and one for the grid (720 px). When it was taken is read from the camera's EXIF first, so
 * an album can be shown day by day. The group's admins make, rename and delete albums; its members
 * add photos and take away their own.
 */

export interface AlbumRow {
  id: number;
  group_id: number;
  title: string;
  description: string;
  year: number | null;
  cover_id: number | null;
  created_by: number | null;
  created_at: number;
  updated_at: number;
}

export interface PhotoRow {
  id: number;
  album_id: number;
  user_id: number | null;
  file: string;
  view: string;
  thumb: string;
  width: number;
  height: number;
  size: number;
  caption: string;
  name: string;
  taken_at: number | null;
  created_at: number;
}

export class PhotoError extends UserError {}

const url = (rel: string) => `/media/${rel.split(path.sep).join("/")}`;

export function albumRow(id: number): AlbumRow | null {
  return (db().prepare("select * from albums where id = ?").get(id) as AlbumRow | undefined) ?? null;
}

export function photoRow(id: number): PhotoRow | null {
  return (db().prepare("select * from photos where id = ?").get(id) as PhotoRow | undefined) ?? null;
}

/** The group's members see its albums and add photos, once its section is open to them (and the site's admins, who look after everything). */
export function canAddPhotos(u: User, g: GroupRow) {
  return inSection(u, g);
}
export const canSeePhotos = canAddPhotos;

/** A photo's album and group, where someone may see it (else null). */
export function photoFor(u: User, photoId: number): { p: PhotoRow; a: AlbumRow; g: GroupRow } | null {
  const p = photoRow(photoId);
  const a = p ? albumRow(p.album_id) : null;
  const g = a ? groupRow(a.group_id) : null;
  return p && a && g && canSeePhotos(u, g) ? { p, a, g } : null;
}

/** A file name from an album's title and a number: "Summer 2017 012.jpg". */
export function photoFileName(album: string, n: number, of: number) {
  const base = album.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim() || "photo";
  return `${base} ${String(n).padStart(Math.max(2, String(of).length), "0")}.jpg`;
}

/**
 * A photo as a JPEG to download (its whole size), with when it was taken written back into it, so a
 * phone's or computer's photos put it in its place.
 */
export async function photoJpeg(p: PhotoRow): Promise<Buffer> {
  let img = sharp(path.join(UPLOAD_DIR, p.file));
  if (p.taken_at) {
    const wall = new Date(p.taken_at + zoneOffset(p.taken_at, getSettings().timezone));
    const two = (n: number) => String(n).padStart(2, "0");
    const stamp = `${wall.getUTCFullYear()}:${two(wall.getUTCMonth() + 1)}:${two(wall.getUTCDate())} ${two(wall.getUTCHours())}:${two(wall.getUTCMinutes())}:${two(wall.getUTCSeconds())}`;
    img = img.withExif({ IFD0: { DateTime: stamp }, IFD2: { DateTimeOriginal: stamp, DateTimeDigitized: stamp } });
  }
  return img.jpeg({ quality: 90, mozjpeg: true }).toBuffer();
}

/** A group's albums, the newest year first (those without one after, the newest made first). */
export function albumsOf(u: User, groupId: number): AlbumCard[] {
  const rows = db().prepare("select * from albums where group_id = ? order by year is null, year desc, created_at desc").all(groupId) as AlbumRow[];
  return rows.map((a) => albumCard(a));
}

function albumCard(a: AlbumRow): AlbumCard {
  // (its days: when its photos were taken; those the camera didn't date don't count)
  const s = db().prepare("select count(*) n, min(taken_at) a, max(taken_at) b from photos where album_id = ?").get(a.id) as { n: number; a: number | null; b: number | null };
  const cover = (a.cover_id ? (db().prepare("select * from photos where id = ? and album_id = ?").get(a.cover_id, a.id) as PhotoRow | undefined) : undefined) ?? (db().prepare("select * from photos where album_id = ? order by coalesce(taken_at, created_at), id limit 1").get(a.id) as PhotoRow | undefined);
  const peek = (db().prepare("select thumb from photos where album_id = ? and id != ? order by created_at desc, id desc limit 3").all(a.id, cover?.id ?? 0) as { thumb: string }[]).map((r) => url(r.thumb));
  const who = db().prepare("select user_id id, count(*) n from photos where album_id = ? and user_id is not null group by user_id order by n desc limit 8").all(a.id) as { id: number; n: number }[];
  const people = summaries(who.map((w) => w.id));
  return {
    id: a.id,
    title: a.title,
    description: a.description,
    year: a.year,
    count: s.n,
    cover: cover ? { thumb: url(cover.thumb), width: cover.width, height: cover.height } : null,
    peek,
    people: who.map((w) => people.get(w.id)!).filter(Boolean),
    from: s.a,
    to: s.b,
    updatedAt: a.updated_at,
  };
}

export function albumCardOf(id: number): AlbumCard | null {
  const a = albumRow(id);
  return a ? albumCard(a) : null;
}

/** An album's photos in the order they were taken (those the camera didn't date, as they were added, last). */
export function photosOf(u: User, a: AlbumRow): PhotoView[] {
  const g = groupRow(a.group_id);
  const manage = !!g && canManageGroup(u, g);
  const rows = db().prepare("select * from photos where album_id = ? order by taken_at is null, taken_at, created_at, id").all(a.id) as PhotoRow[];
  const people = summaries(rows.map((r) => r.user_id!).filter(Boolean));
  return rows.map((r) => toView(r, people, manage || r.user_id === u.id));
}

function toView(r: PhotoRow, people: Map<number, UserSummary>, canEdit: boolean): PhotoView {
  return {
    id: r.id,
    albumId: r.album_id,
    thumb: url(r.thumb),
    view: url(r.view),
    full: url(r.file),
    width: r.width,
    height: r.height,
    caption: r.caption,
    takenAt: r.taken_at,
    createdAt: r.created_at,
    by: r.user_id ? (people.get(r.user_id) ?? null) : null,
    canEdit,
  };
}

/** The newest photos in a group's albums (for its section's front). */
export function recentPhotos(u: User, groupId: number, limit = 12): (PhotoView & { album: string })[] {
  const rows = db().prepare("select p.*, a.title album from photos p join albums a on a.id = p.album_id where a.group_id = ? order by p.created_at desc, p.id desc limit ?").all(groupId, limit) as (PhotoRow & { album: string })[];
  const people = summaries(rows.map((r) => r.user_id!).filter(Boolean));
  return rows.map((r) => ({ ...toView(r, people, false), album: r.album }));
}

export function photoCount(groupId: number): number {
  return (db().prepare("select count(*) n from photos p join albums a on a.id = p.album_id where a.group_id = ?").get(groupId) as { n: number }).n;
}

// ── albums ──

/** A year in a title ("Summer 2017"), for the order of the albums. */
export function yearIn(title: string): number | null {
  const m = title.match(/(?:^|\D)((?:19|20)\d\d)(?:\D|$)/);
  return m ? Number(m[1]) : null;
}

function cleanYear(y: unknown): number | null {
  const n = Number(y);
  return Number.isInteger(n) && n >= 1900 && n <= 2200 ? n : null;
}

export function createAlbum(u: User, groupId: number, o: { title: string; description?: string; year?: number | null }): number {
  const g = groupRow(groupId);
  if (!g || !canManageGroup(u, g)) throw new PhotoError("Only the group's admins can make albums.");
  const title = cleanLine(o.title, 80);
  if (!title) throw new PhotoError("Give the album a name.");
  const t = now();
  return Number(
    db()
      .prepare("insert into albums (group_id, title, description, year, created_by, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?)")
      .run(g.id, title, cleanLine(o.description, 300), o.year === undefined ? yearIn(title) : cleanYear(o.year), u.id, t, t).lastInsertRowid,
  );
}

function managed(u: User, albumId: number): { a: AlbumRow; g: GroupRow } {
  const a = albumRow(albumId);
  const g = a ? groupRow(a.group_id) : null;
  if (!a || !g) throw new PhotoError("That album is gone.");
  if (!canManageGroup(u, g)) throw new PhotoError("Only the group's admins can change albums.");
  return { a, g };
}

export function updateAlbum(u: User, albumId: number, o: { title?: string; description?: string; year?: number | null }) {
  const { a } = managed(u, albumId);
  const title = o.title !== undefined ? cleanLine(o.title, 80) || a.title : a.title;
  db()
    .prepare("update albums set title = ?, description = ?, year = ?, updated_at = ? where id = ?")
    .run(title, o.description !== undefined ? cleanLine(o.description, 300) : a.description, o.year !== undefined ? cleanYear(o.year) : a.year, now(), a.id);
}

export function deleteAlbum(u: User, albumId: number) {
  const { a } = managed(u, albumId);
  const rows = db().prepare("select * from photos where album_id = ?").all(a.id) as PhotoRow[];
  db().prepare("delete from albums where id = ?").run(a.id);
  for (const r of rows) removeFiles(r);
}

export function setCover(u: User, albumId: number, photoId: number) {
  const { a } = managed(u, albumId);
  if (!db().prepare("select 1 from photos where id = ? and album_id = ?").get(photoId, a.id)) throw new PhotoError("That photo is gone.");
  db().prepare("update albums set cover_id = ?, updated_at = ? where id = ?").run(photoId, now(), a.id);
}

// ── photos ──

function canEditPhoto(u: User, p: PhotoRow): boolean {
  if (p.user_id === u.id) return true;
  const a = albumRow(p.album_id);
  const g = a ? groupRow(a.group_id) : null;
  return !!g && canManageGroup(u, g);
}

export function setCaption(u: User, photoId: number, caption: string) {
  const p = photoRow(photoId);
  if (!p) throw new PhotoError("That photo is gone.");
  if (!canEditPhoto(u, p)) throw new PhotoError("Only whoever added it (or the group's admins) can change that.");
  db().prepare("update photos set caption = ? where id = ?").run(cleanLine(caption, 300), p.id);
}

export function deletePhoto(u: User, photoId: number) {
  const p = photoRow(photoId);
  if (!p) return;
  if (!canEditPhoto(u, p)) throw new PhotoError("Only whoever added it (or the group's admins) can take it away.");
  tx(() => {
    db().prepare("update albums set cover_id = null where cover_id = ?").run(p.id);
    db().prepare("delete from photos where id = ?").run(p.id);
  });
  removeFiles(p);
}

function removeFiles(p: Pick<PhotoRow, "file" | "view" | "thumb">) {
  for (const f of [p.file, p.view, p.thumb]) fs.rmSync(path.join(UPLOAD_DIR, f), { force: true });
}

/** Every photo file of a group's (before the group goes: its albums go with it, their files don't by themselves). */
export function removeGroupPhotos(groupId: number) {
  const rows = db().prepare("select p.file, p.view, p.thumb from photos p join albums a on a.id = p.album_id where a.group_id = ?").all(groupId) as PhotoRow[];
  for (const r of rows) removeFiles(r);
}

const ALLOWED = new Set(["jpeg", "png", "webp", "gif", "avif", "heif", "tiff"]);
const MAX_PIXELS = 200_000_000;

/** Add a photo to an album: its three sizes, and when it was taken. */
export async function addPhoto(u: User, albumId: number, buf: Buffer, name: string): Promise<PhotoView> {
  const a = albumRow(albumId);
  const g = a ? groupRow(a.group_id) : null;
  if (!a || !g) throw new PhotoError("That album is gone.");
  if (!canAddPhotos(u, g)) throw new PhotoError("Join the group to add photos.");
  let meta: Metadata;
  try {
    meta = await sharp(buf, { limitInputPixels: MAX_PIXELS }).metadata();
  } catch {
    throw new PhotoError(/\.hei[cf]$/i.test(name) ? "iPhone photos in HEIC can't be read here: share them as JPEG (or set the camera to Most Compatible)." : "That isn't a picture we can use (JPEG, PNG, WebP, GIF or AVIF).");
  }
  if (!meta.format || !ALLOWED.has(meta.format)) throw new PhotoError("That isn't a picture we can use (JPEG, PNG, WebP, GIF or AVIF).");
  const taken = meta.exif ? exifTaken(meta.exif, getSettings().timezone) : null;

  const id = crypto.randomBytes(12).toString("base64url");
  const rel = path.join("photo", String(a.id));
  fs.mkdirSync(path.join(/*turbopackIgnore: true*/ UPLOAD_DIR, rel), { recursive: true });
  let whole: { data: Buffer; info: OutputInfo };
  try {
    // (the first frame of an animated one; turned the way the camera says)
    whole = await sharp(buf, { limitInputPixels: MAX_PIXELS }).rotate().resize(4096, 4096, { fit: "inside", withoutEnlargement: true }).webp({ quality: 86, effort: 4 }).toBuffer({ resolveWithObject: true });
  } catch {
    throw new PhotoError(/\.hei[cf]$/i.test(name) ? "iPhone photos in HEIC can't be read here: share them as JPEG (or set the camera to Most Compatible)." : "That picture couldn't be read.");
  }
  const view = await sharp(whole.data).resize(2048, 2048, { fit: "inside", withoutEnlargement: true }).webp({ quality: 82, effort: 4 }).toBuffer();
  const thumb = await sharp(whole.data).resize(720, 720, { fit: "inside", withoutEnlargement: true }).webp({ quality: 76, effort: 4 }).toBuffer();
  const files = { file: path.join(rel, `${id}.webp`), view: path.join(rel, `${id}.v.webp`), thumb: path.join(rel, `${id}.t.webp`) };
  fs.writeFileSync(path.join(UPLOAD_DIR, files.file), whole.data);
  fs.writeFileSync(path.join(UPLOAD_DIR, files.view), view);
  fs.writeFileSync(path.join(UPLOAD_DIR, files.thumb), thumb);
  const t = now();
  const pid = Number(
    db()
      .prepare("insert into photos (album_id, user_id, file, view, thumb, width, height, size, name, taken_at, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(a.id, u.id, files.file, files.view, files.thumb, whole.info.width, whole.info.height, whole.data.length + view.length + thumb.length, name.slice(0, 160), taken, t).lastInsertRowid,
  );
  db().prepare("update albums set updated_at = ? where id = ?").run(t, a.id);
  return toView(photoRow(pid)!, summaries([u.id]), true);
}

/** The photo files nothing points at any more (left by a crash halfway): their names, under photo/. */
export function strayPhotoFiles(olderThan: number): string[] {
  const dir = path.join(UPLOAD_DIR, "photo");
  if (!fs.existsSync(dir)) return [];
  const known = new Set<string>();
  for (const r of db().prepare("select file, view, thumb from photos").all() as PhotoRow[]) for (const f of [r.file, r.view, r.thumb]) known.add(path.normalize(f));
  const out: string[] = [];
  for (const album of fs.readdirSync(dir)) {
    const ad = path.join(dir, album);
    if (!fs.statSync(ad).isDirectory()) continue;
    for (const f of fs.readdirSync(ad)) {
      const rel = path.join("photo", album, f);
      if (!known.has(rel) && fs.statSync(path.join(ad, f)).mtimeMs < olderThan) out.push(rel);
    }
  }
  return out;
}

export function photoStats(): { n: number; bytes: number } {
  return db().prepare("select count(*) n, coalesce(sum(size), 0) bytes from photos").get() as { n: number; bytes: number };
}

// ── when it was taken (EXIF) ──

/**
 * When a photo was taken, from its EXIF (DateTimeOriginal, else when it was digitised, else the
 * file's own time). The camera writes the time on its clock; with no offset beside it, that's taken
 * as the site's time zone.
 */
export function exifTaken(exif: Buffer, timeZone: string): number | null {
  try {
    let o = 0;
    if (exif.subarray(0, 6).toString("latin1") === "Exif\0\0") o = 6;
    const le = exif.subarray(o, o + 2).toString("latin1") === "II";
    const u16 = (p: number) => (le ? exif.readUInt16LE(o + p) : exif.readUInt16BE(o + p));
    const u32 = (p: number) => (le ? exif.readUInt32LE(o + p) : exif.readUInt32BE(o + p));
    const ifd = (start: number): Map<number, { type: number; count: number; at: number }> => {
      const m = new Map<number, { type: number; count: number; at: number }>();
      const n = u16(start);
      for (let i = 0; i < n; i++) {
        const e = start + 2 + i * 12;
        const count = u32(e + 4);
        const type = u16(e + 2);
        const size = type === 2 || type === 1 || type === 7 ? count : type === 3 ? count * 2 : count * 4;
        m.set(u16(e), { type, count, at: size <= 4 ? e + 8 : u32(e + 8) });
      }
      return m;
    };
    const ascii = (e?: { type: number; count: number; at: number }) => (e && e.type === 2 ? exif.subarray(o + e.at, o + e.at + e.count).toString("latin1").replace(/\0.*$/, "").trim() : "");
    const ifd0 = ifd(u32(4));
    const exifAt = ifd0.get(0x8769);
    const sub = exifAt ? ifd(u32(exifAt.at)) : new Map();
    const pairs: [number, number][] = [
      [0x9003, 0x9011],
      [0x9004, 0x9012],
    ];
    for (const [tag, off] of pairs) {
      const at = parseExifDate(ascii(sub.get(tag)), ascii(sub.get(off)), timeZone);
      if (at) return at;
    }
    return parseExifDate(ascii(ifd0.get(0x0132)), ascii(sub.get(0x9010)), timeZone);
  } catch {
    return null;
  }
}

function parseExifDate(s: string, offset: string, timeZone: string): number | null {
  const m = s.match(/^(\d{4}):(\d\d):(\d\d)[ T](\d\d):(\d\d):(\d\d)/);
  if (!m) return null;
  const [y, mo, d, h, mi, se] = m.slice(1).map(Number);
  if (y < 1900 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const wall = Date.UTC(y, mo - 1, d, h, mi, se);
  const off = offset.match(/^([+-])(\d\d):(\d\d)$/);
  let at: number;
  if (off) at = wall - (off[1] === "-" ? -1 : 1) * (Number(off[2]) * 60 + Number(off[3])) * 60_000;
  else {
    // the site's time zone at that time (twice: the offset can differ either side of a change)
    at = wall - zoneOffset(wall, timeZone);
    at = wall - zoneOffset(at, timeZone);
  }
  // (a camera with no clock set says 1970, or the future)
  return at > Date.UTC(1990, 0, 1) && at < now() + 2 * 86_400_000 ? at : null;
}

/** How far a time zone is ahead of UTC at a moment, in ms. */
function zoneOffset(at: number, timeZone: string): number {
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(at).map((x) => [x.type, x.value]));
    return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second)) - Math.floor(at / 1000) * 1000;
  } catch {
    return 0;
  }
}
