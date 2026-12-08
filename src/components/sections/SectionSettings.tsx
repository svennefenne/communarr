"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ExternalLink, PanelsTopLeft } from "lucide-react";
import { useT, useToast } from "@/components/app/AppProvider";
import { Switch } from "@/components/ui/ui";
import { setSectionAction } from "@/app/actions/sections";

interface Choice {
  id: number;
  name: string;
}

/**
 * Group settings → Section (site admins): the group as a section of its own in the menu, for its
 * members, gathering what's the group's (its chat, its forum categories, its events, photo albums)
 * and whatever else is picked here: those stay where they are and are shown there too. At first only
 * the site's admins see it, to try it out; then it's opened to the members.
 */
export function SectionSettings({
  groupId,
  name,
  address,
  open: wasOpen,
  links,
  choices,
}: {
  groupId: number;
  name: string;
  address: string | null;
  /** its members see it (not only the admins) */
  open: boolean;
  links: { categories: number[]; rooms: number[]; groups: number[] };
  choices: { categories: Choice[]; rooms: (Choice & { emoji: string })[]; groups: Choice[] };
}) {
  const t = useT();
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [on, setOn] = useState(!!address);
  const [open, setOpen] = useState(wasOpen);
  const [picked, setPicked] = useState(links);
  const save = (next: { on: boolean; open?: boolean; links: typeof links }, said?: string) =>
    start(async () => {
      const r = await setSectionAction(groupId, next.on, next.links, next.open);
      if (!r.ok) return toast(r.error, { kind: "err" });
      toast(said ?? t("Saved."));
      router.refresh();
    });
  const choose = (v: boolean) => {
    if (v === open) return;
    setOpen(v);
    save({ on, open: v, links: picked }, v ? t("{name} is open to its members now.", { name }) : t("Only admins see {name} now.", { name }));
  };
  const toggle = (kind: keyof typeof links, id: number) =>
    setPicked((p) => ({ ...p, [kind]: p[kind].includes(id) ? p[kind].filter((x) => x !== id) : [...p[kind], id] }));
  const dirty = JSON.stringify(picked) !== JSON.stringify(links);
  const list = (kind: keyof typeof links, title: string, items: (Choice & { emoji?: string })[]) =>
    items.length ? (
      <div className="field">
        <span className="label">{title}</span>
        <div className="sec-picks">
          {items.map((c) => (
            <label key={c.id} className={`pill sec-pick ${picked[kind].includes(c.id) ? "active" : ""}`}>
              <input type="checkbox" checked={picked[kind].includes(c.id)} onChange={() => toggle(kind, c.id)} />
              {c.emoji ? `${c.emoji} ` : ""}
              {c.name}
            </label>
          ))}
        </div>
      </div>
    ) : null;
  return (
    <section className="panel panel-pad stack">
      <div className="row" style={{ gap: 10 }}>
        <PanelsTopLeft size={18} className="muted" />
        <b className="grow">{t("A section of its own")}</b>
        <span className="badge">{t("Admins")}</span>
      </div>
      <div className="row" style={{ gap: 10 }}>
        <Switch
          on={on}
          disabled={pending}
          label={t("Show {name} in the menu, for its members", { name })}
          onChange={(v) => {
            setOn(v);
            save({ on: v, links: picked }, v ? (open ? t("{name} is a section of its own now.", { name }) : t("{name} is a section of its own now. Only admins see it until you open it to its members.", { name })) : undefined);
          }}
        />
        <span>{t("Show {name} in the menu, for its members", { name })}</span>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        {t("Its members get {name} beside Groups, Forum and Chat: its chat, forum, events and photo albums in one place. Nothing moves: the same chat is in Chat, the same threads in Forum.", { name })}
      </p>
      {on && address ? (
        <>
          <Link href={`/${address}`} className="link small row" style={{ gap: 6 }}>
            <ExternalLink size={14} /> /{address}
          </Link>
          <div className="field">
            <span className="label">{t("Who sees it")}</span>
            <div className="pills" role="group" aria-label={t("Who sees it")}>
              <button type="button" className={`pill ${open ? "" : "active"}`} aria-pressed={!open} disabled={pending} onClick={() => choose(false)}>
                {t("Only admins, to try it out")}
              </button>
              <button type="button" className={`pill ${open ? "active" : ""}`} aria-pressed={open} disabled={pending} onClick={() => choose(true)}>
                {t("Everyone in {name}", { name })}
              </button>
            </div>
            <span className="hint">
              {open
                ? t("Its members have it in their menu.")
                : t("Only the site's admins see it, its photos and its shared costs: nobody else hears of what's in it. Open it to the members when it all works.")}
            </span>
          </div>
          <p className="small" style={{ margin: "6px 0 0" }}>
            {t("Also show here (they stay where they are):")}
          </p>
          {list("categories", t("Forum categories"), choices.categories)}
          {list("rooms", t("Chat rooms"), choices.rooms)}
          {list("groups", t("Groups"), choices.groups)}
          {dirty ? (
            <div>
              <button type="button" className={`btn btn-primary ${pending ? "loading" : ""}`} onClick={() => save({ on, links: picked })}>
                {t("Save")}
              </button>
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
