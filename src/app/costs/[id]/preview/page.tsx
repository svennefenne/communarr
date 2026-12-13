import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { letterPreview, splitView } from "@/lib/costs";
import { getSettings } from "@/lib/settings";
import { requestT } from "@/lib/t";
import { PreviewPage } from "@/components/costs/PreviewPage";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  const t = await requestT();
  const v = /^\d+$/.test(id) ? splitView(u, Number(id)) : null;
  return { title: v ? `${t("Preview")} · ${v.title}` : t("Shared costs") };
}

/** What each in a split of its own gets (their mail, their PDF, their part on the page), for whoever runs it to look at before it goes. */
export default async function OwnSplitPreview({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ as?: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  const v = /^\d+$/.test(id) ? splitView(u, Number(id)) : null;
  if (!v || !v.manage) notFound();
  if (v.group?.section) redirect(`${v.href}/preview`);
  const want = Number((await searchParams).as);
  const p = v.people.find((x) => x.id === want) ?? v.people.find((x) => x.id === v.me) ?? v.people[0];
  const mail = p ? await letterPreview(u, v.id, p.id) : null;
  const site = getSettings().siteName;
  return (
    <div className="page">
      <PreviewPage v={v} as={p?.id ?? 0} mail={mail} base="/costs" site={site} groupName={v.group?.name ?? site} />
    </div>
  );
}
