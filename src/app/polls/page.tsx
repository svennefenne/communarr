import Link from "next/link";
import { notFound } from "next/navigation";
import { ListChecks, Plus, Vote } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { requestT } from "@/lib/t";
import { listPolls } from "@/lib/polls";
import { getList, listLists } from "@/lib/lists";
import { getSettings } from "@/lib/settings";
import { PollCard } from "@/components/feed/PollCard";
import { ListCardView } from "@/components/lists/ListCard";
import { PollsAndLists } from "@/components/polls/PollsAndLists";
import { pollsAndLists } from "@/components/shell/nav";
import { Empty } from "@/components/ui/ui";

export async function generateMetadata() {
  const place = pollsAndLists(getSettings().features);
  return { title: (await requestT())(place?.label ?? "Polls") };
}
export const dynamic = "force-dynamic";

type Tab = "open" | "todo" | "closed" | "mine";

/**
 * Polls and lists, one page: side by side, each as wide as the middle (one at a time on a phone or a
 * tablet). Either alone when the other's switched off. The lists page leads here (?kind=lists).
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
  // (lists don't close: no Closed when they're alone)
  const tabs: Tab[] = hasPolls ? ["open", "todo", "closed", "mine"] : ["open", "todo", "mine"];
  const tab: Tab = tabs.includes(q.tab as Tab) ? (q.tab as Tab) : "open";
  const start = hasLists && (!hasPolls || q.kind === "lists") ? "lists" : "polls";

  // what's yours to answer, for the count on its tab
  const openPolls = hasPolls && (tab === "open" || tab === "todo" || both) ? listPolls(u, { state: "open", limit: 60 }) : [];
  const pollsTodo = openPolls.filter((p) => !p.voted);
  const listsTodo = hasLists && (tab === "todo" || both) ? listLists(u, { tab: "todo" }) : [];

  const polls = !hasPolls ? [] : tab === "closed" ? listPolls(u, { state: "closed", limit: 40 }) : tab === "mine" ? listPolls(u, { authorId: u.id, limit: 60 }) : tab === "todo" ? pollsTodo : openPolls;
  const lists = !hasLists || tab === "closed" ? [] : tab === "todo" ? listsTodo : listLists(u, { tab: tab === "mine" ? "mine" : "all" });
  // the lists shown whole: all of each (their tables)
  const whole = new Map(lists.filter((l) => l.showAll).map((l) => [l.id, getList(u, l.id)] as const));
  const canPoll = s.canCreate.polls === "members" || u.isMod;
  const canList = s.canCreate.lists === "members" || u.isMod;

  const pollsCol = hasPolls ? (
    <section className="pl-col polls" data-middle={both || undefined}>
      {both ? <ColumnHead kind="polls" title={t("Polls")} n={polls.length} add={canPoll ? t("New poll") : null} /> : null}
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
    <section className="pl-col lists" data-middle={both || undefined}>
      {both ? <ColumnHead kind="lists" title={t("Lists")} n={lists.length} add={canList ? t("New list") : null} /> : null}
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

  const label: Record<Tab, string> = {
    open: both || hasPolls ? t("Open{polls}", { polls: "" }) : t("All lists"),
    todo: both ? t("Waiting for you") : hasPolls ? t("Not voted yet") : t("To fill in"),
    closed: t("Closed{polls}", { polls: "" }),
    mine: t("Mine"),
  };
  const add = !both ? (hasPolls ? (canPoll ? (["/polls/new", t("New poll")] as const) : null) : canList ? (["/lists/new", t("New list")] as const) : null) : null;
  return (
    // (both: each column is the middle, as wide as it's set; one alone: the page is)
    <div className={`page pl-page ${both ? "" : "narrow follows-middle"}`} data-middle={both ? undefined : true}>
      <div className="page-head">
        <div>
          <span className="eyebrow">{t(both ? "Ask everyone · fill in together" : hasPolls ? "Ask everyone" : "Fill in together")}</span>
          <h1 className="display page-title">{t(place.label)}</h1>
        </div>
        {add ? (
          <div className="page-actions">
            <Link href={add[0]} className="btn btn-primary">
              <Plus size={16} /> {add[1]}
            </Link>
          </div>
        ) : null}
      </div>
      <PollsAndLists
        tabs={tabs.map((id) => ({ id, label: label[id], n: id === "todo" && both ? pollsTodo.length + listsTodo.length : undefined }))}
        tab={tab}
        start={start}
        polls={pollsCol}
        lists={listsCol}
        counts={{ polls: polls.length, lists: lists.length }}
      />
    </div>
  );
}

/** A column's name, how many, and New (on a phone or a tablet just New: the switch names them) */
function ColumnHead({ kind, title, n, add }: { kind: "polls" | "lists"; title: string; n: number; add: string | null }) {
  return (
    <div className="pl-col-h">
      <span className={`kind-icon ${kind === "polls" ? "poll" : "list"}`}>{kind === "polls" ? <Vote size={18} /> : <ListChecks size={18} />}</span>
      <h2>{title}</h2>
      <span className="pl-n">{n}</span>
      <span className="grow" />
      {add ? (
        <Link href={kind === "polls" ? "/polls/new" : "/lists/new"} className="btn btn-sm">
          <Plus size={14} /> {add}
        </Link>
      ) : null}
    </div>
  );
}
