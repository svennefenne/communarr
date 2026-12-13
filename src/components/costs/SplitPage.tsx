"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { ArrowLeft, Calculator, Check, Ellipsis, Eye, EyeOff, FileText, ImageIcon, Lock, Megaphone, Pencil, Plus, Send, Trash2, Undo2, UserPlus, UsersRound } from "lucide-react";
import { useLive, useT, useToast } from "@/components/app/AppProvider";
import { Dropdown, useConfirm } from "@/components/ui/ui";
import { relative } from "@/components/ui/Time";
import { balances, ctxOf, periodDays, settle, sharesOf, splitTotal, swishNumber, type SplitExpense, type SplitPerson, type SplitView, type Transfer } from "@/lib/costMath";
import type { UserSummary } from "@/lib/types";
import { deleteSplitAction, markPaidAction, setCalcPublicAction, undoPaymentAction } from "@/app/actions/costs";
import { ExpenseForm } from "./ExpenseForm";
import { AddPeople, PersonForm, SplitPicture, SplitSettings, SplitViewers } from "./forms";
import { SendDialog } from "./SendDialog";
import { dayLabel, dayRange, money, PersonMark, SpanLabel, SwishPay } from "./parts";

const first = (name: string) => name.split(" ")[0] || name;

/**
 * A split's page: your part first (what you pay, to whom, with Swish; or what you get back), then
 * everyone's balance against a shared zero, what was paid, and who pays whom to settle it. A draft says
 * so first, with a look at what each will get and the way to publish it.
 */
export function SplitPage({ v, members, base, groupName }: { v: SplitView; members: UserSummary[]; base: string; groupName: string }) {
  const t = useT();
  const toast = useToast();
  const router = useRouter();
  const { confirm, node } = useConfirm();
  const [, start] = useTransition();
  const [open, setOpen] = useState<
    | { kind: "expense"; e: SplitExpense | null }
    | { kind: "person"; p: SplitPerson }
    | { kind: "settings" }
    | { kind: "picture" }
    | { kind: "viewers" }
    | { kind: "add" }
    | { kind: "send"; mode: "publish" | "send" }
    | null
  >(null);
  const preview = `${base}/${v.id}/preview`;
  const calc = `/api/costs/${v.id}/pdf?key=${v.pdfKey}`;
  useLive("split", (d) => {
    if ((d as { id: number }).id === v.id) router.refresh();
  });

  const bs = useMemo(() => balances(v), [v]);
  const transfers = useMemo(() => settle(v), [v]);
  const ctx = useMemo(() => ctxOf(v), [v]);
  const period = useMemo(() => periodDays(v.firstDay, v.lastDay), [v.firstDay, v.lastDay]);
  const total = splitTotal(v);
  const order = v.people.map((p) => p.id);
  const person = (id: number) => v.people.find((p) => p.id === id);
  const name = (id: number) => person(id)?.name ?? "?";
  const biggest = Math.max(1, ...bs.map((b) => Math.abs(b.net)));
  const me = v.me ? bs.find((b) => b.person.id === v.me) : null;
  const message = v.title || groupName;
  const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${money(Math.abs(n))}`;
  // (the year beside a day only when the expenses span more than one)
  const years = new Set(v.expenses.map((e) => e.day.slice(0, 4)));

  const paid = (tr: Transfer) =>
    confirm(t("Has {from} paid {amount} kr to {to}?", { from: name(tr.from), to: name(tr.to), amount: money(tr.amount) }), t("Yes, it's paid"), async () => {
      const r = await markPaidAction(v.id, tr);
      if (!r.ok) return toast(r.error, { kind: "err" });
      toast(t("Marked as paid."));
    });
  const canMark = (tr: Transfer) => v.manage || tr.from === v.me || tr.to === v.me;
  const showCalc = (on: boolean) =>
    start(async () => {
      const r = await setCalcPublicAction(v.id, on);
      if (!r.ok) return toast(r.error, { kind: "err" });
      toast(on ? t("The calculation is on the page now, for everyone who sees it.") : t("Only you who run it see the calculation now."));
    });
  const remove = () =>
    confirm(t("Delete {title}, with all its expenses and payments? It can't be undone.", { title: v.title }), t("Delete"), async () => {
      const r = await deleteSplitAction(v.id);
      if (!r.ok) return toast(r.error, { kind: "err" });
      router.push(base);
    });

  /** "Anna paid · all 8 · by the day" */
  const line = (e: SplitExpense) => {
    const ids = [...sharesOf(e, order, ctx).keys()];
    const sharing = v.people.filter((p) => !p.exempt).length;
    const who = !ids.length
      ? t("nobody who pays")
      : ids.length === sharing && sharing > 2
        ? t("all {n}", { n: ids.length })
        : ids.length <= 2
          ? ids.map((id) => first(name(id))).join(t(" and "))
          : t("{n} people", { n: ids.length });
    const how = e.mode === "days" ? ` · ${t("by the day")}` : e.mode === "shares" ? ` · ${t("in shares")}` : e.mode === "exact" ? ` · ${t("exact amounts")}` : "";
    return `${t("{name} paid", { name: first(name(e.paidBy)) })} · ${who}${how}`;
  };

  return (
    <div className="cost-page">
      <div className="cost-top">
        <Link href={base} className="btn btn-ghost btn-sm">
          <ArrowLeft size={15} /> {t("All splits")}
        </Link>
        <div className="row" style={{ gap: 8 }}>
          {v.add ? (
            <button type="button" className="btn btn-primary" disabled={v.people.length === 0} onClick={() => setOpen({ kind: "expense", e: null })}>
              <Plus size={16} /> {t("Expense")}
            </button>
          ) : null}
          {v.manage ? (
            <Dropdown label={t("More")} className="icon-btn" button={<Ellipsis size={18} />}>
              <button type="button" className="menu-item" data-close onClick={() => setOpen({ kind: "settings" })}>
                <Pencil size={16} /> {t("Name, days and message")}
              </button>
              {v.groupId === null ? (
                <button type="button" className="menu-item" data-close onClick={() => setOpen({ kind: "viewers" })}>
                  <UsersRound size={16} /> {t("Who sees the split")}
                </button>
              ) : null}
              <button type="button" className="menu-item" data-close onClick={() => setOpen({ kind: "picture" })}>
                <ImageIcon size={16} /> {v.background ? t("The picture behind the PDF") : t("A picture behind the PDF")}
              </button>
              <Link href={preview} className="menu-item" data-close>
                <Eye size={16} /> {v.draft ? t("Look it over") : t("Preview what each gets")}
              </Link>
              {v.expenses.length ? (
                <a href={calc} className="menu-item" target="_blank" rel="noopener">
                  <Calculator size={16} /> {t("Show the calculation")}
                </a>
              ) : (
                <button type="button" className="menu-item" disabled>
                  <Calculator size={16} /> {t("Show the calculation")}
                </button>
              )}
              {v.calcPublic ? (
                <button type="button" className="menu-item" data-close onClick={() => showCalc(false)}>
                  <EyeOff size={16} /> {t("Take the calculation off the page")}
                </button>
              ) : (
                <button type="button" className="menu-item" data-close onClick={() => showCalc(true)}>
                  <Megaphone size={16} /> {t("Publish the calculation on the page")}
                </button>
              )}
              {v.draft ? (
                <button type="button" className="menu-item" data-close onClick={() => setOpen({ kind: "send", mode: "publish" })}>
                  <Send size={16} /> {t("Publish")}
                </button>
              ) : (
                <button type="button" className="menu-item" data-close disabled={!v.expenses.length} onClick={() => setOpen({ kind: "send", mode: "send" })}>
                  <Send size={16} /> {t("Send everyone their part")}
                </button>
              )}
              <button type="button" className="menu-item danger" data-close onClick={remove}>
                <Trash2 size={16} /> {t("Delete the split")}
              </button>
            </Dropdown>
          ) : null}
        </div>
      </div>

      {v.draft ? (
        <section className="panel cost-draft" aria-label={t("Draft")}>
          <span className="cost-draft-text">
            <span className="eyebrow">{t("Draft")}</span>
            <span className="small">
              {v.groupId === null
                ? t("Only you see it, and nobody hears of it. Put everyone and everything in, look at what each will get, then publish it.")
                : t("Only you and the group's admins see it, and nobody hears of it. Put everyone and everything in, look at what each will get, then publish it.")}
            </span>
          </span>
          <span className="cost-draft-act">
            <Link href={preview} className="btn btn-ghost">
              <Eye size={15} /> {t("Look it over")}
            </Link>
            {v.manage ? (
              <button type="button" className="btn btn-primary" onClick={() => setOpen({ kind: "send", mode: "publish" })}>
                <Send size={15} /> {t("Publish")}
              </button>
            ) : null}
          </span>
        </section>
      ) : null}

      <header className="cost-head">
        <span className="eyebrow">
          {[dayRange(v.firstDay, v.lastDay), t.n(v.expenses.length, "{n} expense", "{n} expenses")].filter(Boolean).join(" · ")}
        </span>
        <h1 className="display cost-title">{v.title}</h1>
        <p className="cost-total">
          <span className="muted">{t("In all")}</span> <b className="mono">{money(total)} kr</b>
          <span className="muted"> · {t.n(v.people.length, "{n} person", "{n} people")}</span>
        </p>
        <Where v={v} onEdit={() => setOpen({ kind: "viewers" })} />
        {v.calcPublic && v.expenses.length ? (
          <a className="cost-pdf small" href={calc} target="_blank" rel="noopener">
            <Calculator size={14} aria-hidden /> {t("The whole calculation, as a PDF")}
          </a>
        ) : null}
        {v.sentAt ? (
          <p className="tiny muted cost-sent" suppressHydrationWarning>
            {t("Sent out {when} by {name}.", { when: relative(v.sentAt), name: v.sentBy ?? "?" })}
          </p>
        ) : null}
        {v.message ? <p className="cost-message">{v.message}</p> : null}
      </header>

      {me ? <MyPart v={v} me={me.person} net={me.net} transfers={transfers} message={message} onPaid={paid} onEditMe={() => setOpen({ kind: "person", p: me.person })} /> : null}

      <div className="cost-grid">
        <section className="panel cost-people" aria-labelledby="cost-people">
          <div className="panel-head">
            <span className="eyebrow" id="cost-people">
              {t("Who's in it")}
            </span>
            {v.manage ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen({ kind: "add" })}>
                <UserPlus size={14} /> {t("Add")}
              </button>
            ) : null}
          </div>
          <ul>
            {bs.map((b) => {
              const p = b.person;
              const tone = b.net > 0 ? "owed" : b.net < 0 ? "owing" : "even";
              const days = ctx.days.get(p.id) ?? 0;
              const sub = p.exempt
                ? t("Pays nothing")
                : period.length && days < period.length
                  ? t("{n} of {of} days", { n: days, of: period.length })
                  : swishNumber(p.phone)
                    ? "Swish"
                    : "";
              const can = v.manage || v.me === p.id;
              const Tag = can ? "button" : "div";
              return (
                <li key={p.id}>
                  <Tag {...(can ? { type: "button" as const, onClick: () => setOpen({ kind: "person", p }) } : {})} className={`cost-person ${can ? "can" : ""}`}>
                    <PersonMark p={p} size={34} />
                    <span className="cost-person-who">
                      <b className="ellipsis">
                        {p.name}
                        {v.me === p.id ? <span className="muted"> ({t("you")})</span> : null}
                      </b>
                      <span className="tiny muted mono cost-person-paid">
                        <span>
                          {t("paid")} {money(b.paid)} kr
                        </span>
                        <span className="cost-sep"> · </span>
                        <span>
                          {t("share")} {money(b.share)} kr
                        </span>
                      </span>
                      <span className="tiny muted ellipsis">
                        {sub ? <span className={p.exempt || (period.length && days < period.length) ? "cost-flag" : ""}>{sub}</span> : null}
                        {p.note ? ` · ${p.note}` : ""}
                      </span>
                    </span>
                    <span className="cost-person-sums">
                      <span className="tiny muted mono cost-person-paid">
                        <span>
                          {t("paid")} {money(b.paid)} kr
                        </span>
                        <span className="cost-sep"> · </span>
                        <span>
                          {t("share")} {money(b.share)} kr
                        </span>
                      </span>
                      <b className={`cost-net mono ${tone}`}>{b.net === 0 ? t("even") : `${signed(b.net)} kr`}</b>
                    </span>
                    {/* the balance from a shared zero in the middle: owed grows right, owing left */}
                    <span className="cost-bar" aria-hidden>
                      <span className={tone} style={{ width: `${(Math.abs(b.net) / biggest) * 50}%` }} />
                    </span>
                  </Tag>
                </li>
              );
            })}
          </ul>
        </section>

        <div className="stack loose">
          <section className="panel cost-expenses" aria-labelledby="cost-expenses">
            <div className="panel-head">
              <span className="eyebrow" id="cost-expenses">
                {t("Expenses")}
              </span>
            </div>
            {v.expenses.length ? (
              <ul>
                {[...v.expenses].reverse().map((e) => {
                  const none = sharesOf(e, order, ctx).size === 0;
                  const inner = (
                    <>
                      <span className="cost-ex-day mono">
                        <SpanLabel e={e} period={period} year={years.size > 1} />
                      </span>
                      <span className="cost-ex-what">
                        <b className="ellipsis">{e.text || t("Expense")}</b>
                        <span className={`tiny ellipsis ${none ? "cost-danger" : "muted"}`}>{none ? t("Nobody who pays shares it: it isn't counted.") : line(e)}</span>
                      </span>
                      <b className="cost-ex-amount mono">{money(e.amount)} kr</b>
                    </>
                  );
                  return (
                    <li key={e.id}>
                      {e.canEdit ? (
                        <button type="button" className="cost-ex can" onClick={() => setOpen({ kind: "expense", e })}>
                          {inner}
                        </button>
                      ) : (
                        <div className="cost-ex">{inner}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="small muted cost-none">{v.add ? t("Nothing yet. Add what you paid: the house, the groceries, the drinks.") : t("Nothing yet.")}</p>
            )}
          </section>

          <section className="panel cost-settle" aria-labelledby="cost-settle">
            <div className="panel-head">
              <span className="eyebrow" id="cost-settle">
                {t("Settling up")}
              </span>
            </div>
            {transfers.length ? (
              <ul>
                {transfers.map((tr) => (
                  <li key={`${tr.from}>${tr.to}`} className="cost-transfer">
                    <span className="cost-transfer-who">
                      <PersonMark p={person(tr.from)!} size={24} />
                      <b className="ellipsis">{first(name(tr.from))}</b>
                      <span className="muted">→</span>
                      <PersonMark p={person(tr.to)!} size={24} />
                      <b className="ellipsis">{first(name(tr.to))}</b>
                    </span>
                    <b className="mono">{money(tr.amount)} kr</b>
                    {canMark(tr) ? (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => paid(tr)}>
                        <Check size={14} /> {t("Paid")}
                      </button>
                    ) : (
                      <span />
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="small muted cost-none">{v.expenses.length ? t("Everything is settled.") : t("Once there are expenses, who pays whom is here.")}</p>
            )}
            {v.payments.length ? (
              <>
                <div className="cost-sub eyebrow">{t("Already paid")}</div>
                <ul>
                  {[...v.payments].reverse().map((p) => (
                    <li key={p.id} className="cost-transfer done">
                      <span className="cost-transfer-who">
                        <b className="ellipsis">{first(name(p.from))}</b>
                        <span className="muted">→</span>
                        <b className="ellipsis">{first(name(p.to))}</b>
                        <span className="tiny muted">{dayLabel(p.day)}</span>
                      </span>
                      <span className="mono muted">{money(p.amount)} kr</span>
                      {p.canUndo ? (
                        <button
                          type="button"
                          className="icon-btn sm"
                          title={t("Undo")}
                          aria-label={t("Undo")}
                          onClick={() =>
                            start(async () => {
                              const r = await undoPaymentAction(p.id);
                              if (!r.ok) toast(r.error, { kind: "err" });
                            })
                          }
                        >
                          <Undo2 size={14} />
                        </button>
                      ) : (
                        <span />
                      )}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </section>
        </div>
      </div>

      {open?.kind === "expense" ? <ExpenseForm v={v} expense={open.e} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "person" ? <PersonForm v={v} p={open.p} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "settings" ? <SplitSettings v={v} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "picture" ? <SplitPicture v={v} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "viewers" ? <SplitViewers v={v} members={members} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "add" ? <AddPeople v={v} members={members} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "send" ? <SendDialog v={v} mode={open.mode} preview={preview} onClose={() => setOpen(null)} onEditPerson={(p) => setOpen({ kind: "person", p })} /> : null}
      {node}
    </div>
  );
}

/**
 * Who sees it, under its total (not in a section: its head says whose it is): a group's members, or
 * those in it and whoever else was picked (whoever runs it changes that here).
 */
function Where({ v, onEdit }: { v: SplitView; onEdit: () => void }) {
  const t = useT();
  if (v.group?.section) return null;
  if (v.group)
    return (
      <p className="tiny muted cost-where">
        <UsersRound size={13} aria-hidden /> {t("Everyone in {group} sees it.", { group: v.group.name })}
      </p>
    );
  const names = v.viewers.map((m) => m.name);
  const list = names.length > 1 ? `${names.slice(0, -1).join(", ")}${t(" and ")}${names.at(-1)}` : (names[0] ?? "");
  const text = names.length ? t("Those in it see it, and {names}.", { names: list }) : t("Only those in it see it.");
  return (
    <p className="tiny muted cost-where">
      <Lock size={13} aria-hidden />{" "}
      {v.manage ? (
        <button type="button" className="link" onClick={onEdit}>
          {text}
        </button>
      ) : (
        text
      )}
    </p>
  );
}

/**
 * Your part, first on the page: what you pay and to whom (with Swish, and a button to say it's done), or
 * what you get back and from whom; or that you're even.
 */
export function MyPart({ v, me, net, transfers, message, onPaid, onEditMe }: { v: SplitView; me: SplitPerson; net: number; transfers: Transfer[]; message: string; onPaid: (tr: Transfer) => void; onEditMe: () => void }) {
  const t = useT();
  const person = (id: number) => v.people.find((p) => p.id === id)!;
  const pays = transfers.filter((tr) => tr.from === me.id);
  const gets = transfers.filter((tr) => tr.to === me.id);
  const tone = pays.length ? "owing" : gets.length ? "owed" : "even";
  const done = v.payments.filter((p) => p.from === me.id || p.to === me.id);
  return (
    <section className={`panel cost-mine ${tone}`} aria-label={t("Your part")}>
      <div className="cost-mine-head">
        <span className="eyebrow">{t("Your part")}</span>
        <h2 className="display cost-mine-sum">
          {!v.expenses.length
            ? t("Nothing yet")
            : pays.length
              ? t("You pay {amount} kr", { amount: money(-net) })
              : gets.length
                ? t("You get {amount} kr back", { amount: money(net) })
                : t("You're even")}
        </h2>
        {!pays.length && !gets.length && done.length ? (
          <p className="small muted">
            {done.map((p) => (p.from === me.id ? t("You paid {amount} kr to {name}.", { amount: money(p.amount), name: person(p.to).name }) : t("{name} paid you {amount} kr.", { amount: money(p.amount), name: person(p.from).name }))).join(" ")}
          </p>
        ) : null}
        {me.exempt ? <p className="small muted">{t("You pay nothing{why}, but you get back what you paid.", { why: me.note ? ` (${me.note})` : "" })}</p> : null}
        {v.expenses.length ? (
          <a className="cost-pdf small" href={`/api/costs/${v.id}/pdf?person=${me.id}&key=${v.pdfKey}`} target="_blank" rel="noopener">
            <FileText size={14} aria-hidden /> {t("Everything, as a PDF")}
          </a>
        ) : null}
        {gets.length && !swishNumber(me.phone) ? (
          <p className="small">
            {t("Give your Swish number, so the others can pay you with a tap.")}{" "}
            <button type="button" className="link" onClick={onEditMe}>
              {t("Add it")}
            </button>
          </p>
        ) : null}
      </div>
      {pays.length ? (
        <ul className="cost-mine-list">
          {pays.map((tr) => (
            <li key={tr.to}>
              <div className="cost-mine-to">
                <PersonMark p={person(tr.to)} size={36} />
                <span className="cost-mine-text">
                  <span className="small muted">{t("To")}</span> <b>{person(tr.to).name}</b>
                  <b className="mono cost-mine-amount">{money(tr.amount)} kr</b>
                </span>
              </div>
              <div className="cost-mine-act">
                <SwishPay to={person(tr.to)} amount={tr.amount} message={message} />
                <button type="button" className="btn btn-ghost" onClick={() => onPaid(tr)}>
                  <Check size={15} /> {t("I've paid")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : gets.length ? (
        <ul className="cost-mine-list">
          {gets.map((tr) => (
            <li key={tr.from}>
              <div className="cost-mine-to">
                <PersonMark p={person(tr.from)} size={36} />
                <span className="cost-mine-text">
                  <b>{person(tr.from).name}</b> <span className="small muted">{t("pays you")}</span>
                  <b className="mono cost-mine-amount">{money(tr.amount)} kr</b>
                </span>
              </div>
              <div className="cost-mine-act">
                <button type="button" className="btn btn-ghost" onClick={() => onPaid(tr)}>
                  <Check size={15} /> {t("Received")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
