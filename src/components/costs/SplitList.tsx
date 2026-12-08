"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { HandCoins, Plus } from "lucide-react";
import { useLive, useT } from "@/components/app/AppProvider";
import { Empty } from "@/components/ui/ui";
import { Widget } from "@/components/home/Widgets";
import type { SplitCard } from "@/lib/costMath";
import type { UserSummary } from "@/lib/types";
import { NewSplit } from "./forms";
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

/** A section's splits as cards (the newest first), and making a new one. */
export function SplitList({ cards, groupId, base, members, me, suggestion }: { cards: SplitCard[]; groupId: number; base: string; members: UserSummary[]; me: number; suggestion: string }) {
  const t = useT();
  const router = useRouter();
  const [making, setMaking] = useState(false);
  useLive("split", (d) => {
    if ((d as { group: number }).group === groupId) router.refresh();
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
            <Link key={c.id} href={`${base}/${c.id}`} className="panel cost-card">
              {c.draft ? <span className="cost-card-draft">{t("Draft")}</span> : null}
              <span className="eyebrow">{[dayRange(c.from, c.to), t.n(c.expenses, "{n} expense", "{n} expenses")].filter(Boolean).join(" · ")}</span>
              <b className="display cost-card-title">{c.title}</b>
              <span className="cost-card-total">
                <b className="mono">{money(c.total)} kr</b> <span className="muted small">· {t.n(c.people, "{n} person", "{n} people")}</span>
              </span>
              <MineLine c={c} />
            </Link>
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
      {making ? <NewSplit groupId={groupId} base={base} members={members} me={me} suggestion={suggestion} onClose={() => setMaking(false)} /> : null}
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
