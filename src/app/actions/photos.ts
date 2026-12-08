"use server";

import { revalidatePath } from "next/cache";
import { act } from "@/lib/act";
import { albumRow, createAlbum, deleteAlbum, deletePhoto, photoRow, setCaption, setCover, updateAlbum } from "@/lib/photos";
import { groupRow } from "@/lib/groups";

/** the section's pages (and the group's), after an album changes */
function again(groupId: number | undefined) {
  const g = groupId ? groupRow(groupId) : null;
  if (g?.section) revalidatePath(`/${g.section}`, "layout");
}

export async function createAlbumAction(groupId: number, input: { title: string; description?: string; year?: number | null }) {
  return act((u) => {
    const id = createAlbum(u, groupId, input);
    again(groupId);
    return id;
  });
}

export async function updateAlbumAction(id: number, input: { title?: string; description?: string; year?: number | null }) {
  return act((u) => {
    updateAlbum(u, id, input);
    again(albumRow(id)?.group_id);
    return true;
  });
}

export async function deleteAlbumAction(id: number) {
  return act((u) => {
    const g = albumRow(id)?.group_id;
    deleteAlbum(u, id);
    again(g);
    return true;
  });
}

export async function setCoverAction(albumId: number, photoId: number) {
  return act((u) => {
    setCover(u, albumId, photoId);
    again(albumRow(albumId)?.group_id);
    return true;
  });
}

export async function setCaptionAction(photoId: number, caption: string) {
  return act((u) => {
    setCaption(u, photoId, caption);
    return true;
  });
}

export async function deletePhotoAction(photoId: number) {
  return act((u) => {
    const a = albumRow(photoRow(photoId)?.album_id ?? 0);
    deletePhoto(u, photoId);
    again(a?.group_id);
    return true;
  });
}
