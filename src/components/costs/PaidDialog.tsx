"use client";

import { useState, useTransition } from "react";
import { TriangleAlert } from "lucide-react";
import { useT, useToast } from "@/components/app/AppProvider";
import { Modal } from "@/components/ui/ui";
import { readAmount, type SplitView, type Transfer } from "@/lib/costMath";
import { markPaidAction } from "@/app/actions/costs";
import { dayLabel, money } from "./parts";

const pad = (n: number) => String(n).padStart(2, "0");
/** the day (YYYY-MM-DD, here) something was sent */
const dayOf = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/**
 * Marking a payment: what the page asks for now, what a mail asked for before the split changed (someone
 * who paid by the mail paid that), or another amount (part of it, or to someone else). When a mail asked
 * for something else, nothing is picked to begin with: a tap on what's first isn't what was paid.
 */
export function PaidDialog({ v, tr, onClose }: { v: SplitView; tr: Transfer; onClose: () => void }) {
  const t = useT();
  const toast = useToast();
  const [pending, start] = useTransition();
  const name = (id: number) => v.people.find((p) => p.id === id)?.name ?? "?";
  // (the one who paid may say to whom; the one paid only what they had)
  const anyTo = v.manage || tr.from === v.me;
  const asked = v.sent.filter((s) => s.from === tr.from && (anyTo || s.to === tr.to) && !(s.to === tr.to && s.amount === tr.amount)).sort((a, b) => b.at - a.at);
  const [choice, setChoice] = useState<string | null>(asked.length ? null : "now");
  const [to, setTo] = useState(tr.to);
  const [amount, setAmount] = useState(money(tr.amount));

  const pick = choice === "now" ? { to: tr.to, amount: tr.amount } : choice?.startsWith("sent:") ? asked[Number(choice.slice(5))]! : choice === "other" ? { to, amount: readAmount(amount) ?? 0 } : null;
  const go = () => {
    if (!pick) return;
    if (!pick.amount) return toast(t("Write an amount."), { kind: "err" });
    start(async () => {
      const r = await markPaidAction(v.id, { from: tr.from, to: pick.to, amount: pick.amount });
      if (!r.ok) return toast(r.error, { kind: "err" });
      toast(t("Marked as paid."));
      onClose();
    });
  };

  const title = tr.from === v.me ? t("What did you pay?") : tr.to === v.me ? t("What did {name} pay you?", { name: name(tr.from) }) : t("What did {name} pay?", { name: name(tr.from) });
  const what = (s: { to: number; amount: number }) => t("{amount} kr to {name}", { amount: money(s.amount), name: name(s.to) });
  const option = (key: string, head: string, detail: React.ReactNode) => (
    <label key={key} className={`cost-option ${choice === key ? "on" : ""}`}>
      <input type="radio" name="paid" checked={choice === key} onChange={() => setChoice(key)} />
      <span>
        <b>{head}</b>
        <span className="small muted">{detail}</span>
      </span>
    </label>
  );

  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t("Cancel")}
          </button>
          <button type="button" className={`btn btn-primary ${pending ? "loading" : ""}`} disabled={pending || !pick} onClick={go}>
            {t("Mark as paid")}
          </button>
        </>
      }
    >
      <div className="stack" style={{ gap: 14 }}>
        {asked.length ? (
          <div className="cost-warn" role="note">
            <TriangleAlert size={18} aria-hidden />
            <div>
              <b>{t("It has changed since it was mailed out")}</b>
              <p>{tr.from === v.me ? t("Pick what you actually paid: what the mail said, or what it says now.") : t("Pick what was actually paid: what the mail said, or what it says now.")}</p>
            </div>
          </div>
        ) : null}
        <div className="cost-choice" role="radiogroup" aria-label={title}>
          {asked.map((s, i) => option(`sent:${i}`, t("As in the mail of {day}", { day: dayLabel(dayOf(s.at), { weekday: false }) }), what(s)))}
          {option("now", asked.length ? t("As it says now") : t("As it says"), what(tr))}
          {option("other", t("Another amount"), t("Part of it, or to someone else."))}
        </div>
        {choice === "other" ? (
          <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>
            <div className="field" style={{ flex: "1 1 180px" }}>
              <label htmlFor="paid-to">{t("To")}</label>
              {anyTo ? (
                <select id="paid-to" className="input" value={to} onChange={(e) => setTo(Number(e.target.value))}>
                  {v.people
                    .filter((p) => p.id !== tr.from)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
              ) : (
                <input id="paid-to" className="input" value={name(tr.to)} readOnly />
              )}
            </div>
            <div className="field" style={{ flex: "0 1 150px" }}>
              <label htmlFor="paid-amount">{t("Amount (kr)")}</label>
              <input id="paid-amount" className="input mono" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
