import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getPoll } from "@/lib/polls";
import { requestT } from "@/lib/t";
import { PollCard } from "@/components/feed/PollCard";
import { BackPill } from "@/components/ui/BackPill";
import { pollsAndLists } from "@/components/shell/nav";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const p = getPoll(u, Number((await params).id));
  return { title: p ? p.question : (await requestT())("Poll") };
}

export default async function PollPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const id = Number((await params).id);
  const p = getPoll(u, id);
  if (!p) notFound();
  const t = await requestT();
  return (
    <div className="page narrow follows-middle" data-middle>
      <BackPill href="/polls" label={t(pollsAndLists(getSettings().features)?.label ?? "Polls")} />
      <PollCard poll={p} full />
    </div>
  );
}
