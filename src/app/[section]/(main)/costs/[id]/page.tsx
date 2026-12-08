import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { sectionFor } from "@/lib/sections";
import { membersToPick, splitView } from "@/lib/costs";
import { requestT } from "@/lib/t";
import { SplitPage } from "@/components/costs/SplitPage";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ section: string; id: string }> }) {
  const u = await requireUser();
  const { section, id } = await params;
  const g = sectionFor(u, section);
  const v = g ? splitView(u, Number(id)) : null;
  return { title: v && g ? `${v.title} · ${g.name}` : (await requestT())("Shared costs") };
}

/** One split: your part, everyone's balance, the expenses, and settling up. */
export default async function SectionSplit({ params }: { params: Promise<{ section: string; id: string }> }) {
  const u = await requireUser();
  const { section, id } = await params;
  // (the layout says 404 too, but a page runs beside it)
  const g = sectionFor(u, section);
  if (!g) notFound();
  const v = /^\d+$/.test(id) ? splitView(u, Number(id)) : null;
  if (!v || v.groupId !== g.id) notFound();
  return <SplitPage v={v} members={membersToPick(g.id)} base={`/${g.section}/costs`} groupName={g.name} />;
}
