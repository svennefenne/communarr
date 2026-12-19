"use client";

import { useEffect, useMemo, useState } from "react";
import { Download, ImageUp, Pencil, Trash2, X } from "lucide-react";
import type { PhotoView } from "@/lib/photoTypes";
import { useT, useToast } from "@/components/app/AppProvider";
import { Avatar } from "@/components/ui/Avatar";
import { fullLabel, relative } from "@/components/ui/Time";
import { useConfirm } from "@/components/ui/ui";
import { Viewer } from "@/components/ui/Viewer";
import { deletePhotoAction, setCaptionAction, setCoverAction } from "@/app/actions/photos";

/**
 * An album's photos in the viewer (swipes, pinches and all: see Viewer). Below one, its caption, who
 * added it and when it was taken; above it, Download, and for whoever added it (or the group's admins)
 * Delete, and for the admins "Album cover".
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
  const [editing, setEditing] = useState(false);
  const [caption, setCaption] = useState(p?.caption ?? "");
  const [cover, setCover] = useState(coverId);
  const items = useMemo(() => photos.map((q) => ({ id: q.id, src: q.view, full: q.full, thumb: q.thumb, ratio: q.width / q.height, alt: q.caption })), [photos]);

  useEffect(() => {
    setEditing(false);
    setCaption(p?.caption ?? "");
  }, [p?.id, p?.caption]);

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

  return (
    <Viewer
      items={items}
      index={index}
      onIndex={onIndex}
      onClose={onClose}
      keys={!editing}
      label={t("Photo {n} of {total}", { n: index + 1, total: photos.length })}
      top={
        <>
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
        </>
      }
      bottom={
        <>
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
        </>
      }
    >
      {node}
    </Viewer>
  );
}
