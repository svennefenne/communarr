import { notFound } from "next/navigation";
import { Lock } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { canSeeGroup, groupInfo, groupRow } from "@/lib/groups";
import { getSettings } from "@/lib/settings";
import { groupShelfCount } from "@/lib/bggShelf";
import { GroupHeader } from "@/components/groups/GroupHeader";
import { BackPill } from "@/components/ui/BackPill";
import { MentionScope } from "@/components/editor/mentionScope";
import { requestT } from "@/lib/t";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const u = await requireUser();
  const g = groupRow(decodeURIComponent((await params).slug));
  return { title: g && canSeeGroup(u, g) ? g.name : (await requestT())("Group") };
}

export default async function GroupLayout({ params, children }: { params: Promise<{ slug: string }>; children: React.ReactNode }) {
  const u = await requireUser();
  const t = await requestT();
  const s = getSettings();
  const row = groupRow(decodeURIComponent((await params).slug));
  if (!row || !canSeeGroup(u, row) || !s.features.groups) notFound();
  const info = groupInfo(u, row, true);
  // outside a closed group you see its name, not what's said in it or who's in it
  const g = info.canRead ? info : { ...info, descriptionHtml: "", members: [] };
  return (
    <div className="page">
      <BackPill href="/groups" label={t("Groups")} />
      <GroupHeader g={g} features={{ calendar: s.features.calendar, polls: s.features.polls, lists: s.features.lists, chat: s.features.chat }} games={g.canRead && g.gameShelf ? groupShelfCount(g.id) : 0} />
      {g.canRead ? (
        <MentionScope ids={g.members.map((m) => m.id)} label="In the group">
          {children}
        </MentionScope>
      ) : (
        <div className="panel panel-pad row" style={{ marginTop: 18 }}>
          <Lock size={20} className="muted" />
          <div>
            <b>{t("This group is closed.")}</b>
            <div className="small muted">{t("Ask to join to see what's inside.")}</div>
          </div>
        </div>
      )}
    </div>
  );
}
