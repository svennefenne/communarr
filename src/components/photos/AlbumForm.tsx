"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FolderPlus } from "lucide-react";
import { useT, useToast } from "@/components/app/AppProvider";
import { Modal } from "@/components/ui/ui";
import { createAlbumAction, updateAlbumAction } from "@/app/actions/photos";

/** A year in a title ("Summer 2017"), as the server reads it */
const yearIn = (s: string) => s.match(/(?:^|\D)((?:19|20)\d\d)(?:\D|$)/)?.[1] ?? "";

/** Make an album, or change one's name, year and words. */
export function AlbumForm({ groupId, album, base, onClose }: { groupId: number; album?: { id: number; title: string; year: number | null; description: string }; base: string; onClose: () => void }) {
  const t = useT();
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [title, setTitle] = useState(album?.title ?? "");
  const [year, setYear] = useState(album?.year ? String(album.year) : "");
  // (the year follows the name until it's changed by hand)
  const [ownYear, setOwnYear] = useState(!!album);
  const [description, setDescription] = useState(album?.description ?? "");
  const save = () =>
    start(async () => {
      const input = { title, description, year: year ? Number(year) : null };
      const r = album ? await updateAlbumAction(album.id, input) : await createAlbumAction(groupId, input);
      if (!r.ok) return toast(r.error, { kind: "err" });
      onClose();
      if (album) router.refresh();
      else router.push(`${base}/${r.data}`);
    });
  return (
    <Modal
      title={album ? t("Album") : t("New album")}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t("Cancel")}
          </button>
          <button type="button" className={`btn btn-primary ${pending ? "loading" : ""}`} disabled={!title.trim() || pending} onClick={save}>
            {album ? t("Save") : (
              <>
                <FolderPlus size={16} /> {t("Make the album")}
              </>
            )}
          </button>
        </>
      }
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim()) save();
        }}
      >
        <div className="field">
          <label htmlFor="al-title">{t("Name")}</label>
          <input
            id="al-title"
            className="input"
            autoFocus
            maxLength={80}
            value={title}
            placeholder={t("Summer 2017")}
            onChange={(e) => {
              setTitle(e.target.value);
              if (!ownYear) setYear(yearIn(e.target.value));
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="al-year">{t("Year")}</label>
          <input
            id="al-year"
            className="input"
            inputMode="numeric"
            maxLength={4}
            style={{ maxWidth: 120 }}
            value={year}
            onChange={(e) => {
              setOwnYear(true);
              setYear(e.target.value.replace(/\D/g, "").slice(0, 4));
            }}
          />
          <span className="hint">{t("Albums are shown newest year first.")}</span>
        </div>
        <div className="field">
          <label htmlFor="al-desc">{t("A few words (if you like)")}</label>
          <input id="al-desc" className="input" maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

/** "New album": the button and its form (the group's admins). */
export function NewAlbum({ groupId, base }: { groupId: number; base: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>
        <FolderPlus size={16} /> {t("New album")}
      </button>
      {open ? <AlbumForm groupId={groupId} base={base} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
