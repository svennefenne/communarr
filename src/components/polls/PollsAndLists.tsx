"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ListChecks, Vote } from "lucide-react";
import { useT } from "@/components/app/AppProvider";

export type PlKind = "polls" | "lists";

/**
 * The polls page's tabs and what's under them: polls and lists side by side, each as wide as the
 * middle (as far as the screen goes); on a phone or a tablet one at a time, with a switch between
 * them (kept in the address, so the tabs, a reload and Back keep it). One of them alone (the other
 * switched off): just that, and no switch.
 */
export function PollsAndLists({ tabs, tab, start, polls, lists, counts }: { tabs: { id: string; label: string; n?: number }[]; tab: string; start: PlKind; polls?: ReactNode; lists?: ReactNode; counts: Record<PlKind, number> }) {
  const t = useT();
  const [kind, setKind] = useState<PlKind>(start);
  const both = !!polls && !!lists;
  const show = (k: PlKind) => {
    setKind(k);
    const url = new URL(location.href);
    if (k === "lists") url.searchParams.set("kind", "lists");
    else url.searchParams.delete("kind");
    window.history.replaceState(null, "", url);
  };
  const href = (id: string) => `/polls?tab=${id}${both && kind === "lists" ? "&kind=lists" : ""}`;
  return (
    <>
      {both ? (
        <div className="pl-switch" role="radiogroup" aria-label={t("Polls or lists")}>
          {(["polls", "lists"] as const).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? "on" : ""} onClick={() => show(k)}>
              {k === "polls" ? <Vote size={16} /> : <ListChecks size={16} />} {t(k === "polls" ? "Polls" : "Lists")} <span className="pl-n">{counts[k]}</span>
            </button>
          ))}
        </div>
      ) : null}
      <nav className="tabs">
        {tabs.map((x) => (
          <Link key={x.id} href={href(x.id)} className={tab === x.id ? "active" : ""} aria-current={tab === x.id ? "page" : undefined}>
            {x.label}
            {x.n ? <span className="n">{x.n}</span> : null}
          </Link>
        ))}
      </nav>
      <div className="pl-cols" data-show={kind}>
        {polls}
        {lists}
      </div>
    </>
  );
}
