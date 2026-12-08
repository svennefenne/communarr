import { notFound } from "next/navigation";
import Link from "next/link";
import { Images } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { sectionFor, sectionParts } from "@/lib/sections";
import { groupInfo } from "@/lib/groups";
import { upcoming } from "@/lib/events";
import { roomInfo } from "@/lib/chat";
import { threads } from "@/lib/forum";
import { albumsOf, recentPhotos } from "@/lib/photos";
import { myLatestSplit } from "@/lib/costs";
import { getSettings } from "@/lib/settings";
import { requestT } from "@/lib/t";
import { ChatWidget, ForumWidget, GroupsWidget, MembersWidget, UpcomingWidget, Widget } from "@/components/home/Widgets";
import { AlbumGrid, PhotoStrip } from "@/components/photos/AlbumCards";
import { CostsWidget } from "@/components/costs/SplitList";

export const dynamic = "force-dynamic";

/**
 * A section's front: its newest photos and albums, the forum's latest, and beside them what's coming
 * up, your part of the shared costs, its chats (who's talking), its groups and who's in it.
 */
export default async function SectionOverview({ params }: { params: Promise<{ section: string }> }) {
  const u = await requireUser();
  const t = await requestT();
  // (the layout says 404 too, but a page runs beside it)
  const g = sectionFor(u, (await params).section);
  if (!g) notFound();
  const s = getSettings();
  const base = `/${g.section}`;
  const parts = sectionParts(u, g);
  const info = groupInfo(u, g, true);
  const albums = albumsOf(u, g.id);
  const recent = recentPhotos(u, g.id, 10);
  const cats = parts.categories.map((c) => c.id);
  const latest = s.features.forum && cats.length ? threads(u, { categoryIds: cats, limit: 6 }).list : [];
  const groups = parts.groups.map((x) => groupInfo(u, x));
  return (
    <div className="sec-grid">
      <div className="stack loose">
        <Widget title={t("Latest photos")} icon={<Images size={14} />} href={`${base}/photos`} more={t("All albums")} className="sec-photos">
          <PhotoStrip photos={recent} base={`${base}/photos`} />
        </Widget>
        {albums.length ? <AlbumGrid albums={albums.slice(0, 3)} base={`${base}/photos`} /> : null}
        {s.features.forum && cats.length ? <ForumWidget threads={latest} href={`${base}/forum`} newHref={`/forum/new?cat=${cats[0]}`} /> : null}
      </div>
      <div className="stack loose">
        {s.features.calendar ? <UpcomingWidget events={upcoming(u, 4, { groupId: g.id })} href={`/groups/${g.slug}/events`} planHref={`/events/new?group=${g.id}`} /> : null}
        <CostsWidget c={myLatestSplit(u, g.id)} base={`${base}/costs`} />
        {s.features.chat && parts.rooms.length ? <ChatWidget rooms={parts.rooms.map((r) => roomInfo(u, r))} base={`${base}/chat`} /> : null}
        <GroupsWidget groups={groups} title="Groups" href={`/groups/${g.slug}`} />
        <MembersWidget members={info.members} count={info.memberCount} href={`/groups/${g.slug}/members`} />
        {!albums.length && !recent.length ? (
          <p className="small muted">
            <Link href={`${base}/photos`} className="link">
              {t("Make the first album")}
            </Link>
          </p>
        ) : null}
      </div>
    </div>
  );
}
