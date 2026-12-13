"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { Bell, Eye, Mail, Send, TriangleAlert } from "lucide-react";
import { useT, useToast } from "@/components/app/AppProvider";
import { Modal } from "@/components/ui/ui";
import { balances, type SplitPerson, type SplitView } from "@/lib/costMath";
import { publishSplitAction, sendOutAction, setSplitMessageAction } from "@/app/actions/costs";
import type { SendResult } from "@/lib/costs";
import { MessageField } from "./forms";
import { money, PersonMark } from "./parts";

/** what someone's part comes to, in a few words */
export function PartWord({ net, any }: { net: number; any: boolean }) {
  const t = useT();
  if (!any) return <span className="tiny muted">{t("Nothing yet")}</span>;
  if (net < 0) return <span className="tiny mono cost-word owing">{t("pays {amount} kr", { amount: money(-net) })}</span>;
  if (net > 0) return <span className="tiny mono cost-word owed">{t("gets {amount} kr", { amount: money(net) })}</span>;
  return <span className="tiny muted">{t("even")}</span>;
}

/** how the summary reaches someone: their bell, a mail with the PDF; or that it doesn't */
export function ReachMarks({ p, me, mailOn }: { p: SplitPerson; me: number | null; mailOn: boolean }) {
  const t = useT();
  const bell = !!p.reach?.bell && p.id !== me;
  const mail = !!p.reach?.mail;
  if (p.reach?.hidden) return <span className="tiny cost-flag">{t("doesn't see it yet")}</span>;
  if (!bell && !mail)
    return (
      <span className="tiny cost-flag">
        {p.id === me ? t("you, on the page") : p.user ? t("only on the page") : mailOn ? t("no mail address") : t("not reached")}
      </span>
    );
  return (
    <span className="cost-reach">
      {bell ? (
        <span className="tiny muted" title={t("In their bell")}>
          <Bell size={12} aria-hidden /> {t("Bell")}
        </span>
      ) : null}
      {mail ? (
        <span className="tiny muted" title={t("By mail, with the PDF")}>
          <Mail size={12} aria-hidden /> {t("Mail + PDF")}
        </span>
      ) : null}
    </span>
  );
}

/** a toast's words for what went out */
export function sentWords(t: ReturnType<typeof useT>, r: SendResult) {
  const parts = [t.n(r.notified, "{n} in their bell", "{n} in their bells"), ...(r.mailed ? [t.n(r.mailed, "{n} mail with the PDF", "{n} mails with the PDF")] : [])];
  return t("Sent: {what}.", { what: parts.join(t(" and ")) });
}

/** names, the first few of many: "Anna, Lisa, Per and 12 more" */
function someNames(t: ReturnType<typeof useT>, names: string[], most = 6) {
  return names.length > most ? t("{names} and {n} more", { names: names.slice(0, most - 1).join(", "), n: names.length - most + 1 }) : names.join(", ");
}

/** after a send: the words for whom it didn't reach, and whose mail failed (each its own toast) */
export function sentTrouble(t: ReturnType<typeof useT>, r: SendResult): string[] {
  return [
    ...(r.missed.length ? [t("{names} got nothing: neither bell nor mail.", { names: someNames(t, r.missed) })] : []),
    ...(r.failed.length ? [t("No mail could be sent to {names}.", { names: r.failed.join(", ") })] : []),
  ];
}

/** does their part reach them: in their bell (not your own), or by mail */
const reaches = (p: SplitPerson, me: number | null) => (!!p.reach?.bell && p.id !== me) || !!p.reach?.mail;

/**
 * Publishing a draft (and sending everyone their part at once, or not yet), or sending a published one's
 * parts out again: who gets it, how it reaches them (bell, mail with the PDF), and a look at it first.
 */
export function SendDialog({ v, mode, preview, onClose, onEditPerson }: { v: SplitView; mode: "publish" | "send"; preview: string; onClose: () => void; onEditPerson: (p: SplitPerson) => void }) {
  const t = useT();
  const toast = useToast();
  const [pending, start] = useTransition();
  const has = v.expenses.length > 0;
  const [send, setSend] = useState(mode === "send" || has);
  const [picked, setPicked] = useState<Set<number>>(() => new Set(v.people.map((p) => p.id)));
  const bs = useMemo(() => new Map(balances(v).map((b) => [b.person.id, b.net])), [v]);
  const all = picked.size === v.people.length;
  // (those picked besides you, and of them, who it reaches and who it doesn't)
  const others = v.people.filter((p) => picked.has(p.id) && p.id !== v.me);
  const reached = others.filter((p) => reaches(p, v.me)).length;
  const missed = others.filter((p) => !reaches(p, v.me));
  const router = useRouter();
  const [message, setMessage] = useState(v.message);
  /** the message as written here, kept before the mails (and the preview) are made from it */
  const keep = async () => {
    if (message === v.message) return true;
    const r = await setSplitMessageAction(v.id, message);
    if (!r.ok) toast(r.error, { kind: "err" });
    return r.ok;
  };
  const look = () =>
    start(async () => {
      if (await keep()) router.push(preview);
    });

  const go = () =>
    start(async () => {
      if (!(await keep())) return;
      const only = all ? null : [...picked];
      const r = mode === "publish" ? await publishSplitAction(v.id, { send, only }) : await sendOutAction(v.id, only);
      if (!r.ok) return toast(r.error, { kind: "err" });
      toast(r.data ? sentWords(t, r.data) : t("Published: everyone in it can see it now."));
      for (const w of r.data ? sentTrouble(t, r.data) : []) toast(w, { kind: "err" });
      onClose();
    });

  return (
    <Modal
      title={mode === "publish" ? t("Publish {title}", { title: v.title }) : t("Send everyone their part")}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" style={{ marginRight: "auto" }} disabled={pending} onClick={look}>
            <Eye size={15} /> {t("Look it over")}
          </button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t("Cancel")}
          </button>
          <button type="button" className={`btn btn-primary ${pending ? "loading" : ""}`} disabled={pending || (send && (!picked.size || (others.length > 0 && !reached)))} onClick={go}>
            <Send size={15} />{" "}
            {!send
              ? t("Publish")
              : !others.length || !reached
                ? mode === "send"
                  ? t("Send")
                  : t("Publish and send")
                : mode === "send"
                  ? t.n(reached, "Send to {n}", "Send to {n}")
                  : t.n(reached, "Publish and send to {n}", "Publish and send to {n}")}
          </button>
        </>
      }
    >
      <div className="stack">
        {v.trying ? (
          <div className="cost-warn" role="note">
            <TriangleAlert size={18} aria-hidden />
            <div>
              <b>{t("Only admins see {group} yet", { group: v.group?.name ?? "" })}</b>
              <p>{t("Nobody else sees the split or gets anything from it, neither bell nor mail, until the section is opened to the members.")}</p>
              {v.group ? (
                <Link href={`/groups/${v.group.slug}/settings`} className="link small">
                  {t("Open it in the group's settings")}
                </Link>
              ) : null}
            </div>
          </div>
        ) : send && missed.length ? (
          <div className="cost-warn" role="note">
            <TriangleAlert size={18} aria-hidden />
            <div>
              <b>{reached ? t.n(missed.length, "{n} of them gets nothing", "{n} of them get nothing") : t("Nobody else gets anything")}</b>
              <p>
                {t("{names}: neither bell nor mail. Why is beside each name below.", { names: someNames(t, missed.map((p) => p.name)) })}
              </p>
            </div>
          </div>
        ) : null}
        {mode === "publish" ? (
          <div className="cost-choice" role="radiogroup" aria-label={t("Publish")}>
            <label className={`cost-option ${send ? "on" : ""} ${has ? "" : "off"}`}>
              <input type="radio" name="publish" checked={send} disabled={!has} onChange={() => setSend(true)} />
              <span>
                <b>{t("Publish and send everyone their part")}</b>
                <span className="small muted">{has ? t("Everyone sees it, and gets what they pay or get back: in their bell, and by mail with the PDF.") : t("Once there are expenses.")}</span>
              </span>
            </label>
            <label className={`cost-option ${send ? "" : "on"}`}>
              <input type="radio" name="publish" checked={!send} onChange={() => setSend(false)} />
              <span>
                <b>{t("Only publish")}</b>
                <span className="small muted">{t("Everyone in it sees it and can add what they paid. They hear that it's there; send their parts later.")}</span>
              </span>
            </label>
          </div>
        ) : null}

        {send ? (
          <div className="field">
            <span className="label">{t("Who gets their part")}</span>
            <ul className="cost-send-list">
              {v.people.map((p) => {
                const on = picked.has(p.id);
                const reachless = !p.reach?.bell && !p.reach?.mail;
                return (
                  <li key={p.id}>
                    <label className="cost-send-who">
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={(e) => {
                          const c = e.target.checked;
                          setPicked((had) => {
                            const next = new Set(had);
                            if (c) next.add(p.id);
                            else next.delete(p.id);
                            return next;
                          });
                        }}
                      />
                      <PersonMark p={p} size={26} />
                      <span className="cost-send-name">
                        <b className="ellipsis">
                          {p.name}
                          {p.id === v.me ? <span className="muted"> ({t("you")})</span> : null}
                        </b>
                        <PartWord net={bs.get(p.id) ?? 0} any={has} />
                      </span>
                    </label>
                    <span className="cost-send-how">
                      <ReachMarks p={p} me={v.me} mailOn={v.mailOn} />
                      {reachless && !p.user && v.mailOn ? (
                        <button type="button" className="link tiny" onClick={() => onEditPerson(p)}>
                          {t("Add an address")}
                        </button>
                      ) : null}
                    </span>
                  </li>
                );
              })}
            </ul>
            {!v.mailOn ? <span className="hint">{t("The site has no mail server set up, so it goes to their bells only.")}</span> : <span className="hint">{t("Members get the mail unless they've turned off shared costs by mail.")}</span>}
          </div>
        ) : null}
        {send ? <MessageField id="send-message" value={message} onChange={setMessage} /> : null}
      </div>
    </Modal>
  );
}
