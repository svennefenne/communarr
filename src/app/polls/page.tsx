import Link from "next/link";
import { notFound } from "next/navigation";
import { ListChecks, Vote } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { requestT } from "@/lib/t";
import { listPolls } from "@/lib/polls";
import { getList, listLists } from "@/lib/lists";
import { splitHomes, visibleSplits } from "@/lib/costs";
import { getSettings } from "@/lib/settings";
import { PollCard } from "@/components/feed/PollCard";
import { CostColumn } from "@/components/costs/SplitList";
import { ListCardView } from "@/components/lists/ListCard";
import { PlColumnHead, PollsAndLists } from "@/components/polls/PollsAndLists";
import { pollsAndLists } from "@/components/shell/nav";
import { Empty } from "@/components/ui/ui";

export async function generateMetadata() {
  const place = pollsAndLists(getSettings().features);
  return { title: (await requestT())(place?.label ?? "Polls") };
}
export const dynamic = "force-dynamic";

type Tab = "open" | "todo" | "closed" | "mine";

/**
 * Polls, lists and shared costs, one page: side by side, each as wide as the middle (one at a time on a
 * phone or a tablet). Polls or lists alone when the other's switched off; shared costs are here while
 * either is. The lists page leads here (?kind=lists), and so does /costs (?kind=costs).
 */
export default async function PollsPage({ searchParams }: { searchParams: Promise<{ tab?: string; kind?: string }> }) {
  const u = await requireUser();
  const t = await requestT();
  const s = getSettings();
  const place = pollsAndLists(s.features);
  if (!place) notFound();
  const hasPolls = s.features.polls;
  const hasLists = s.features.lists;
  const both = hasPolls && hasLists;
  const q = await searchParams;
  // (shared costs are always here, and they close when they're settled)
  const tabs: Tab[] = ["open", "todo", "closed", "mine"];
  const tab: Tab = tabs.includes(q.tab as Tab) ? (q.tab as Tab) : "open";
  const start = q.kind === "costs" ? "costs" : hasLists && (!hasPolls || q.kind === "lists") ? "lists" : hasPolls ? "polls" : "costs";

  // what's yours to answer, for the count on its tab
  const openPolls = hasPolls ? listPolls(u, { state: "open", limit: 60 }) : [];
  const pollsTodo = openPolls.filter((p) => !p.voted);
  const listsTodo = hasLists ? listLists(u, { tab: "todo" }) : [];

  const polls = !hasPolls ? [] : tab === "closed" ? listPolls(u, { state: "closed", limit: 40 }) : tab === "mine" ? listPolls(u, { authorId: u.id, limit: 60 }) : tab === "todo" ? pollsTodo : openPolls;
  const lists = !hasLists || tab === "closed" ? [] : tab === "todo" ? listsTodo : listLists(u, { tab: tab === "mine" ? "mine" : "all" });
  // the lists shown whole: all of each (their tables)
  const whole = new Map(lists.filter((l) => l.showAll).map((l) => [l.id, getList(u, l.id)] as const));
  const canPoll = s.canCreate.polls === "members" || u.isMod;
  const canList = s.canCreate.lists === "members" || u.isMod;

  // shared costs: open till they're settled; waiting for you, what you have to pay; yours, the ones you started
  const splits = visibleSplits(u);
  const splitsTodo = splits.filter((c) => !c.draft && c.pay.length > 0);
  const costs = tab === "closed" ? splits.filter((c) => c.settled) : tab === "todo" ? splitsTodo : tab === "mine" ? splits.filter((c) => c.own) : splits.filter((c) => !c.settled);

  const pollsCol = hasPolls ? (
    <section className="pl-col polls" data-middle>
      <PlColumnHead kind="polls" n={polls.length} add={canPoll ? { href: "/polls/new", label: t("New poll") } : null} />
      <div className="stack loose">
        {polls.map((p) => (
          <PollCard key={p.id} poll={p} />
        ))}
        {!polls.length ? (
          <Empty icon={<Vote size={24} />} title={t(tab === "todo" ? "You've voted on everything" : "No polls here")}>
            {canPoll ? (
              <Link href="/polls/new" className="link">
                {t("Ask something")}
              </Link>
            ) : null}
          </Empty>
        ) : null}
      </div>
    </section>
  ) : undefined;
  const listsCol = hasLists ? (
    <section className="pl-col lists" data-middle>
      <PlColumnHead kind="lists" n={lists.length} add={canList ? { href: "/lists/new", label: t("New list") } : null} />
      <div className="stack loose">
        {lists.map((l) => (
          <ListCardView key={l.id} list={l} view={whole.get(l.id) ?? undefined} />
        ))}
        {!lists.length ? (
          <Empty icon={<ListChecks size={24} />} title={t(tab === "closed" ? "Lists don't close: they're all under Open." : tab === "todo" ? "Nothing to fill in" : "No lists here")}>
            {canList && tab !== "closed" ? (
              <Link href="/lists/new" className="link">
                {t("Make a list")}
              </Link>
            ) : null}
          </Empty>
        ) : null}
      </div>
    </section>
  ) : undefined;

  const costsCol = (
    <CostColumn
      cards={costs}
      n={costs.length}
      homes={splitHomes(u)}
      me={u.id}
      group
      middle
      empty={t(tab === "todo" ? "Nothing for you to pay" : tab === "closed" ? "Nothing settled yet" : tab === "mine" ? "You haven't started any" : "No shared costs here")}
    />
  );

  const label: Record<Tab, string> = {
    open: t("Open{polls}", { polls: "" }),
    todo: t("Waiting for you"),
    closed: t("Closed{polls}", { polls: "" }),
    mine: t("Mine"),
  };
  const kinds = 1 + (hasPolls ? 1 : 0) + (hasLists ? 1 : 0);
  return (
    // (each column is the middle, as wide as it's set)
    <div className={`page pl-page pl-${kinds}`}>
      <div className="page-head">
        <div>
          <span className="eyebrow">{t(both ? "Ask everyone · fill in together · share the costs" : hasPolls ? "Ask everyone · share the costs" : "Fill in together · share the costs")}</span>
          <h1 className="display page-title">{t(place.label)}</h1>
        </div>
      </div>
      <PollsAndLists
        tabs={tabs.map((id) => ({ id, label: label[id], n: id === "todo" ? pollsTodo.length + listsTodo.length + splitsTodo.length : undefined }))}
        tab={tab}
        start={start}
        polls={pollsCol}
        lists={listsCol}
        costs={costsCol}
        counts={{ polls: polls.length, lists: lists.length, costs: costs.length }}
      />
    </div>
  );
}

