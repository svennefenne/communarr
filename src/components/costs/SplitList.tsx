"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { HandCoins, Lock, Plus, UsersRound } from "lucide-react";
import { useLive, useT } from "@/components/app/AppProvider";
import { Empty } from "@/components/ui/ui";
import { Widget } from "@/components/home/Widgets";
import { PlColumnHead } from "@/components/polls/PollsAndLists";
import type { SplitCard } from "@/lib/costMath";
import { NewSplit, type SplitHome } from "./forms";
import { dayRange, money } from "./parts";

/** what a split means for you, in a word and a colour */
export function MineLine({ c }: { c: SplitCard }) {
  const t = useT();
  if (c.mine === null) return <span className="cost-state">{t("You're not in it")}</span>;
  if (!c.expenses) return <span className="cost-state">{t("Nothing yet")}</span>;
  if (c.mine < 0) return <span className="cost-state owing">{t("You pay {amount} kr", { amount: money(-c.mine) })}</span>;
  if (c.mine > 0) return <span className="cost-state owed">{t("You get {amount} kr back", { amount: money(c.mine) })}</span>;
  return <span className="cost-state even">{c.settled ? t("Settled") : t("You're even")}</span>;
}

/** A split as a card: its days, how many expenses, its name, the total, and what it means for you (and its group, where splits of many are shown). */
export function CostCard({ c, group = false }: { c: SplitCard; group?: boolean }) {
  const t = useT();
  return (
    <Link href={c.href} className="panel cost-card">
      {c.draft ? <span className="cost-card-draft">{t("Draft")}</span> : null}
      <span className="eyebrow">{[dayRange(c.from, c.to), t.n(c.expenses, "{n} expense", "{n} expenses")].filter(Boolean).join(" · ")}</span>
      <b className="display cost-card-title">{c.title}</b>
      <span className="cost-card-total">
        <b className="mono">{money(c.total)} kr</b> <span className="muted small">· {t.n(c.people, "{n} person", "{n} people")}</span>
      </span>
      <span className="cost-card-foot">
        <MineLine c={c} />
        {c.private ? (
          <span className="tiny muted cost-card-group">
            <Lock size={13} aria-hidden /> {t("Private")}
          </span>
        ) : group && c.group ? (
          <span className="tiny muted cost-card-group">
            <UsersRound size={13} aria-hidden /> {c.group.name}
          </span>
        ) : null}
      </span>
    </Link>
  );
}

/**
 * Shared costs as a column beside the polls and lists (the polls page, a group's tab): the splits as
 * cards, its New (where homes says it can go), and the page again when one of them changes.
 */
export function CostColumn({ cards, n, homes, me, empty, middle, group }: { cards: SplitCard[]; n: number; homes: SplitHome[] | null; me: number; empty: string; middle?: boolean; group?: boolean }) {
  const t = useT();
  const router = useRouter();
  const [making, setMaking] = useState(false);
  useLive("split", () => router.refresh());
  const add = homes?.length ? (
    <button type="button" className="btn btn-sm" onClick={() => setMaking(true)}>
      <Plus size={14} /> {t("New split")}
    </button>
  ) : null;
  return (
    <section className="pl-col costs" data-middle={middle || undefined}>
      <PlColumnHead kind="costs" n={n} action={add} />
      <div className="stack loose">
        {cards.map((c) => (
          <CostCard key={c.id} c={c} group={group} />
        ))}
        {!cards.length ? (
          <Empty icon={<HandCoins size={24} />} title={empty}>
            {homes?.length ? (
              <button type="button" className="link" onClick={() => setMaking(true)}>
                {t("Split the costs of something")}
              </button>
            ) : null}
          </Empty>
        ) : null}
      </div>
      {making && homes?.length ? <NewSplit homes={homes} me={me} suggestion="" onClose={() => setMaking(false)} /> : null}
    </section>
  );
}

/** A section's splits as cards (the newest first), and making a new one. */
export function SplitList({ cards, home, me, suggestion }: { cards: SplitCard[]; home: SplitHome; me: number; suggestion: string }) {
  const t = useT();
  const router = useRouter();
  const [making, setMaking] = useState(false);
  useLive("split", (d) => {
    if ((d as { group: number | null }).group === home.id) router.refresh();
  });
  return (
    <>
      <div className="row between wrap sec-bar">
        <p className="small muted" style={{ margin: 0 }}>
          {cards.length ? t("Who paid what, and who pays whom: worked out to the öre.") : null}
        </p>
        {cards.length ? (
          <button type="button" className="btn btn-primary" onClick={() => setMaking(true)}>
            <Plus size={16} /> {t("New split")}
          </button>
        ) : null}
      </div>
      {cards.length ? (
        <div className="cost-cards">
          {cards.map((c) => (
            <CostCard key={c.id} c={c} />
          ))}
        </div>
      ) : (
        <div className="panel">
          <Empty icon={<HandCoins size={26} />} title={t("No shared costs yet")}>
            <div className="stack" style={{ alignItems: "center" }}>
              <span>{t("One for each time: write down who paid for what, and it works out who pays whom, with Swish.")}</span>
              <button type="button" className="btn btn-primary" onClick={() => setMaking(true)}>
                <Plus size={16} /> {t("New split")}
              </button>
            </div>
          </Empty>
        </div>
      )}
      {making ? <NewSplit homes={[home]} me={me} suggestion={suggestion} onClose={() => setMaking(false)} /> : null}
    </>
  );
}

/** The section's front: the newest split you're in, and what it means for you. */
export function CostsWidget({ c, base }: { c: SplitCard | null; base: string }) {
  const t = useT();
  return (
    <Widget title={t("Shared costs")} icon={<HandCoins size={14} />} href={base} more={t("All splits")}>
      {c ? (
        <Link href={`${base}/${c.id}`} className="cost-widget">
          <span className="cost-widget-head">
            <b className="ellipsis">{c.title}</b>
            <span className="mono small muted">{money(c.total)} kr</span>
          </span>
          <MineLine c={c} />
          {c.pay.length ? <span className="tiny muted">{c.pay.map((p) => t("{amount} kr to {name}", { amount: money(p.amount), name: p.to })).join(" · ")}</span> : null}
        </Link>
      ) : (
        <Link href={base} className="small muted cost-widget">
          {t("Who paid what on the trip, worked out and settled with Swish.")}
        </Link>
      )}
    </Widget>
  );
}
