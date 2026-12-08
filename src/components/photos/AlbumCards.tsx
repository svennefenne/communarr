"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Camera, ImagePlus } from "lucide-react";
import type { AlbumCard } from "@/lib/photoTypes";
import { useT } from "@/components/app/AppProvider";
import { clientT } from "@/lib/i18n";
import { Avatar } from "@/components/ui/Avatar";

/** "12–19 Jul 2017" (or one day, or across months): once in the browser, in its time zone */
export function DayRange({ from, to, fallback }: { from: number | null; to: number | null; fallback?: string }) {
  const [label, setLabel] = useState<string | null>(null);
  useEffect(() => {
    if (!from || !to) return setLabel(null);
    const loc = clientT().locale;
    const a = new Date(from);
    const b = new Date(to);
    const day = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleDateString(loc, o);
    if (a.toDateString() === b.toDateString()) return setLabel(day(a, { day: "numeric", month: "short", year: "numeric" }));
    const f = new Intl.DateTimeFormat(loc, { day: "numeric", month: "short", year: "numeric" });
    setLabel(f.formatRange(a, b));
  }, [from, to]);
  return <span suppressHydrationWarning>{label ?? fallback ?? ""}</span>;
}

/** An album as a card: its cover and two more beside it, its name, when, how many and who. */
export function AlbumCardView({ a, href }: { a: AlbumCard; href: string }) {
  const t = useT();
  const mosaic = a.cover && a.peek.length >= 2;
  return (
    <Link href={href} className="panel album-card">
      <div className={`album-cover ${mosaic ? "mosaic" : ""} ${a.cover ? "" : "empty"}`}>
        {a.cover ? (
          <>
            <img src={a.cover.thumb} alt="" loading="lazy" />
            {mosaic ? a.peek.slice(0, 2).map((p) => <img key={p} src={p} alt="" loading="lazy" />) : null}
          </>
        ) : (
          <span className="album-empty">
            <Camera size={30} />
            <span className="small">{t("No photos yet")}</span>
          </span>
        )}
        {a.count ? <span className="album-count">{t.n(a.count, "{n} photo", "{n} photos")}</span> : null}
      </div>
      <div className="album-body">
        <span className="eyebrow">
          <DayRange from={a.from} to={a.to} fallback={a.year ? String(a.year) : ""} />
        </span>
        <h3 className="display album-title">{a.title}</h3>
        {a.description ? <p className="small dim album-desc">{a.description}</p> : null}
        {a.people.length ? (
          <span className="row album-people">
            <span className="avatar-stack">
              {a.people.slice(0, 5).map((p) => (
                <Avatar key={p.id} user={p} size={22} />
              ))}
            </span>
            <span className="tiny muted">{t.n(a.people.length, "from {n} person", "from {n} people")}</span>
          </span>
        ) : null}
      </div>
    </Link>
  );
}

export function AlbumGrid({ albums, base }: { albums: AlbumCard[]; base: string }) {
  return (
    <div className="album-grid">
      {albums.map((a) => (
        <AlbumCardView key={a.id} a={a} href={`${base}/${a.id}`} />
      ))}
    </div>
  );
}

/** The newest photos, in a strip of tiles: each opens in its album. */
export function PhotoStrip({ photos, base }: { photos: { id: number; albumId: number; thumb: string; album: string }[]; base: string }) {
  const t = useT();
  if (!photos.length)
    return (
      <div className="panel-body small muted row" style={{ gap: 8 }}>
        <ImagePlus size={16} /> {t("No photos yet: open an album and add the first.")}
      </div>
    );
  return (
    <div className="photo-strip">
      {photos.map((p) => (
        <Link key={p.id} href={`${base}/${p.albumId}?photo=${p.id}`} className="photo-strip-item" title={p.album}>
          <img src={p.thumb} alt="" loading="lazy" />
        </Link>
      ))}
    </div>
  );
}
