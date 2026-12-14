"use client";

import { useState, useTransition } from "react";
import { useT, useToast } from "@/components/app/AppProvider";
import { Modal } from "@/components/ui/ui";
import { readAmount, type SplitView, type Transfer } from "@/lib/costMath";
import { markPaidAction } from "@/app/actions/costs";
import { money } from "./parts";

/**
 * Marking a payment: the amount the page asks for, or another one (part of it, what an earlier mail
 * asked for, or to someone else).
 */
export function PaidDialog({ v, tr, onClose }: { v: SplitView; tr: Transfer; onClose: () => void }) {
  const t = useT();
  const toast = useToast();
  const [pending, start] = useTransition();
  const name = (id: number) => v.people.find((p) => p.id === id)?.name ?? "?";
  // (the one who paid may say to whom; the one paid only what they had)
  const anyTo = v.manage || tr.from === v.me;
  const [other, setOther] = useState(false);
  const [to, setTo] = useState(tr.to);
  const [amount, setAmount] = useState(money(tr.amount));

  const go = () => {
    const pick = other ? { to, amount: readAmount(amount) ?? 0 } : { to: tr.to, amount: tr.amount };
    if (!pick.amount) return toast(t("Write an amount."), { kind: "err" });
    start(async () => {
      const r = await markPaidAction(v.id, { from: tr.from, to: pick.to, amount: pick.amount });
      if (!r.ok) return toast(r.error, { kind: "err" });
      toast(t("Marked as paid."));
      onClose();
    });
  };

  const title = tr.from === v.me ? t("What did you pay?") : tr.to === v.me ? t("What did {name} pay you?", { name: name(tr.from) }) : t("What did {name} pay?", { name: name(tr.from) });

  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t("Cancel")}
          </button>
          <button type="button" className={`btn btn-primary ${pending ? "loading" : ""}`} disabled={pending} onClick={go}>
            {t("Mark as paid")}
          </button>
        </>
      }
    >
      <div className="stack" style={{ gap: 14 }}>
        <div className="cost-choice" role="radiogroup" aria-label={title}>
          <label className={`cost-option ${other ? "" : "on"}`}>
            <input type="radio" name="paid" checked={!other} onChange={() => setOther(false)} />
            <span>
              <b className="mono">{money(tr.amount)} kr</b>
              <span className="small muted">{t("to {name}", { name: name(tr.to) })}</span>
            </span>
          </label>
          <label className={`cost-option ${other ? "on" : ""}`}>
            <input type="radio" name="paid" checked={other} onChange={() => setOther(true)} />
            <span>
              <b>{t("Another amount")}</b>
            </span>
          </label>
        </div>
        {other ? (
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
              <input id="paid-amount" className="input mono" inputMode="decimal" value={amount} autoFocus onChange={(e) => setAmount(e.target.value)} />
            </div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
