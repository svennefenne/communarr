"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { ArrowLeft, ExternalLink, FileText, Mail, PanelTop, Send } from "lucide-react";
import { useLive, useT } from "@/components/app/AppProvider";
import { balances, settle, type SplitPerson, type SplitView } from "@/lib/costMath";
import { PersonMark } from "./parts";
import { PartWord, ReachMarks, SendDialog } from "./SendDialog";
import { PersonForm } from "./forms";
import { MyPart } from "./SplitPage";

type Tab = "mail" | "pdf" | "page";

/**
 * What each one in a split will get, before it goes (whoever runs it): pick someone, and see their mail
 * as it arrives, the PDF that goes with it, and their part as the page shows it to them. Then publish it
 * (a draft), or send it out.
 */
export function PreviewPage({ v, as, mail, base, site, groupName }: { v: SplitView; as: number; mail: { to: string; subject: string; html: string } | null; base: string; site: string; groupName: string }) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState<{ kind: "send" } | { kind: "person"; p: SplitPerson } | null>(null);
  const p = v.people.find((x) => x.id === as) ?? v.people[0];
  const [tab, setTab] = useState<Tab>(mail?.to ? "mail" : "pdf");
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(640);
  useLive("split", (d) => {
    if ((d as { id: number }).id === v.id) router.refresh();
  });
  const bs = useMemo(() => new Map(balances(v).map((b) => [b.person.id, b.net])), [v]);
  const transfers = useMemo(() => settle(v), [v]);
  const page = `${base}/${v.id}`;
  const pdf = p ? `/api/costs/${v.id}/pdf?person=${p.id}&key=${v.pdfKey}` : "";
  // (links in the mail open beside it, not inside the frame)
  const doc = mail ? mail.html.replace("<head>", '<head><base target="_blank">') : "";

  if (!p)
    return (
      <div className="cost-page">
        <p className="muted">{t("There's nobody in it yet.")}</p>
      </div>
    );

  const TABS: { k: Tab; label: string; icon: React.ReactNode }[] = [
    { k: "mail", label: t("The mail"), icon: <Mail size={15} /> },
    { k: "pdf", label: t("The PDF"), icon: <FileText size={15} /> },
    { k: "page", label: t("On the page"), icon: <PanelTop size={15} /> },
  ];

  return (
    <div className="cost-page">
      <div className="cost-top">
        <Link href={page} className="btn btn-ghost btn-sm cost-back">
          <ArrowLeft size={15} /> <span className="ellipsis">{v.title}</span>
        </Link>
        <button type="button" className="btn btn-primary" disabled={!v.draft && !v.expenses.length} onClick={() => setOpen({ kind: "send" })}>
          <Send size={15} /> {v.draft ? t("Publish") : t("Send it out")}
        </button>
      </div>

      <header className="cost-head">
        <span className="eyebrow">{v.draft ? t("Draft · preview") : t("Preview")}</span>
        <h1 className="display cost-title">{t("What each gets")}</h1>
        <p className="small muted" style={{ margin: 0 }}>
          {v.expenses.length ? t("Pick someone to see their mail, their PDF and their part on the page, as they'll get them.") : t("Nothing in it yet: add the expenses, and each one's part shows here.")}
        </p>
      </header>

      <div className="cost-preview">
        <nav className="panel cost-preview-people" aria-label={t("Who's in it")}>
          <ul>
            {v.people.map((x) => (
              <li key={x.id}>
                <Link href={`?as=${x.id}`} replace scroll={false} className={`cost-preview-person ${x.id === p.id ? "on" : ""}`} aria-current={x.id === p.id ? "true" : undefined}>
                  <PersonMark p={x} size={30} />
                  <span className="cost-send-name">
                    <b className="ellipsis">{x.name}</b>
                    <PartWord net={bs.get(x.id) ?? 0} any={v.expenses.length > 0} />
                  </span>
                  <ReachMarks p={x} me={v.me} mailOn={v.mailOn} />
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <section className="cost-preview-main" aria-label={t("What {name} gets", { name: p.name })}>
          <div className="pills cost-preview-tabs" role="tablist" aria-label={t("What {name} gets", { name: p.name })}>
            {TABS.map((x) => (
              <button key={x.k} type="button" role="tab" aria-selected={tab === x.k} className={`pill ${tab === x.k ? "active" : ""}`} onClick={() => setTab(x.k)}>
                {x.icon} {x.label}
              </button>
            ))}
          </div>

          {tab === "mail" ? (
            <div className="cost-letter">
              <dl className="cost-letter-head">
                <div>
                  <dt>{t("From")}</dt>
                  <dd>{site}</dd>
                </div>
                <div>
                  <dt>{t("To")}</dt>
                  <dd>
                    {mail?.to ? (
                      <span className="mono">{mail.to}</span>
                    ) : (
                      <span className="cost-flag">
                        {!v.mailOn
                          ? t("No mail: the site has no mail server set up.")
                          : p.user
                            ? t("No mail: {name} has no confirmed address, or has turned off shared costs by mail.", { name: p.name })
                            : t("No mail: {name} has no address.", { name: p.name })}
                      </span>
                    )}
                    {!mail?.to && !p.user && v.mailOn ? (
                      <>
                        {" "}
                        <button type="button" className="link" onClick={() => setOpen({ kind: "person", p })}>
                          {t("Add an address")}
                        </button>
                      </>
                    ) : null}
                    {p.reach?.hidden ? (
                      <span className="cost-flag cost-not-yet">{t("Not yet: {name} doesn't see the section while only admins do.", { name: p.name.split(" ")[0] })}</span>
                    ) : null}
                  </dd>
                </div>
                <div>
                  <dt>{t("Subject")}</dt>
                  <dd>{mail?.subject ?? "–"}</dd>
                </div>
                <div>
                  <dt>{t("With it")}</dt>
                  <dd>
                    <a href={pdf} target="_blank" rel="noopener" className="link">
                      <FileText size={13} aria-hidden /> PDF
                    </a>
                  </dd>
                </div>
              </dl>
              {mail?.to ? (
                <iframe
                  ref={frame}
                  className="cost-letter-frame"
                  title={t("The mail to {name}", { name: p.name })}
                  srcDoc={doc}
                  sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
                  style={{ height }}
                  onLoad={() => {
                    const h = frame.current?.contentDocument?.documentElement.scrollHeight;
                    if (h) setHeight(h + 4);
                  }}
                />
              ) : (
                <p className="small muted cost-nomail">
                  {p.reach?.hidden
                    ? t("{name} gets nothing while only admins see the section.", { name: p.name.split(" ")[0] })
                    : p.user
                    ? t("{name} gets their part in their bell and on the split's page, where the PDF is too.", { name: p.name.split(" ")[0] })
                    : t("{name} has no account here: without an address, tell them their part yourself, or give them the PDF.", { name: p.name.split(" ")[0] })}
                </p>
              )}
            </div>
          ) : tab === "pdf" ? (
            <div className="cost-letter">
              <div className="row between wrap" style={{ gap: 8 }}>
                <span className="small muted">{t("The PDF that goes with the mail. {name} can also get it from their part on the page.", { name: p.name.split(" ")[0] })}</span>
                <a href={pdf} target="_blank" rel="noopener" className="btn btn-ghost btn-sm">
                  <ExternalLink size={14} /> {t("Open the PDF")}
                </a>
              </div>
              <iframe key={`${p.id}-${v.expenses.length}-${v.payments.length}`} className="cost-pdf-frame" title={t("The PDF for {name}", { name: p.name })} src={pdf} />
            </div>
          ) : (
            <div className="cost-letter">
              <span className="small muted">{t("What {name} sees first on the split's page.", { name: p.name.split(" ")[0] })}</span>
              <div inert className="cost-as">
                <MyPart v={{ ...v, me: p.id }} me={p} net={bs.get(p.id) ?? 0} transfers={transfers} message={v.title || groupName} onPaid={() => {}} onEditMe={() => {}} />
              </div>
            </div>
          )}
        </section>
      </div>

      {open?.kind === "send" ? <SendDialog v={v} mode={v.draft ? "publish" : "send"} preview={`${page}/preview?as=${p.id}`} onClose={() => setOpen(null)} onEditPerson={(x) => setOpen({ kind: "person", p: x })} /> : null}
      {open?.kind === "person" ? <PersonForm v={v} p={open.p} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}
