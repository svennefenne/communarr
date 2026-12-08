"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, CircleAlert, Download, ImagePlus, Pencil, Trash2, Upload, X } from "lucide-react";
import type { AlbumCard, PhotoView } from "@/lib/photoTypes";
import { useApp, useT, useToast } from "@/components/app/AppProvider";
import { clientT } from "@/lib/i18n";
import { Avatar } from "@/components/ui/Avatar";
import { Empty, useConfirm } from "@/components/ui/ui";
import { deleteAlbumAction } from "@/app/actions/photos";
import { AlbumForm } from "./AlbumForm";
import { DayRange } from "./AlbumCards";
import { Lightbox } from "./Lightbox";

interface Upload {
  key: string;
  name: string;
  preview: string;
  state: "waiting" | "sending" | "done" | "failed";
  error?: string;
}

const byTaken = (a: PhotoView, b: PhotoView) => (a.takenAt == null ? 1 : 0) - (b.takenAt == null ? 1 : 0) || (a.takenAt ?? a.createdAt) - (b.takenAt ?? b.createdAt) || a.id - b.id;

/** The day a time falls on, in a time zone: "2017-07-15" */
function dayKey(at: number, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/**
 * An album: its photos in rows of the same height, day by day when they span several ("Day 3 ·
 * Monday 17 July", by when the camera says they were taken; the undated last), each opening in the
 * viewer. Its members add photos with the button or by dropping them on the page: three go up at a
 * time, with how far it's got in a tray at the bottom.
 */
export function AlbumView({
  album,
  card,
  initial,
  base,
  groupId,
  canAdd,
  manage,
  timeZone,
}: {
  album: { id: number; title: string; description: string; year: number | null; coverId: number | null };
  card: AlbumCard;
  initial: PhotoView[];
  base: string;
  groupId: number;
  canAdd: boolean;
  manage: boolean;
  timeZone: string;
}) {
  const t = useT();
  const toast = useToast();
  const router = useRouter();
  const search = useSearchParams();
  const { site } = useApp();
  const { confirm, node } = useConfirm();
  const [photos, setPhotos] = useState(initial);
  const [open, setOpen] = useState<number | null>(() => {
    const want = Number(search.get("photo"));
    const i = want ? initial.findIndex((p) => p.id === want) : -1;
    return i >= 0 ? i : null;
  });
  const [editing, setEditing] = useState(false);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [dropping, setDropping] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  // (what the server has, after a refresh: added by others, or our own once they're all in)
  useEffect(() => {
    setPhotos(initial);
  }, [initial]);

  // the open photo in the address, so it can be linked to (and Back closes it on a phone? no: replaced)
  const show = useCallback(
    (i: number | null) => {
      setOpen(i);
      const url = new URL(location.href);
      if (i == null) url.searchParams.delete("photo");
      else url.searchParams.set("photo", String(photos[i]?.id ?? ""));
      window.history.replaceState(null, "", url);
    },
    [photos],
  );

  // day by day (headings only when there's more than one)
  const days = useMemo(() => {
    const groups: { key: string; label: string; items: { p: PhotoView; i: number }[] }[] = [];
    const dated = photos.filter((p) => p.takenAt != null);
    const first = dated.length ? dayKey(dated[0].takenAt!, timeZone) : null;
    photos.forEach((p, i) => {
      const key = p.takenAt != null ? dayKey(p.takenAt, timeZone) : "none";
      let g = groups[groups.length - 1];
      if (!g || g.key !== key) {
        let label = t("No date");
        if (key !== "none") {
          const n = Math.round((Date.parse(key) - Date.parse(first!)) / 86_400_000) + 1;
          const date = new Intl.DateTimeFormat(clientT().locale, { timeZone, weekday: "long", day: "numeric", month: "long" }).format(p.takenAt!);
          label = n >= 1 && n <= 31 ? `${t("Day {n}", { n })} · ${date}` : date;
        }
        g = { key, label, items: [] };
        groups.push(g);
      }
      g.items.push({ p, i });
    });
    return groups;
  }, [photos, timeZone, t]);

  // ── adding photos ──
  const queue = useRef<{ key: string; file: File }[]>([]);
  const running = useRef(0);
  const pump = useCallback(() => {
    while (running.current < 3 && queue.current.length) {
      const job = queue.current.shift()!;
      running.current++;
      setUploads((u) => u.map((x) => (x.key === job.key ? { ...x, state: "sending" } : x)));
      const fd = new FormData();
      fd.append("file", job.file);
      fd.append("album", String(album.id));
      fetch("/api/photos", { method: "POST", body: fd })
        .then(async (r) => {
          const j = (await r.json().catch(() => ({}))) as PhotoView & { error?: string };
          if (!r.ok || j.error) throw new Error(j.error || t("That picture couldn't be read."));
          setPhotos((ps) => [...ps, j].sort(byTaken));
          setUploads((u) => u.map((x) => (x.key === job.key ? { ...x, state: "done" } : x)));
        })
        .catch((e: Error) => setUploads((u) => u.map((x) => (x.key === job.key ? { ...x, state: "failed", error: e.message } : x))))
        .finally(() => {
          running.current--;
          if (!queue.current.length && !running.current) router.refresh();
          pump();
        });
    }
  }, [album.id, router, t]);

  const add = useCallback(
    (files: FileList | File[]) => {
      const max = site.maxUploadMb * 1024 * 1024;
      const list = [...files].filter((f) => f.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|avif|hei[cf]|tiff?)$/i.test(f.name));
      if (!list.length) return;
      const items: Upload[] = list.map((f, i) => ({ key: `${Date.now()}-${i}-${f.name}`, name: f.name, preview: URL.createObjectURL(f), state: f.size > max ? "failed" : "waiting", error: f.size > max ? t("That picture is too big ({n} MB at most).", { n: site.maxUploadMb }) : undefined }));
      setUploads((u) => [...u.filter((x) => x.state !== "done"), ...items]);
      items.forEach((it, i) => it.state === "waiting" && queue.current.push({ key: it.key, file: list[i] }));
      pump();
    },
    [pump, site.maxUploadMb, t],
  );

  // dropping files anywhere on the page
  useEffect(() => {
    if (!canAdd) return;
    let depth = 0;
    const has = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes("Files");
    const enter = (e: DragEvent) => {
      if (!has(e)) return;
      depth++;
      setDropping(true);
    };
    const leave = (e: DragEvent) => {
      if (!has(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setDropping(false);
    };
    const over = (e: DragEvent) => has(e) && e.preventDefault();
    const drop = (e: DragEvent) => {
      if (!has(e)) return;
      e.preventDefault();
      depth = 0;
      setDropping(false);
      if (e.dataTransfer?.files.length) add(e.dataTransfer.files);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [add, canAdd]);

  const sent = uploads.filter((u) => u.state === "done").length;
  const failed = uploads.filter((u) => u.state === "failed");
  const busy = uploads.some((u) => u.state === "waiting" || u.state === "sending");
  // a finished tray (all in, none failed) goes by itself
  useEffect(() => {
    if (!uploads.length || busy || failed.length) return;
    const id = setTimeout(() => setUploads([]), 4000);
    return () => clearTimeout(id);
  }, [uploads, busy, failed.length]);

  const removeAlbum = () =>
    confirm(t.n(photos.length, "Delete {title} and its {n} photo? They can't be brought back.", "Delete {title} and its {n} photos? They can't be brought back.", { title: album.title }), t("Delete"), async () => {
      const r = await deleteAlbumAction(album.id);
      if (!r.ok) return toast(r.error, { kind: "err" });
      router.push(base);
    });

  return (
    <div className="album-page">
      <div className="album-head">
        <Link href={base} className="back-pill">
          <ArrowLeft size={15} /> {t("All albums")}
        </Link>
        <div className="album-head-main">
          <div className="grow" style={{ minWidth: 0 }}>
            <span className="eyebrow">
              <DayRange from={card.from} to={card.to} fallback={album.year ? String(album.year) : ""} />
              {photos.length ? ` · ${t.n(photos.length, "{n} photo", "{n} photos")}` : ""}
            </span>
            <h2 className="display album-h">{album.title}</h2>
            {album.description ? <p className="dim" style={{ margin: "6px 0 0" }}>{album.description}</p> : null}
            {card.people.length ? (
              <span className="row album-people" style={{ marginTop: 10 }}>
                <span className="avatar-stack">
                  {card.people.map((p) => (
                    <Avatar key={p.id} user={p} size={26} />
                  ))}
                </span>
                <span className="small muted">{card.people.map((p) => p.name.split(" ")[0]).join(", ")}</span>
              </span>
            ) : null}
          </div>
          <div className="album-actions">
            {canAdd ? (
              <button type="button" className="btn btn-primary" onClick={() => input.current?.click()}>
                <Upload size={16} /> {t("Add photos")}
              </button>
            ) : null}
            {photos.length ? (
              <a href={`/api/albums/${album.id}`} className="btn" download>
                <Download size={16} /> {t("Download all")}
              </a>
            ) : null}
            {manage ? (
              <>
                <button type="button" className="icon-btn framed" onClick={() => setEditing(true)} title={t("Change the album")} aria-label={t("Change the album")}>
                  <Pencil size={16} />
                </button>
                <button type="button" className="icon-btn framed" onClick={removeAlbum} title={t("Delete the album")} aria-label={t("Delete the album")}>
                  <Trash2 size={16} />
                </button>
              </>
            ) : null}
          </div>
        </div>
        <input
          ref={input}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files) add(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {photos.length ? (
        days.map((d) => (
          <section key={d.key} className="photo-day">
            {days.length > 1 ? <h3 className="photo-day-h">{d.label}</h3> : null}
            <div className="photo-grid">
              {d.items.map(({ p, i }) => (
                <button key={p.id} type="button" className="photo-tile" style={{ ["--r" as string]: (p.width / p.height).toFixed(4) }} onClick={() => show(i)} aria-label={p.caption || t("Photo {n} of {total}", { n: i + 1, total: photos.length })}>
                  <img src={p.thumb} alt="" loading="lazy" decoding="async" width={p.width} height={p.height} />
                  {p.caption ? <span className="photo-tile-cap">{p.caption}</span> : null}
                </button>
              ))}
            </div>
          </section>
        ))
      ) : (
        <div className="panel">
          <Empty icon={<ImagePlus size={26} />} title={t("No photos here yet")}>
            {canAdd ? (
              <div className="stack" style={{ alignItems: "center" }}>
                <span>{t("Add yours with the button, or drop them on the page.")}</span>
                <button type="button" className="btn btn-primary" onClick={() => input.current?.click()}>
                  <Upload size={16} /> {t("Add photos")}
                </button>
              </div>
            ) : null}
          </Empty>
        </div>
      )}

      {dropping ? (
        <div className="photo-drop" aria-hidden>
          <span>
            <ImagePlus size={34} />
            <b>{t("Drop to add to {album}", { album: album.title })}</b>
          </span>
        </div>
      ) : null}

      {uploads.length ? (
        <div className="panel upload-tray" role="status">
          <div className="row" style={{ gap: 10 }}>
            <b className="grow">{busy ? t("Adding {n} of {total}…", { n: Math.min(sent + 1, uploads.length - failed.length), total: uploads.length }) : failed.length ? t.n(sent, "{n} photo added", "{n} photos added") : t.n(sent, "{n} photo added", "{n} photos added")}</b>
            {!busy ? (
              <button type="button" className="icon-btn sm" onClick={() => setUploads([])} aria-label={t("Close")}>
                <X size={15} />
              </button>
            ) : null}
          </div>
          <div className="upload-bar">
            <i style={{ width: `${((sent + failed.length) / uploads.length) * 100}%` }} />
          </div>
          <div className="upload-thumbs">
            {uploads.map((u) => (
              <span key={u.key} className={`upload-thumb ${u.state}`} title={u.error ? `${u.name}: ${u.error}` : u.name}>
                <img src={u.preview} alt="" />
                {u.state === "done" ? <Check size={14} /> : u.state === "failed" ? <CircleAlert size={14} /> : null}
              </span>
            ))}
          </div>
          {failed.length ? (
            <ul className="upload-failed small">
              {failed.map((f) => (
                <li key={f.key}>
                  <b>{f.name}</b>: {f.error}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {open != null && photos[open] ? (
        <Lightbox
          photos={photos}
          index={open}
          onIndex={show}
          onClose={() => show(null)}
          albumId={album.id}
          manage={manage}
          coverId={album.coverId}
          onChanged={(p, id) => {
            if (p) setPhotos((ps) => ps.map((x) => (x.id === id ? p : x)));
            else {
              const rest = photos.filter((x) => x.id !== id);
              setPhotos(rest);
              if (!rest.length) show(null);
              else setOpen(Math.min(open, rest.length - 1));
              router.refresh();
            }
          }}
        />
      ) : null}
      {editing ? <AlbumForm groupId={groupId} album={album} base={base} onClose={() => setEditing(false)} /> : null}
      {node}
    </div>
  );
}
