import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { sectionFor } from "@/lib/sections";
import { canManageGroup } from "@/lib/groups";
import { albumCardOf, albumRow, canAddPhotos, photosOf } from "@/lib/photos";
import { getSettings } from "@/lib/settings";
import { AlbumView } from "@/components/photos/AlbumView";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ section: string; album: string }> }) {
  const u = await requireUser();
  const p = await params;
  const g = sectionFor(u, p.section);
  const a = albumRow(Number(p.album));
  return { title: g && a && a.group_id === g.id ? `${a.title} · ${g.name}` : g?.name };
}

export default async function AlbumPage({ params }: { params: Promise<{ section: string; album: string }> }) {
  const u = await requireUser();
  const p = await params;
  // (the layout says 404 too, but a page runs beside it)
  const g = sectionFor(u, p.section);
  if (!g) notFound();
  const a = albumRow(Number(p.album));
  if (!a || a.group_id !== g.id) notFound();
  return (
    <AlbumView
      key={a.id}
      album={{ id: a.id, title: a.title, description: a.description, year: a.year, coverId: a.cover_id }}
      card={albumCardOf(a.id)!}
      initial={photosOf(u, a)}
      base={`/${g.section}/photos`}
      groupId={g.id}
      canAdd={canAddPhotos(u, g)}
      manage={canManageGroup(u, g)}
      timeZone={getSettings().timezone}
    />
  );
}
