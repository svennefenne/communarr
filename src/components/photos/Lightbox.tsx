"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, ImageUp, Pencil, Trash2, X } from "lucide-react";
import type { PhotoView } from "@/lib/photoTypes";
import { useT, useToast } from "@/components/app/AppProvider";
import { Avatar } from "@/components/ui/Avatar";
import { fullLabel, relative } from "@/components/ui/Time";
import { useConfirm } from "@/components/ui/ui";
import { deletePhotoAction, setCaptionAction, setCoverAction } from "@/app/actions/photos";

/**
 * One photo at a time, over everything: the arrows (or a swipe) for the one before and after, Esc
 * (or a swipe down) to close. Below it, its caption, who added it and when it was taken; above it,
 * Download, and for whoever added it (or the group's admins) Delete, and for the admins "Album cover".
 */
export function Lightbox({
  photos,
  index,
  onIndex,
  onClose,
  albumId,
  manage,
  coverId,
  onChanged,
}: {
  photos: PhotoView[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  albumId: number;
  manage: boolean;
  coverId: number | null;
  onChanged: (p: PhotoView | null, id: number) => void;
}) {
  const t = useT();
  const toast = useToast();
  const { confirm, node } = useConfirm();
  const p = photos[index];
  const [loaded, setLoaded] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [caption, setCaption] = useState(p?.caption ?? "");
  const [cover, setCover] = useState(coverId);
  const box = useRef<HTMLDivElement>(null);
  const go = useCallback((d: number) => onIndex(Math.min(photos.length - 1, Math.max(0, index + d))), [index, onIndex, photos.length]);

  useEffect(() => {
    setEditing(false);
    setCaption(p?.caption ?? "");
  }, [p?.id, p?.caption]);

  // the keys; the page under it holds still
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (editing || document.querySelectorAll("[aria-modal]").length > 1) return;
      if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "Escape") onClose();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.documentElement.style.overflow = prev;
    };
  }, [go, onClose, editing]);
  useEffect(() => {
    box.current?.focus();
  }, []);

  // the ones either side, ready
  useEffect(() => {
    for (const d of [1, -1, 2]) {
      const q = photos[index + d];
      if (q) new Image().src = q.view;
    }
  }, [index, photos]);

  // a swipe: sideways for the next, down to close
  const start = useRef<{ x: number; y: number } | null>(null);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const onDown = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse" || (e.target as HTMLElement).closest("button, a, input, textarea")) return;
    start.current = { x: e.clientX, y: e.clientY };
  };
  const onMove = (e: React.PointerEvent) => {
    if (!start.current) return;
    setDrag({ x: e.clientX - start.current.x, y: e.clientY - start.current.y });
  };
  const onUp = () => {
    const d = drag;
    start.current = null;
    setDrag(null);
    if (!d) return;
    if (Math.abs(d.x) > 60 && Math.abs(d.x) > Math.abs(d.y)) go(d.x < 0 ? 1 : -1);
    else if (d.y > 90) onClose();
  };

  if (!p) return null;
  const saveCaption = async () => {
    const r = await setCaptionAction(p.id, caption);
    if (!r.ok) return toast(r.error, { kind: "err" });
    setEditing(false);
    onChanged({ ...p, caption: caption.trim() }, p.id);
  };
  const remove = () =>
    confirm(t("Delete this photo? It can't be brought back."), t("Delete"), async () => {
      const r = await deletePhotoAction(p.id);
      if (!r.ok) return toast(r.error, { kind: "err" });
      onChanged(null, p.id);
      toast(t("Photo deleted."));
    });
  const makeCover = async () => {
    const r = await setCoverAction(albumId, p.id);
    if (!r.ok) return toast(r.error, { kind: "err" });
    setCover(p.id);
    toast(t("It's the album's cover now."));
  };
  const style = drag ? { transform: `translate(${Math.abs(drag.x) > Math.abs(drag.y) ? drag.x : 0}px, ${drag.y > 0 && Math.abs(drag.y) > Math.abs(drag.x) ? drag.y : 0}px)`, transition: "none" } : undefined;
  return (
    <div className="photo-viewer" role="dialog" aria-modal="true" aria-label={t("Photo {n} of {total}", { n: index + 1, total: photos.length })} tabIndex={-1} ref={box} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <div className="lb-top">
        <span className="lb-count mono">
          {index + 1} / {photos.length}
        </span>
        <span className="grow" />
        <a className="icon-btn lb-btn" href={`/api/photos/${p.id}`} download title={t("Download")} aria-label={t("Download")}>
          <Download size={19} />
        </a>
        {manage ? (
          <button type="button" className={`icon-btn lb-btn ${cover === p.id ? "on" : ""}`} onClick={makeCover} disabled={cover === p.id} title={cover === p.id ? t("The album's cover") : t("Make it the album's cover")} aria-label={t("Make it the album's cover")}>
            <ImageUp size={19} />
          </button>
        ) : null}
        {p.canEdit ? (
          <button type="button" className="icon-btn lb-btn" onClick={remove} title={t("Delete")} aria-label={t("Delete")}>
            <Trash2 size={19} />
          </button>
        ) : null}
        <button type="button" className="icon-btn lb-btn" onClick={onClose} title={t("Close")} aria-label={t("Close")}>
          <X size={22} />
        </button>
      </div>

      <div className="lb-stage" onClick={(e) => e.target === e.currentTarget && onClose()}>
        <div className="lb-photo" style={{ ...style, ["--r" as string]: (p.width / p.height).toFixed(4), backgroundImage: `url("${p.thumb}")` }}>
          <img key={p.id} src={p.view} alt={p.caption || t("Photo {n} of {total}", { n: index + 1, total: photos.length })} className={loaded === p.id ? "in" : ""} onLoad={() => setLoaded(p.id)} draggable={false} />
        </div>
        {index > 0 ? (
          <button type="button" className="lb-nav prev" onClick={() => go(-1)} aria-label={t("Previous")}>
            <ChevronLeft size={30} />
          </button>
        ) : null}
        {index < photos.length - 1 ? (
          <button type="button" className="lb-nav next" onClick={() => go(1)} aria-label={t("Next")}>
            <ChevronRight size={30} />
          </button>
        ) : null}
      </div>

      <div className="lb-info">
        {p.by ? <Avatar user={p.by} size={30} /> : null}
        <div className="grow" style={{ minWidth: 0 }}>
          {editing ? (
            <form
              className="row"
              style={{ gap: 6 }}
              onSubmit={(e) => {
                e.preventDefault();
                saveCaption();
              }}
            >
              <input className="input lb-caption-input" autoFocus maxLength={300} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder={t("What's happening here?")} onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), setEditing(false))} />
              <button type="submit" className="btn btn-primary btn-sm">
                {t("Save")}
              </button>
            </form>
          ) : p.caption ? (
            <p className="lb-caption">
              {p.caption}
              {p.canEdit ? (
                <button type="button" className="icon-btn sm lb-edit" onClick={() => setEditing(true)} aria-label={t("Change the caption")}>
                  <Pencil size={13} />
                </button>
              ) : null}
            </p>
          ) : p.canEdit ? (
            <button type="button" className="lb-add-caption" onClick={() => setEditing(true)}>
              <Pencil size={13} /> {t("Add a caption")}
            </button>
          ) : null}
          <span className="lb-meta" suppressHydrationWarning>
            {p.by ? <b>{p.by.name}</b> : null}
            {p.takenAt ? <span title={t("Taken")}>{fullLabel(p.takenAt)}</span> : <span>{t("Added {when}", { when: relative(p.createdAt) })}</span>}
          </span>
        </div>
      </div>
      {node}
    </div>
  );
}
