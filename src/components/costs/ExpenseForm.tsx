"use client";

import { useMemo, useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { useT, useToast } from "@/components/app/AppProvider";
import { DateField } from "@/components/ui/DateTime";
import { Modal, useConfirm } from "@/components/ui/ui";
import { ctxOf, periodDays, readAmount, sharesOf, type SplitExpense, type SplitMode, type SplitView } from "@/lib/costMath";
import { removeExpenseAction, saveExpenseAction } from "@/app/actions/costs";
import { money, PersonMark } from "./parts";

const pad = (n: number) => String(n).padStart(2, "0");
const todayHere = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/**
 * An expense: what, how much, when, who paid, and who it's for. By the day (the house, the food: as
 * many days' worth as each was there), equally (something on one day: those there that day are ticked to
 * start with), in shares, or in exact amounts. Each one's part is shown as it will be counted.
 */
export function ExpenseForm({ v, expense, onClose }: { v: SplitView; expense: SplitExpense | null; onClose: () => void }) {
  const t = useT();
  const toast = useToast();
  const { confirm, node } = useConfirm();
  const [pending, start] = useTransition();
  const period = useMemo(() => periodDays(v.firstDay, v.lastDay), [v.firstDay, v.lastDay]);
  const ctx = useMemo(() => ctxOf(v), [v]);
  const order = v.people.map((p) => p.id);
  const hasDays = period.length > 0;

  const [text, setText] = useState(expense?.text ?? "");
  const [amount, setAmount] = useState(expense ? money(expense.amount) : "");
  const [day, setDay] = useState(() => expense?.day || (hasDays ? (period.includes(todayHere()) ? todayHere() : period[0]!) : todayHere()));
  const [paidBy, setPaidBy] = useState(expense?.paidBy ?? v.me ?? v.people.find((p) => !p.exempt)?.id ?? v.people[0]?.id ?? 0);
  const [mode, setMode] = useState<SplitMode>(expense?.mode ?? (hasDays ? "days" : "equal"));
  /** equal, days: who's in (1); shares: their weight; exact: what was typed, in kronor */
  const [parts, setParts] = useState<Record<number, string>>(() =>
    Object.fromEntries(v.people.map((p) => [p.id, expense ? (expense.mode === "exact" ? (expense.parts[p.id] ? money(expense.parts[p.id]!) : "") : String(expense.parts[p.id] ?? 0)) : "1"])),
  );
  // (until someone ticks by hand, "equal" starts with those who were there that day)
  const [touched, setTouched] = useState(!!expense);
  const thereOn = (d: string) => new Set(v.people.filter((p) => !p.days || p.days.includes(d)).map((p) => p.id));

  const ore = readAmount(amount) ?? 0;
  const numeric = useMemo(
    () => Object.fromEntries(order.map((id) => [id, mode === "exact" ? (readAmount(parts[id] ?? "") ?? 0) : Math.max(0, Math.round(Number(parts[id]) || 0))])) as Record<number, number>,
    [parts, mode, order],
  );
  const shares = sharesOf({ amount: ore, mode, parts: numeric }, order, ctx);
  const written = mode === "exact" ? order.filter((id) => !ctx.exempt.has(id)).reduce((s, id) => s + (numeric[id] ?? 0), 0) : 0;
  const left = ore - written;

  const ticksFor = (m: SplitMode, d: string) => {
    const there = hasDays && m === "equal" ? thereOn(d) : null;
    return Object.fromEntries(order.map((id) => [id, !there || there.has(id) ? "1" : "0"]));
  };
  const switchMode = (next: SplitMode) => {
    const inIds = order.filter((id) => (numeric[id] ?? 0) > 0);
    if (next === "exact") {
      const ids = inIds.length ? inIds : order;
      const start = sharesOf({ amount: ore, mode: "equal", parts: Object.fromEntries(ids.map((id) => [id, 1])) }, order, ctx);
      setParts(Object.fromEntries(order.map((id) => [id, start.get(id) ? money(start.get(id)!) : ""])));
    } else if (!touched && (next === "equal" || next === "days")) setParts(ticksFor(next, day));
    else setParts(Object.fromEntries(order.map((id) => [id, inIds.length && !inIds.includes(id) ? "0" : "1"])));
    setMode(next);
  };
  const changeDay = (d: string) => {
    setDay(d);
    if (!touched && mode === "equal") setParts(ticksFor("equal", d));
  };

  const save = () => {
    if (!ore) return toast(t("Write an amount."), { kind: "err" });
    if (!shares.size) return toast(t("Pick who it's for (someone who pays)."), { kind: "err" });
    if (mode === "exact" && left !== 0) return toast(t("The amounts don't add up: {left} kr left to share out.", { left: money(left) }), { kind: "err" });
    start(async () => {
      const r = await saveExpenseAction(v.id, expense?.id ?? null, { day, text, amount: ore, paidBy, mode, parts: numeric });
      if (!r.ok) return toast(r.error, { kind: "err" });
      onClose();
    });
  };
  const remove = () =>
    confirm(t("Take away this expense?"), t("Take away"), async () => {
      const r = await removeExpenseAction(expense!.id);
      if (!r.ok) return toast(r.error, { kind: "err" });
      onClose();
    });

  const MODES: { m: SplitMode; label: string }[] = [
    ...(hasDays ? [{ m: "days" as const, label: t("By the day") }] : []),
    { m: "equal", label: t("Equally") },
    { m: "shares", label: t("In shares") },
    { m: "exact", label: t("Exact") },
  ];
  const how: Record<SplitMode, string> = {
    days: t("As many days' worth as each was there: for the house, the food and what was for the whole stay."),
    equal: hasDays ? t("The same for each: for something on one day. Those there that day are ticked.") : t("The same for each of those ticked."),
    shares: t("By shares: a couple as two, a child as one."),
    exact: t("What each had, written in. Any left over is shared equally."),
  };

  return (
    <Modal
      title={expense ? t("Expense") : t("Add what you paid")}
      onClose={onClose}
      footer={
        <>
          {expense ? (
            <button type="button" className="btn btn-ghost cost-danger" onClick={remove} style={{ marginRight: "auto" }}>
              <Trash2 size={15} /> {t("Take away")}
            </button>
          ) : null}
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t("Cancel")}
          </button>
          <button type="button" className={`btn btn-primary ${pending ? "loading" : ""}`} disabled={pending} onClick={save}>
            {expense ? t("Save") : t("Add")}
          </button>
        </>
      }
    >
      <form
        className="stack cost-form"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="field">
          <label htmlFor="ex-what">{t("What")}</label>
          <input id="ex-what" className="input" autoFocus={!expense} maxLength={120} value={text} placeholder={t("The house, groceries, drinks…")} onChange={(e) => setText(e.target.value)} />
        </div>
        <div className="cost-pair">
          <div className="field">
            <label htmlFor="ex-amount">{t("Amount (kr)")}</label>
            <input id="ex-amount" className="input mono" inputMode="decimal" value={amount} placeholder="0" onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="ex-day">{t("Day")}</label>
            <DateField id="ex-day" value={day} onChange={changeDay} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="ex-paid">{t("Paid by")}</label>
          <select id="ex-paid" className="select" value={paidBy} onChange={(e) => setPaidBy(Number(e.target.value))}>
            {v.people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <fieldset className="cost-for">
          <legend className="label">{t("Shared")}</legend>
          <div className="pills cost-modes" role="group" aria-label={t("How it's shared")}>
            {MODES.map((x) => (
              <button key={x.m} type="button" className={`pill ${mode === x.m ? "active" : ""}`} aria-pressed={mode === x.m} onClick={() => switchMode(x.m)}>
                {x.label}
              </button>
            ))}
          </div>
          <p className="hint" style={{ margin: "6px 0 0" }}>
            {how[mode]}
          </p>
          <ul className="cost-parts">
            {v.people.map((p) => {
              const share = shares.get(p.id) ?? 0;
              const days = ctx.days.get(p.id) ?? 1;
              const out = p.exempt || (mode === "days" && days === 0);
              const why = p.exempt ? t("pays nothing") : mode === "days" && days === 0 ? t("wasn't there") : "";
              const on = (numeric[p.id] ?? 0) > 0;
              return (
                <li key={p.id} className={out ? "out" : ""}>
                  {mode === "equal" || mode === "days" ? (
                    <label className="cost-part-who">
                      <input
                        type="checkbox"
                        checked={on && !out}
                        disabled={out}
                        onChange={(e) => {
                          setTouched(true);
                          setParts((had) => ({ ...had, [p.id]: e.target.checked ? "1" : "0" }));
                        }}
                      />
                      <PersonMark p={p} size={24} />
                      <span className="ellipsis">{p.name}</span>
                    </label>
                  ) : (
                    <span className="cost-part-who">
                      <PersonMark p={p} size={24} />
                      <span className="ellipsis">{p.name}</span>
                    </span>
                  )}
                  {why ? <span className="tiny muted">{why}</span> : mode === "days" && hasDays ? <span className="tiny muted mono">{t.n(days, "{n} day", "{n} days")}</span> : null}
                  {mode === "shares" && !out ? (
                    <span className="cost-stepper">
                      <button type="button" className="icon-btn sm" aria-label={t("One share less for {name}", { name: p.name })} onClick={() => setParts((had) => ({ ...had, [p.id]: String(Math.max(0, (Math.round(Number(had[p.id])) || 0) - 1)) }))}>
                        −
                      </button>
                      <span className="mono" aria-live="polite">
                        {numeric[p.id] ?? 0}
                      </span>
                      <button type="button" className="icon-btn sm" aria-label={t("One share more for {name}", { name: p.name })} onClick={() => setParts((had) => ({ ...had, [p.id]: String(Math.min(20, (Math.round(Number(had[p.id])) || 0) + 1)) }))}>
                        +
                      </button>
                    </span>
                  ) : null}
                  {mode === "exact" && !out ? (
                    <input className="input sm mono cost-exact" inputMode="decimal" value={parts[p.id] ?? ""} placeholder="0" aria-label={t("Amount for {name}", { name: p.name })} onChange={(e) => {
                        const val = e.target.value;
                        setParts((had) => ({ ...had, [p.id]: val }));
                      }} />
                  ) : (
                    <span className={`cost-part-share mono ${share ? "" : "muted"}`}>{share ? money(share) : "–"}</span>
                  )}
                </li>
              );
            })}
          </ul>
          {mode === "exact" && ore > 0 ? <p className={`small ${left === 0 ? "muted" : "cost-danger"}`}>{left === 0 ? t("It adds up.") : t("{left} kr left to share out.", { left: money(left) })}</p> : null}
        </fieldset>
        <button type="submit" hidden />
      </form>
      {node}
    </Modal>
  );
}
