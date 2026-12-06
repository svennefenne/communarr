"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ListChecks, Plus, Vote } from "lucide-react";
import { useT } from "@/components/app/AppProvider";

export type PlKind = "polls" | "lists";

/**
 * Polls and lists side by side (the polls page, a group's tab), with the polls page's tabs over
 * both. Where they have too little room for two columns (a phone, a tablet, a group's tab beside its
 * side column on a smaller screen), one at a time with a switch between them (kept in the address, so
 * the tabs, a reload and Back keep it). One of them alone (the other switched off): just that, and no
 * switch.
 */
export function PollsAndLists({ tabs, tab, start, polls, lists, counts }: { tabs?: { id: string; label: string; n?: number }[]; tab?: string; start: PlKind; polls?: ReactNode; lists?: ReactNode; counts: Record<PlKind, number> }) {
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
    <div className="pl-wrap">
      {both ? (
        <div className="pl-switch" role="radiogroup" aria-label={t("Polls or lists")}>
          {(["polls", "lists"] as const).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? "on" : ""} onClick={() => show(k)}>
              {k === "polls" ? <Vote size={16} /> : <ListChecks size={16} />} {t(k === "polls" ? "Polls" : "Lists")} <span className="pl-n">{counts[k]}</span>
            </button>
          ))}
        </div>
      ) : null}
      {tabs ? (
        <nav className="tabs">
          {tabs.map((x) => (
            <Link key={x.id} href={href(x.id)} className={tab === x.id ? "active" : ""} aria-current={tab === x.id ? "page" : undefined}>
              {x.label}
              {x.n ? <span className="n">{x.n}</span> : null}
            </Link>
          ))}
        </nav>
      ) : null}
      <div className="pl-cols" data-show={kind}>
        {polls}
        {lists}
      </div>
    </div>
  );
}

/** A column's name, how many, and New (one at a time, just New: the switch names them) */
export function PlColumnHead({ kind, n, add }: { kind: PlKind; n: number; add?: { href: string; label: string } | null }) {
  const t = useT();
  return (
    <div className="pl-col-h">
      <span className={`kind-icon ${kind === "polls" ? "poll" : "list"}`}>{kind === "polls" ? <Vote size={18} /> : <ListChecks size={18} />}</span>
      <h2>{t(kind === "polls" ? "Polls" : "Lists")}</h2>
      <span className="pl-n">{n}</span>
      <span className="grow" />
      {add ? (
        <Link href={add.href} className="btn btn-sm">
          <Plus size={14} /> {add.label}
        </Link>
      ) : null}
    </div>
  );
}
