import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { sectionFor } from "@/lib/sections";
import { letterPreview, splitView } from "@/lib/costs";
import { getSettings } from "@/lib/settings";
import { requestT } from "@/lib/t";
import { PreviewPage } from "@/components/costs/PreviewPage";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ section: string; id: string }> }) {
  const u = await requireUser();
  const { section, id } = await params;
  const t = await requestT();
  const g = sectionFor(u, section);
  const v = g ? splitView(u, Number(id)) : null;
  return { title: v ? `${t("Preview")} · ${v.title}` : t("Shared costs") };
}

/** What each in a split gets (their mail, their PDF, their part on the page), for whoever runs it to look at before it goes. */
export default async function SectionSplitPreview({ params, searchParams }: { params: Promise<{ section: string; id: string }>; searchParams: Promise<{ as?: string }> }) {
  const u = await requireUser();
  const { section, id } = await params;
  const g = sectionFor(u, section);
  if (!g) notFound();
  const v = /^\d+$/.test(id) ? splitView(u, Number(id)) : null;
  if (!v || v.groupId !== g.id || !v.manage) notFound();
  const want = Number((await searchParams).as);
  const p = v.people.find((x) => x.id === want) ?? v.people.find((x) => x.id === v.me) ?? v.people[0];
  const mail = p ? await letterPreview(u, v.id, p.id) : null;
  return <PreviewPage v={v} as={p?.id ?? 0} mail={mail} base={`/${g.section}/costs`} site={getSettings().siteName} groupName={g.name} />;
}
