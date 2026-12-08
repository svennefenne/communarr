"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { CalendarDays, FlaskConical, HandCoins, Images, LayoutGrid, MessageCircle, MessagesSquare, Settings, UsersRound } from "lucide-react";
import type { SectionHeadData } from "@/lib/sectionTypes";
import { useT } from "@/components/app/AppProvider";
import { Avatar } from "@/components/ui/Avatar";

/** Days until something starts, in words ("in 23 days", "tomorrow", "now"): in the browser, by its clock. */
export function useUntil(startAt: number, endAt: number) {
  const t = useT();
  const [label, setLabel] = useState<string | null>(null);
  useEffect(() => {
    const f = () => {
      const now = Date.now();
      if (now >= startAt && now < endAt) return setLabel(t("Happening now"));
      const a = new Date(now);
      const b = new Date(startAt);
      const days = Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86_400_000);
      setLabel(days <= 0 ? t("Today") : days === 1 ? t("Tomorrow") : t("In {n} days", { n: days }));
    };
    f();
    const id = setInterval(f, 60_000);
    return () => clearInterval(id);
  }, [startAt, endAt, t]);
  return label;
}

/**
 * A section's head: its picture across the top, its name over it as on a poster, who's in it, what's
 * next, and its tabs (the front, photos, forum, chat, shared costs).
 */
export function SectionHead({ s }: { s: SectionHeadData }) {
  const t = useT();
  const pathname = usePathname();
  const base = `/${s.address}`;
  const until = useUntil(s.next?.startAt ?? 0, s.next?.endAt ?? 0);
  const tabs: { href: string; label: string; icon: React.ReactNode; n?: number }[] = [
    { href: base, label: t("Overview"), icon: <LayoutGrid size={15} /> },
    { href: `${base}/photos`, label: t("Photos"), icon: <Images size={15} />, n: s.photos || undefined },
    ...(s.forum ? [{ href: `${base}/forum`, label: t("Forum"), icon: <MessagesSquare size={15} /> }] : []),
    ...(s.chat ? [{ href: `${base}/chat`, label: t("Chat"), icon: <MessageCircle size={15} /> }] : []),
    { href: `${base}/costs`, label: t("Shared costs"), icon: <HandCoins size={15} /> },
  ];
  const active = (href: string) => (href === base ? pathname === base : pathname === href || pathname.startsWith(href + "/"));
  return (
    <>
      {/* (not open to its members yet: the admins are trying it out) */}
      {s.trying ? (
        <section className="panel sec-trying" aria-label={t("Only admins")}>
          <FlaskConical size={18} aria-hidden />
          <span className="grow small">
            <b>{t("Only admins see {name}.", { name: s.name })}</b> {t("Try it all out: the members don't see it, and don't hear of what's in it, until you open it to them.")}
          </span>
          <Link href={`/groups/${s.groupSlug}/settings`} className="btn btn-ghost btn-sm">
            <Settings size={15} /> {t("Open it to the members")}
          </Link>
        </section>
      ) : null}
      {/* (the poster on its front; a band over the other tabs, so the photos and threads come first) */}
      <header className={`panel sec-head ${pathname === base ? "" : "compact"}`} style={{ ["--gc" as string]: s.color }}>
        <div className="sec-banner" style={s.banner ? { backgroundImage: `url("${s.banner}")` } : undefined} aria-hidden />
        <div className="sec-head-body">
          <span className="group-avatar sec-avatar" style={{ backgroundImage: s.avatar ? `url("${s.avatar}")` : undefined }} aria-hidden>
            {s.avatar ? "" : s.name.slice(0, 1)}
          </span>
          <div className="grow" style={{ minWidth: 0 }}>
            <h1 className="display sec-title">{s.name}</h1>
            {s.tagline ? <p className="sec-tagline">{s.tagline}</p> : null}
            <div className="sec-meta">
              <Link href={`/groups/${s.groupSlug}/members`} className="sec-people" title={t("Members")}>
                <span className="avatar-stack">
                  {s.members.slice(0, 7).map((m) => (
                    <Avatar key={m.id} user={m} size={28} />
                  ))}
                </span>
                <span>{t.n(s.memberCount, "{n} member", "{n} members")}</span>
              </Link>
              {s.next ? (
                <Link href={`/events/${s.next.id}`} className="sec-next">
                  <CalendarDays size={15} />
                  <span className="ellipsis">{s.next.title}</span>
                  {until ? <b>{until}</b> : null}
                </Link>
              ) : null}
              <Link href={`/groups/${s.groupSlug}`} className="sec-group">
                <UsersRound size={15} /> {t("The group")}
              </Link>
            </div>
          </div>
        </div>
      </header>
      <nav className="tabs sec-tabs" aria-label={s.name}>
        {tabs.map((x) => (
          <Link key={x.href} href={x.href} className={active(x.href) ? "active" : ""} aria-current={active(x.href) ? "page" : undefined}>
            {x.icon} {x.label}
            {x.n ? <span className="n">{x.n}</span> : null}
          </Link>
        ))}
      </nav>
    </>
  );
}
