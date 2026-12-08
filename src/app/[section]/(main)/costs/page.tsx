import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { sectionFor } from "@/lib/sections";
import { membersToPick, splitsOf } from "@/lib/costs";
import { requestT } from "@/lib/t";
import { SplitList } from "@/components/costs/SplitList";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ section: string }> }) {
  const u = await requireUser();
  const g = sectionFor(u, (await params).section);
  return { title: `${(await requestT())("Shared costs")}${g ? ` · ${g.name}` : ""}` };
}

/** A section's shared costs: a split for each time (a year's week, a trip), the newest first. */
export default async function SectionCosts({ params }: { params: Promise<{ section: string }> }) {
  const u = await requireUser();
  // (the layout says 404 too, but a page runs beside it)
  const g = sectionFor(u, (await params).section);
  if (!g) notFound();
  return <SplitList cards={splitsOf(u, g.id)} groupId={g.id} base={`/${g.section}/costs`} members={membersToPick(g.id)} me={u.id} suggestion={`${g.name} ${new Date().getFullYear()}`} />;
}
