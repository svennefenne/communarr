import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { membersToPick, splitView } from "@/lib/costs";
import { getSettings } from "@/lib/settings";
import { requestT } from "@/lib/t";
import { SplitPage } from "@/components/costs/SplitPage";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  const v = /^\d+$/.test(id) ? splitView(u, Number(id)) : null;
  return { title: v ? v.title : (await requestT())("Shared costs") };
}

/**
 * A split that isn't in a section: one of its own (on the polls page), or a group's without a section
 * of its own. One in a section is there.
 */
export default async function OwnSplit({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  const v = /^\d+$/.test(id) ? splitView(u, Number(id)) : null;
  if (!v) notFound();
  if (v.group?.section) redirect(v.href);
  return (
    <div className="page">
      <SplitPage v={v} members={membersToPick(v.groupId)} base="/costs" groupName={v.group?.name ?? getSettings().siteName} />
    </div>
  );
}
