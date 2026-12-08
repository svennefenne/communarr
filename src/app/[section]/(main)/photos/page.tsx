import { notFound } from "next/navigation";
import { Images } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { sectionFor } from "@/lib/sections";
import { canManageGroup } from "@/lib/groups";
import { albumsOf } from "@/lib/photos";
import { requestT } from "@/lib/t";
import { AlbumGrid } from "@/components/photos/AlbumCards";
import { NewAlbum } from "@/components/photos/AlbumForm";
import { Empty } from "@/components/ui/ui";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ section: string }> }) {
  const u = await requireUser();
  const g = sectionFor(u, (await params).section);
  return { title: `${(await requestT())("Photos")}${g ? ` · ${g.name}` : ""}` };
}

/** A section's photo albums: the newest year first. Its group's admins make them; everyone in it fills them. */
export default async function SectionPhotos({ params }: { params: Promise<{ section: string }> }) {
  const u = await requireUser();
  const t = await requestT();
  // (the layout says 404 too, but a page runs beside it)
  const g = sectionFor(u, (await params).section);
  if (!g) notFound();
  const base = `/${g.section}/photos`;
  const albums = albumsOf(u, g.id);
  const manage = canManageGroup(u, g);
  return (
    <>
      <div className="row between wrap sec-bar">
        <p className="small muted" style={{ margin: 0 }}>
          {albums.length ? t.n(albums.length, "{n} album", "{n} albums") : null}
        </p>
        {manage && albums.length ? <NewAlbum groupId={g.id} base={base} /> : null}
      </div>
      {albums.length ? (
        <AlbumGrid albums={albums} base={base} />
      ) : (
        <div className="panel">
          <Empty icon={<Images size={26} />} title={t("No albums yet")}>
            {manage ? (
              <div className="stack" style={{ alignItems: "center" }}>
                <span>{t("Make one for each time you met (a year, a trip) and everyone can add their photos.")}</span>
                <NewAlbum groupId={g.id} base={base} />
              </div>
            ) : (
              t("The group's admins make the albums; then everyone can add their photos.")
            )}
          </Empty>
        </div>
      )}
    </>
  );
}
