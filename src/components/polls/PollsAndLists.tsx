"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { HandCoins, ListChecks, Plus, Vote } from "lucide-react";
import { useT } from "@/components/app/AppProvider";

export type PlKind = "polls" | "lists" | "costs";

const ICON = { polls: Vote, lists: ListChecks, costs: HandCoins };
const NAME = { polls: "Polls", lists: "Lists", costs: "Shared costs" };

/**
 * Polls, lists and shared costs side by side (the polls page, a group's tab), with the polls page's
 * tabs over them. Where they have too little room for a column each (a phone, a tablet, a group's tab
 * beside its side column on a smaller screen), one at a time with a switch between them (kept in the
 * address, so the tabs, a reload and Back keep it). One of them alone (the others switched off): just
 * that, and no switch.
 */
export function PollsAndLists({ tabs, tab, start, polls, lists, costs, counts }: { tabs?: { id: string; label: string; n?: number }[]; tab?: string; start: PlKind; polls?: ReactNode; lists?: ReactNode; costs?: ReactNode; counts: Partial<Record<PlKind, number>> }) {
  const t = useT();
  const [kind, setKind] = useState<PlKind>(start);
  const kinds = (["polls", "lists", "costs"] as const).filter((k) => !!{ polls, lists, costs }[k]);
  const many = kinds.length > 1;
  const show = (k: PlKind) => {
    setKind(k);
    const url = new URL(location.href);
    if (k !== kinds[0]) url.searchParams.set("kind", k);
    else url.searchParams.delete("kind");
    window.history.replaceState(null, "", url);
  };
  const href = (id: string) => `/polls?tab=${id}${many && kind !== kinds[0] ? `&kind=${kind}` : ""}`;
  return (
    <div className="pl-wrap" data-n={kinds.length}>
      {many ? (
        <div className="pl-switch" role="radiogroup" aria-label={t("Polls, lists or shared costs")}>
          {kinds.map((k) => {
            const Icon = ICON[k];
            return (
              <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? "on" : ""} onClick={() => show(k)}>
                <Icon size={16} /> <span className="pl-switch-name">{t(NAME[k])}</span> <span className="pl-n">{counts[k] ?? 0}</span>
              </button>
            );
          })}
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
        {costs}
      </div>
    </div>
  );
}

/** A column's name, how many, and New (a link, or its own button); one at a time, just New: the switch names them */
export function PlColumnHead({ kind, n, add, action }: { kind: PlKind; n: number; add?: { href: string; label: string } | null; action?: ReactNode }) {
  const t = useT();
  const Icon = ICON[kind];
  return (
    <div className="pl-col-h">
      <span className={`kind-icon ${kind === "polls" ? "poll" : kind === "lists" ? "list" : "cost"}`}>
        <Icon size={18} />
      </span>
      <h2>{t(NAME[kind])}</h2>
      <span className="pl-n">{n}</span>
      <span className="grow" />
      {add ? (
        <Link href={add.href} className="btn btn-sm">
          <Plus size={14} /> {add.label}
        </Link>
      ) : (
        (action ?? null)
      )}
    </div>
  );
}
