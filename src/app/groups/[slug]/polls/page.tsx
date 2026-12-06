import { notFound } from "next/navigation";
import { ListChecks, Vote } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { canPostInGroup, canReadGroup, groupRow } from "@/lib/groups";
import { listPolls } from "@/lib/polls";
import { getList, listLists } from "@/lib/lists";
import { getSettings } from "@/lib/settings";
import { PollCard } from "@/components/feed/PollCard";
import { ListCardView } from "@/components/lists/ListCard";
import { PlColumnHead, PollsAndLists } from "@/components/polls/PollsAndLists";
import { Empty } from "@/components/ui/ui";
import { requestT } from "@/lib/t";
import { GroupColumns } from "@/components/groups/GroupColumns";

export const dynamic = "force-dynamic";

/**
 * A group's polls and lists, side by side like on the polls page (one at a time where there's no
 * room for two), each with its New in the group. Either alone when the other's switched off.
 */
export default async function GroupPolls({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ kind?: string }> }) {
  const u = await requireUser();
  const t = await requestT();
  const s = getSettings();
  if (!s.features.polls && !s.features.lists) notFound();
  const g = groupRow(decodeURIComponent((await params).slug));
  if (!g || !canReadGroup(u, g)) return null;
  const hasPolls = s.features.polls;
  const hasLists = s.features.lists;
  const both = hasPolls && hasLists;
  const { kind } = await searchParams;
  const can = canPostInGroup(u, g);
  const polls = hasPolls ? listPolls(u, { groupId: g.id, limit: 60 }) : [];
  const lists = hasLists ? listLists(u, { groupId: g.id }) : [];
  // the lists shown whole: all of each (their tables)
  const whole = new Map(lists.filter((l) => l.showAll).map((l) => [l.id, getList(u, l.id)] as const));
  const newPoll = can ? { href: `/polls/new?group=${g.id}`, label: t(both ? "New poll" : "New poll in {name}", { name: g.name }) } : null;
  const newList = can ? { href: `/lists/new?group=${g.id}`, label: t(both ? "New list" : "New list in {name}", { name: g.name }) } : null;
  return (
    <GroupColumns u={u} g={g}>
      <PollsAndLists
        start={hasLists && (!hasPolls || kind === "lists") ? "lists" : "polls"}
        counts={{ polls: polls.length, lists: lists.length }}
        polls={
          hasPolls ? (
            <section className="pl-col polls">
              <PlColumnHead kind="polls" n={polls.length} add={newPoll} />
              <div className="stack loose">
                {polls.map((p) => (
                  <PollCard key={p.id} poll={p} />
                ))}
                {!polls.length ? <Empty icon={<Vote size={24} />} title={t("No polls in this group yet")} /> : null}
              </div>
            </section>
          ) : undefined
        }
        lists={
          hasLists ? (
            <section className="pl-col lists">
              <PlColumnHead kind="lists" n={lists.length} add={newList} />
              <div className="stack loose">
                {lists.map((l) => (
                  <ListCardView key={l.id} list={l} view={whole.get(l.id) ?? undefined} />
                ))}
                {!lists.length ? <Empty icon={<ListChecks size={24} />} title={t("No lists in this group yet")} /> : null}
              </div>
            </section>
          ) : undefined
        }
      />
    </GroupColumns>
  );
}
