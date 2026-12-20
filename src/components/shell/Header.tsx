"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { useApp, useT } from "@/components/app/AppProvider";
import type { SectionLink } from "@/lib/bootTypes";
import { isActive, isBare, visibleSections } from "./nav";
import { Drawer } from "./Drawer";
import { UserMenu } from "./UserMenu";
import { NotificationBell } from "./NotificationBell";
import { OnlineButton } from "./OnlineButton";

/** The site's mark: the admin's own logo, or the six stripes. */
export function BrandMark({ logo, className = "" }: { logo: string | null; className?: string }) {
  if (logo) return <img className={`brand-logo ${className}`} src={logo} alt="" aria-hidden />;
  return (
    <span className={`brand-mark ${className}`} aria-hidden>
      <i />
      <i />
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}

export function Brand({ name, logo }: { name: string; logo: string | null }) {
  const t = useT();
  return (
    <Link href="/" className="brand" aria-label={t("{name} home", { name })}>
      <BrandMark logo={logo} />
      <span className="brand-text">
        <span className="brand-name">{name}</span>
      </span>
    </Link>
  );
}

/** A group's own section, as its mark in the menus: the group's picture, or its first letter on its colour. */
export function SectionMark({ s, size }: { s: SectionLink; size: number }) {
  return (
    <span className="group-avatar section-mark" style={{ ["--gc" as string]: s.color, width: size, height: size, fontSize: size * 0.55, borderRadius: Math.round(size * 0.3), backgroundImage: s.avatar ? `url("${s.avatar}")` : undefined }} aria-hidden>
      {s.avatar ? "" : s.name.slice(0, 1)}
    </span>
  );
}

export function Header() {
  const pathname = usePathname();
  if (isBare(pathname)) return null;
  return <SiteHeader pathname={pathname} />;
}

function SiteHeader({ pathname }: { pathname: string }) {
  const { me, site, counts, openSearch } = useApp();
  const t = useT();
  const ref = useRef<HTMLElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const [drawer, setDrawer] = useState(false);
  const sections = visibleSections(site.features);
  // (their groups that are sections of their own, after the site's)
  const own = me?.sections ?? [];
  const ownIdx = own.findIndex((s) => pathname === s.href || pathname.startsWith(s.href + "/"));
  const activeIdx = ownIdx >= 0 ? sections.length + ownIdx : sections.findIndex((s) => isActive(s, pathname));
  useEffect(() => {
    setDrawer(false);
  }, [pathname]);

  // the header's height, for things that stick under it
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const set = () => document.documentElement.style.setProperty("--header-h", `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Q and E on the keyboard: the section before and after this one (through the links, so the wipe plays)
  const step = (dir: -1 | 1) => {
    const links = navRef.current?.querySelectorAll<HTMLAnchorElement>("a[data-section]");
    if (!links?.length) return;
    const n = links.length;
    const to = activeIdx < 0 ? (dir > 0 ? 0 : n - 1) : (activeIdx + dir + n) % n;
    links[to].click();
  };
  const stepRef = useRef(step);
  stepRef.current = step;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.defaultPrevented) return;
      const key = e.key.toLowerCase();
      if (key !== "q" && key !== "e") return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (document.querySelector("[aria-modal]")) return;
      if (!navRef.current || getComputedStyle(navRef.current).display === "none") return;
      e.preventDefault();
      stepRef.current(key === "q" ? -1 : 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <header className="site-header" ref={ref}>
      <div className="hd-left">
        {me ? (
          <button type="button" className="icon-btn burger" aria-label={t("Menu")} aria-expanded={drawer} onClick={() => setDrawer(true)}>
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden>
              <path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            {counts.chat ? <span className="count-badge" style={{ minWidth: 10, height: 10, padding: 0, top: 4, right: 4 }} /> : null}
          </button>
        ) : null}
        <Brand name={site.name} logo={site.logo} />
      </div>

      {me ? (
        <nav className="hd-nav" aria-label={t("Sections")} aria-keyshortcuts="Q E" ref={navRef}>
          {sections.map((s, i) => {
            const Icon = s.icon;
            const chat = s.href === "/chat";
            const dms = chat ? counts.dms.length : 0;
            const dot = chat && counts.chat > 0 && !dms;
            return (
              <Link key={s.href} href={s.href} data-section className={`tab ${i === activeIdx ? "active" : ""} ${s.iconOnly ? "icon-only" : ""}`} aria-current={i === activeIdx ? "page" : undefined} title={t(s.label)}>
                <Icon size={18} aria-hidden />
                <span className={s.iconOnly ? "sr-only" : "tab-label"}>{t(s.label)}</span>
                {dot ? <span className="tab-dot" title={t("New messages")} /> : null}
                {dms ? (
                  <span className="count-badge tab-count" title={t.n(dms, "{n} new direct message", "{n} new direct messages")}>
                    {dms > 9 ? "9+" : dms}
                  </span>
                ) : null}
              </Link>
            );
          })}
          {own.map((s, i) => (
            <Link key={s.href} href={s.href} data-section className={`tab own-section ${ownIdx === i ? "active" : ""}`} aria-current={ownIdx === i ? "page" : undefined} title={s.name}>
              <SectionMark s={s} size={20} />
              <span className="tab-label">{s.name}</span>
            </Link>
          ))}
        </nav>
      ) : (
        <span />
      )}

      <div className="hd-right">
        {me ? (
          <>
            <button type="button" className="search-btn" onClick={() => openSearch()} aria-label={t("Search")}>
              <Search size={17} />
              <span className="search-label">{t("Search everything")}</span>
              <span className="kbd hint-only">/</span>
            </button>
            <OnlineButton />
            <NotificationBell />
            <UserMenu />
          </>
        ) : pathname !== "/login" ? (
          <Link href="/login" className="btn btn-primary btn-sm">
            {t("Log in")}
          </Link>
        ) : null}
      </div>
      {drawer ? <Drawer onClose={() => setDrawer(false)} /> : null}
    </header>
  );
}
