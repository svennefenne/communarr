"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Send } from "lucide-react";
import { useT, useToast } from "@/components/app/AppProvider";
import { Modal } from "@/components/ui/ui";
import type { LetterReach, LetterResult } from "@/lib/groupMail";
import { letterReachAction, sendLetterAction } from "@/app/actions/groups";

const LETTER_MAX = 5000;

/**
 * A mailing to everyone in a group (the site's admins and moderators send it): a subject and the text. It goes out by mail
 * to everyone who can get it, and is a post in the group with an entry in their bells. Under the text,
 * who won't get the mail and why.
 */
export function GroupLetter({ groupId, groupName, onClose }: { groupId: number; groupName: string; onClose: () => void }) {
  const t = useT();
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [reach, setReach] = useState<{ mailOn: boolean; people: LetterReach[] } | null>(null);

  useEffect(() => {
    let on = true;
    void letterReachAction(groupId).then((r) => {
      if (!on) return;
      if (r.ok) setReach(r.data as { mailOn: boolean; people: LetterReach[] });
      else toast(r.error, { kind: "err" });
    });
    return () => {
      on = false;
    };
  }, [groupId, toast]);

  const mailed = reach?.people.filter((p) => p.mail) ?? [];
  const noAddress = reach?.people.filter((p) => p.why === "address").map((p) => p.user.name) ?? [];
  const off = reach?.people.filter((p) => p.why === "off").map((p) => p.user.name) ?? [];
  const list = (names: string[]) => names.join(", ");

  const send = () =>
    start(async () => {
      const r = await sendLetterAction(groupId, { title, text });
      if (!r.ok) return toast(r.error, { kind: "err" });
      const res = r.data as LetterResult;
      toast(res.mailed ? t.n(res.mailed, "Sent: {n} mail, and it's in the group.", "Sent: {n} mails, and it's in the group.") : t("It's in the group, and in everyone's bell."));
      if (res.failed.length) toast(t("The mail to {names} didn't go through.", { names: list(res.failed) }), { kind: "err" });
      onClose();
      router.push(`/posts/${res.postId}`);
    });

  return (
    <Modal
      title={t("A mailing to {group}", { group: groupName })}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t("Cancel")}
          </button>
          <button type="button" className={`btn btn-primary ${pending ? "loading" : ""}`} disabled={pending || !reach || !title.trim() || !text.trim()} onClick={send}>
            <Send size={16} /> {mailed.length ? t("Send to {n}", { n: mailed.length }) : t("Send")}
          </button>
        </>
      }
    >
      <div className="stack" style={{ gap: 14 }}>
        <div className="field">
          <label htmlFor="letter-title">{t("Subject")}</label>
          <input id="letter-title" className="input" value={title} maxLength={140} autoFocus onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="letter-text">{t("Message")}</label>
          <textarea id="letter-text" className="textarea" rows={9} maxLength={LETTER_MAX} value={text} onChange={(e) => setText(e.target.value)} />
          <span className="hint">{t("It goes to everyone in the group by mail, and is a post in the group too.")}</span>
        </div>
        {reach ? (
          <div className="small">
            {!reach.mailOn ? (
              <p className="muted">{t("The site can't send mail right now: it's only a post in the group, and in everyone's bell.")}</p>
            ) : (
              <p>
                <b>{t("By mail to {n} of {all}.", { n: mailed.length, all: reach.people.length })}</b>
                {noAddress.length ? <span className="muted"> {t("No mail address: {names}.", { names: list(noAddress) })}</span> : null}
                {off.length ? <span className="muted"> {t("Turned these mails off: {names}.", { names: list(off) })}</span> : null}
                {noAddress.length || off.length ? <span className="muted"> {t("They see it in the group and in their bell.")}</span> : null}
              </p>
            )}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
