"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, ImageUp, Pencil, Trash2, X } from "lucide-react";
import type { PhotoView } from "@/lib/photoTypes";
import { useT, useToast } from "@/components/app/AppProvider";
import { Avatar } from "@/components/ui/Avatar";
import { fullLabel, relative } from "@/components/ui/Time";
import { useConfirm } from "@/components/ui/ui";
import { deletePhotoAction, setCaptionAction, setCoverAction } from "@/app/actions/photos";

/** the most it zooms in, and how far a double tap does */
const MAX = 5;
const TAP_ZOOM = 2.5;
/** from here the whole photo (up to 4096 px) replaces the viewer's (2048 px) */
const SHARP_AT = 1.8;
const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";

type Zoom = { s: number; x: number; y: number };
const ONE: Zoom = { s: 1, x: 0, y: 0 };
type Pt = { x: number; y: number };
type Sample = { x: number; y: number; t: number };

/** what the fingers are doing: not decided yet, sliding to the next, pulling it down to close, moving a zoomed photo, pinching */
type Gesture =
  | { kind: "wait"; x0: number; y0: number; t0: number }
  | { kind: "swipe"; x0: number; samples: Sample[]; dx: number }
  | { kind: "close"; y0: number; samples: Sample[]; dy: number }
  | { kind: "pan"; x0: number; y0: number; z0: Zoom; live: Zoom }
  | { kind: "pinch"; d0: number; z0: Zoom; qx: number; qy: number; mx: number; my: number; live: Zoom };

const still = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** px per ms over the last tenth of a second (none, if it was held still before letting go) */
const speed = (s: Sample[], k: "x" | "y") => {
  const last = s[s.length - 1];
  if (!last || performance.now() - last.t > 80) return 0;
  const first = s.find((p) => last.t - p.t <= 100) ?? s[0];
  return last.t > first.t ? (last[k] - first[k]) / (last.t - first.t) : 0;
};
const css = (z: Zoom) => (z.s === 1 && !z.x && !z.y ? "" : `translate3d(${z.x}px, ${z.y}px, 0) scale(${z.s})`);
/** the row of photos, moved by hand (every frame of a gesture, not through React) */
const moveTrack = (el: HTMLElement | null, x: number, y: number, ms = 0) => {
  if (!el) return;
  el.style.transition = ms ? `transform ${ms}ms ${EASE}` : "none";
  el.style.transform = x || y ? `translate3d(${x}px, ${y}px, 0)` : "";
};
/** the backdrop: lighter while it's pulled down to close (1: as it is) */
const shade = (el: HTMLElement | null, k: number, ms = 0) => {
  if (!el) return;
  el.style.transition = ms ? `background-color ${ms}ms` : "none";
  el.style.backgroundColor = k < 1 ? `rgb(3 5 8 / ${(0.97 * k).toFixed(3)})` : "";
};
/** one photo to the next: its width and the space between them (wider beside the arrows) */
const step = (el: HTMLElement | null) => (el ? el.clientWidth + (parseFloat(getComputedStyle(el).getPropertyValue("--lb-gap")) || 0) : 0);

/**
 * One photo at a time, over everything. The ones either side wait beside it: a swipe slides them in
 * (a quick flick is enough), the arrows and the keys too. Two fingers pinch it bigger or smaller, a
 * double tap (or double click) zooms in where you tapped and out again, and a zoomed photo moves
 * under one finger; zoomed far in, its whole size (up to 4096 px) takes over, sharper. A swipe down (or Esc) closes.
 * Below it, its caption, who added it and when it was taken; above it, Download, and for whoever
 * added it (or the group's admins) Delete, and for the admins "Album cover".
 */
export function Lightbox({
  photos,
  index,
  onIndex,
  onClose,
  albumId,
  manage,
  coverId,
  onChanged,
}: {
  photos: PhotoView[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  albumId: number;
  manage: boolean;
  coverId: number | null;
  onChanged: (p: PhotoView | null, id: number) => void;
}) {
  const t = useT();
  const toast = useToast();
  const { confirm, node } = useConfirm();
  const p = photos[index];
  const [loaded, setLoaded] = useState<Set<string>>(() => new Set());
  const [sharp, setSharp] = useState<Set<number>>(() => new Set());
  const asked = useRef(new Set<number>());
  const [editing, setEditing] = useState(false);
  const [caption, setCaption] = useState(p?.caption ?? "");
  const [cover, setCover] = useState(coverId);
  // 0 as it is, 1 zoomed in, 2 so far that the whole photo is wanted
  const [zoomed, setZoomed] = useState<0 | 1 | 2>(0);
  const box = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const photo = useRef<HTMLDivElement>(null);
  const zoom = useRef<Zoom>(ONE);
  const sliding = useRef(false);
  const gesture = useRef<Gesture | null>(null);
  const fingers = useRef(new Map<number, Pt>());
  const lastTap = useRef<{ x: number; y: number; t: number } | null>(null);
  // (a gesture just ended: the click that follows it isn't a tap on the background)
  const moved = useRef(false);
  // (a finger's double tap is counted here; the browser's own dblclick is for the mouse)
  const lastKind = useRef("mouse");

  useEffect(() => {
    setEditing(false);
    setCaption(p?.caption ?? "");
  }, [p?.id, p?.caption]);

  const setTrack = (x: number, y: number, ms = 0) => moveTrack(track.current, x, y, ms);
  const setShade = (k: number, ms = 0) => shade(box.current, k, ms);
  // ── the photo itself, zoomed and moved ──
  const paint = (z: Zoom) => {
    const el = photo.current;
    if (!el) return;
    el.style.transition = "none";
    el.style.transform = css(z);
  };
  const commit = useCallback((z: Zoom, ms = 220) => {
    zoom.current = z;
    const el = photo.current;
    if (el) {
      el.style.transition = ms && !still() ? `transform ${ms}ms ${EASE}` : "none";
      el.style.transform = css(z);
    }
    setZoomed(z.s >= SHARP_AT ? 2 : z.s > 1.01 ? 1 : 0);
  }, []);

  /** the stage on the screen, and the photo's own size there (unzoomed: it sits in the middle) */
  const frame = () => {
    const r = stage.current!.getBoundingClientRect();
    const el = photo.current!;
    return { r, w: el.offsetWidth, h: el.offsetHeight, bx: (r.width - el.offsetWidth) / 2, by: (r.height - el.offsetHeight) / 2 };
  };
  /** keep a zoomed photo over the stage (or in its middle, where it's smaller); soft: give a little, as it's pulled past */
  const keepIn = (z: Zoom, soft = false): Zoom => {
    const { r, w, h, bx, by } = frame();
    const range = (room: number, size: number, b: number) => {
      const big = size * z.s;
      return big <= room ? [(size - big) / 2, (size - big) / 2] : [room - big - b, -b];
    };
    const fit = (v: number, [lo, hi]: number[]) => (v < lo ? (soft ? lo - (lo - v) * 0.35 : lo) : v > hi ? (soft ? hi + (v - hi) * 0.35 : hi) : v);
    return { s: z.s, x: fit(z.x, range(r.width, w, bx)), y: fit(z.y, range(r.height, h, by)) };
  };
  /** zoom to s with the point (px, py) on the stage held where it is */
  const zoomAt = (s: number, px: number, py: number, from: Zoom = zoom.current): Zoom => {
    const { bx, by } = frame();
    const qx = (px - bx - from.x) / from.s;
    const qy = (py - by - from.y) / from.s;
    return { s, x: px - bx - s * qx, y: py - by - s * qy };
  };
  const toggleZoom = (px: number, py: number) => {
    if (zoom.current.s > 1.01) commit(ONE, 260);
    else commit(keepIn(zoomAt(TAP_ZOOM, px, py, ONE)), 260);
  };

  // ── to the one before or after: it slides in, then it's the one shown ──

  const slideTo = useCallback(
    (dir: number, from = 0) => {
      if (sliding.current) return;
      const el = track.current;
      if (!photos[index + dir]) return moveTrack(el, 0, 0, 220);
      sliding.current = true;
      if (zoom.current.s !== 1) commit(ONE, 0);
      const width = step(el);
      const ms = still() ? 0 : Math.round(Math.max(160, Math.min(260, ((width - Math.abs(from)) / width) * 260)));
      const done = () => onIndex(index + dir);
      if (!ms || !el || !width) return done();
      moveTrack(el, -dir * width, 0, ms);
      const timer = window.setTimeout(() => {
        el.removeEventListener("transitionend", end);
        done();
      }, ms + 80);
      const end = (e: TransitionEvent) => {
        if (e.target !== el) return;
        el.removeEventListener("transitionend", end);
        window.clearTimeout(timer);
        done();
      };
      el.addEventListener("transitionend", end);
    },
    [commit, index, onIndex, photos],
  );
  const go = useCallback((d: number) => slideTo(d), [slideTo]);

  // the new one in the middle, before it's drawn: the track back where it was, nothing zoomed
  useLayoutEffect(() => {
    sliding.current = false;
    gesture.current = null;
    fingers.current.clear();
    moveTrack(track.current, 0, 0);
    shade(box.current, 1);
    zoom.current = ONE;
    setZoomed(0);
  }, [index, p?.id]);

  // the keys; the page under it holds still
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (editing || document.querySelectorAll("[aria-modal]").length > 1) return;
      if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "Escape") onClose();
      else return;
      e.preventDefault();
    };
    // (Safari on the iPhone zooms the whole page on a pinch, whatever touch-action says, unless told not to)
    const noPageZoom = (e: Event) => e.preventDefault();
    window.addEventListener("keydown", onKey);
    document.addEventListener("gesturestart", noPageZoom);
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("gesturestart", noPageZoom);
      document.documentElement.style.overflow = prev;
    };
  }, [go, onClose, editing]);
  useEffect(() => {
    box.current?.focus();
  }, []);
  // a new size (turned on its side): unzoomed, as it fits now
  useEffect(() => {
    const f = () => commit(ONE, 0);
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, [commit]);

  // the one after next, ready (those either side are already there)
  useEffect(() => {
    const q = photos[index + 2];
    if (q) new Image().src = q.view;
  }, [index, photos]);

  // zoomed in far: the whole photo, once it's here
  useEffect(() => {
    if (zoomed < 2 || !p || asked.current.has(p.id)) return;
    asked.current.add(p.id);
    const { id, full } = p;
    const im = new Image();
    im.onload = () => {
      setLoaded((s) => new Set(s).add(full));
      setSharp((s) => new Set(s).add(id));
    };
    im.src = full;
  }, [zoomed, p]);

  // a pinch on a trackpad (the wheel with Ctrl), and moving a zoomed photo with the wheel; not passive, so the page doesn't zoom instead
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!photo.current || sliding.current) return;
      const r = el.getBoundingClientRect();
      if (e.ctrlKey) {
        e.preventDefault();
        const s = Math.min(MAX, Math.max(1, zoom.current.s * Math.exp(-e.deltaY * 0.01)));
        commit(s <= 1.01 ? ONE : keepIn(zoomAt(s, e.clientX - r.left, e.clientY - r.top)), 0);
      } else if (zoom.current.s > 1.01) {
        e.preventDefault();
        const z = zoom.current;
        commit(keepIn({ s: z.s, x: z.x - e.deltaX, y: z.y - e.deltaY }), 0);
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

  // ── the fingers ──

  const local = (x: number, y: number) => {
    const r = stage.current!.getBoundingClientRect();
    return { x: x - r.left, y: y - r.top };
  };
  const pinchFrom = (): Gesture => {
    const [a, b] = [...fingers.current.values()];
    const m = local((a.x + b.x) / 2, (a.y + b.y) / 2);
    const z0 = zoom.current;
    const { bx, by } = frame();
    return { kind: "pinch", d0: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), z0, qx: (m.x - bx - z0.x) / z0.s, qy: (m.y - by - z0.y) / z0.s, mx: m.x, my: m.y, live: z0 };
  };

  const onDown = (e: React.PointerEvent) => {
    lastKind.current = e.pointerType;
    if (!fingers.current.size) moved.current = false;
    if ((e.target as HTMLElement).closest("button, a, input, textarea") || sliding.current || !photo.current) return;
    const mouse = e.pointerType === "mouse";
    if (mouse && (e.button !== 0 || zoom.current.s <= 1.01)) return;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (mouse) stage.current?.setPointerCapture(e.pointerId);
    const g = gesture.current;
    if (fingers.current.size === 2) {
      // (a second finger: whatever the first was doing, it's a pinch now)
      if (g?.kind === "swipe" || g?.kind === "close") {
        setTrack(0, 0, 200);
        setShade(1, 200);
      }
      gesture.current = pinchFrom();
      moved.current = true;
    } else if (fingers.current.size === 1) {
      gesture.current = zoom.current.s > 1.01 ? { kind: "pan", x0: e.clientX, y0: e.clientY, z0: zoom.current, live: zoom.current } : { kind: "wait", x0: e.clientX, y0: e.clientY, t0: performance.now() };
    }
  };

  const onMove = (e: React.PointerEvent) => {
    if (!fingers.current.has(e.pointerId)) return;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (!g) return;
    const now = performance.now();
    if (g.kind === "wait") {
      const dx = e.clientX - g.x0;
      const dy = e.clientY - g.y0;
      if (Math.hypot(dx, dy) < 8) return;
      moved.current = true;
      if (Math.abs(dx) > Math.abs(dy)) gesture.current = { kind: "swipe", x0: g.x0, samples: [{ x: e.clientX, y: e.clientY, t: now }], dx: 0 };
      else if (dy > 0) gesture.current = { kind: "close", y0: g.y0, samples: [{ x: e.clientX, y: e.clientY, t: now }], dy: 0 };
      else gesture.current = null;
      return onMove(e);
    }
    if (g.kind === "swipe") {
      let dx = e.clientX - g.x0;
      // (nothing that way: it gives a little, and comes back)
      if ((dx > 0 && !photos[index - 1]) || (dx < 0 && !photos[index + 1])) dx *= 0.3;
      g.dx = dx;
      g.samples = [...g.samples.slice(-6), { x: e.clientX, y: e.clientY, t: now }];
      setTrack(dx, 0);
    } else if (g.kind === "close") {
      const dy = Math.max(0, e.clientY - g.y0);
      g.dy = dy;
      g.samples = [...g.samples.slice(-6), { x: e.clientX, y: e.clientY, t: now }];
      setTrack(0, dy);
      setShade(1 - Math.min(dy / 500, 0.75));
    } else if (g.kind === "pan") {
      if (Math.hypot(e.clientX - g.x0, e.clientY - g.y0) > 4) moved.current = true;
      g.live = keepIn({ s: g.z0.s, x: g.z0.x + e.clientX - g.x0, y: g.z0.y + e.clientY - g.y0 }, true);
      paint(g.live);
    } else if (g.kind === "pinch" && fingers.current.size >= 2) {
      const [a, b] = [...fingers.current.values()];
      const m = local((a.x + b.x) / 2, (a.y + b.y) / 2);
      let s = (g.z0.s * Math.hypot(a.x - b.x, a.y - b.y)) / g.d0;
      // (past the ends it gives less, and springs back)
      if (s < 1) s = 1 - (1 - s) * 0.5;
      else if (s > MAX) s = MAX + (s - MAX) * 0.3;
      const { bx, by } = frame();
      g.mx = m.x;
      g.my = m.y;
      g.live = keepIn({ s, x: m.x - bx - s * g.qx, y: m.y - by - s * g.qy }, true);
      paint(g.live);
    }
  };

  const onUp = (e: React.PointerEvent) => {
    if (!fingers.current.has(e.pointerId)) return;
    fingers.current.delete(e.pointerId);
    const g = gesture.current;
    if (!g) return;
    if (g.kind === "pinch") {
      const s = Math.min(MAX, Math.max(1, g.live.s));
      const { bx, by } = frame();
      const z = s <= 1.01 ? ONE : keepIn({ s, x: g.mx - bx - s * g.qx, y: g.my - by - s * g.qy });
      commit(z, 240);
      // (one finger still down on a zoomed photo: it moves it on from here)
      const [rest] = [...fingers.current.values()];
      gesture.current = rest && z.s > 1.01 ? { kind: "pan", x0: rest.x, y0: rest.y, z0: z, live: z } : null;
      if (!rest) lastTap.current = null;
      return;
    }
    if (fingers.current.size) return;
    gesture.current = null;
    // a tap (a zoomed photo held without moving is one too): two close together zoom in there, or back out
    const tap = g.kind === "wait" || (g.kind === "pan" && Math.hypot(e.clientX - g.x0, e.clientY - g.y0) < 8);
    if (g.kind === "pan") commit(keepIn(g.live), 240);
    if (tap) {
      const now = performance.now();
      const last = lastTap.current;
      const onPhoto = !!(e.target as HTMLElement).closest(".lb-photo");
      if (e.pointerType !== "mouse" && onPhoto && last && now - last.t < 320 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 40) {
        lastTap.current = null;
        moved.current = true;
        const at = local(e.clientX, e.clientY);
        toggleZoom(at.x, at.y);
      } else lastTap.current = onPhoto ? { x: e.clientX, y: e.clientY, t: now } : null;
    } else if (g.kind === "swipe") {
      const width = step(track.current);
      const v = speed(g.samples, "x");
      const dir = g.dx < 0 ? 1 : -1;
      const far = Math.abs(g.dx) > width * 0.18;
      const flick = Math.abs(v) > 0.35 && Math.sign(v) === Math.sign(g.dx);
      if ((far || flick) && photos[index + dir]) slideTo(dir, g.dx);
      else setTrack(0, 0, 240);
    } else if (g.kind === "close") {
      const v = speed(g.samples, "y");
      if (g.dy > 110 || v > 0.6) {
        if (still()) return onClose();
        setTrack(0, window.innerHeight, 200);
        setShade(0, 200);
        window.setTimeout(onClose, 180);
      } else {
        setTrack(0, 0, 240);
        setShade(1, 240);
      }
    }
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    // (on the photo, as it's drawn now: while a zoomed one is dragged the stage holds the mouse, so not by its target)
    const r = photo.current?.getBoundingClientRect();
    if (lastKind.current !== "mouse" || !r || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
    const at = local(e.clientX, e.clientY);
    toggleZoom(at.x, at.y);
  };

  if (!p) return null;
  const saveCaption = async () => {
    const r = await setCaptionAction(p.id, caption);
    if (!r.ok) return toast(r.error, { kind: "err" });
    setEditing(false);
    onChanged({ ...p, caption: caption.trim() }, p.id);
  };
  const remove = () =>
    confirm(t("Delete this photo? It can't be brought back."), t("Delete"), async () => {
      const r = await deletePhotoAction(p.id);
      if (!r.ok) return toast(r.error, { kind: "err" });
      onChanged(null, p.id);
      toast(t("Photo deleted."));
    });
  const makeCover = async () => {
    const r = await setCoverAction(albumId, p.id);
    if (!r.ok) return toast(r.error, { kind: "err" });
    setCover(p.id);
    toast(t("It's the album's cover now."));
  };
  const label = (i: number) => t("Photo {n} of {total}", { n: i + 1, total: photos.length });

  return (
    <div className={`photo-viewer ${zoomed ? "zoomed" : ""}`} role="dialog" aria-modal="true" aria-label={label(index)} tabIndex={-1} ref={box}>
      <div className="lb-top">
        <span className="lb-count mono">
          {index + 1} / {photos.length}
        </span>
        <span className="grow" />
        <a className="icon-btn lb-btn" href={`/api/photos/${p.id}`} download title={t("Download")} aria-label={t("Download")}>
          <Download size={19} />
        </a>
        {manage ? (
          <button type="button" className={`icon-btn lb-btn ${cover === p.id ? "on" : ""}`} onClick={makeCover} disabled={cover === p.id} title={cover === p.id ? t("The album's cover") : t("Make it the album's cover")} aria-label={t("Make it the album's cover")}>
            <ImageUp size={19} />
          </button>
        ) : null}
        {p.canEdit ? (
          <button type="button" className="icon-btn lb-btn" onClick={remove} title={t("Delete")} aria-label={t("Delete")}>
            <Trash2 size={19} />
          </button>
        ) : null}
        <button type="button" className="icon-btn lb-btn" onClick={onClose} title={t("Close")} aria-label={t("Close")}>
          <X size={22} />
        </button>
      </div>

      <div
        className="lb-stage"
        ref={stage}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onDoubleClick={onDoubleClick}
        onClick={(e) => {
          // (a tap beside the photo closes it, as before; not the click that ends a swipe or a pinch)
          const el = e.target as HTMLElement;
          if ((el === e.currentTarget || el.classList.contains("lb-slide") || el.classList.contains("lb-track")) && !moved.current && zoom.current.s <= 1.01) onClose();
        }}
      >
        <div className="lb-track" ref={track}>
          {[-1, 0, 1].map((d) => {
            const q = photos[index + d];
            if (!q) return null;
            const src = d === 0 && sharp.has(q.id) ? q.full : q.view;
            return (
              <div key={q.id} className="lb-slide" style={{ left: `calc(${d} * (100% + var(--lb-gap)))` }} aria-hidden={d !== 0 || undefined}>
                <div className="lb-photo" ref={d === 0 ? photo : undefined} style={{ ["--r" as string]: (q.width / q.height).toFixed(4), backgroundImage: `url("${q.thumb}")` }}>
                  <img
                    key={q.id}
                    src={src}
                    alt={d === 0 ? q.caption || label(index) : ""}
                    className={loaded.has(src) ? "in" : ""}
                    onLoad={() => setLoaded((s) => (s.has(src) ? s : new Set(s).add(src)))}
                    draggable={false}
                  />
                </div>
              </div>
            );
          })}
        </div>
        {index > 0 && !zoomed ? (
          <button type="button" className="lb-nav prev" onClick={() => go(-1)} aria-label={t("Previous")}>
            <ChevronLeft size={30} />
          </button>
        ) : null}
        {index < photos.length - 1 && !zoomed ? (
          <button type="button" className="lb-nav next" onClick={() => go(1)} aria-label={t("Next")}>
            <ChevronRight size={30} />
          </button>
        ) : null}
      </div>

      <div className="lb-info">
        {p.by ? <Avatar user={p.by} size={30} /> : null}
        <div className="grow" style={{ minWidth: 0 }}>
          {editing ? (
            <form
              className="row"
              style={{ gap: 6 }}
              onSubmit={(e) => {
                e.preventDefault();
                saveCaption();
              }}
            >
              <input className="input lb-caption-input" autoFocus maxLength={300} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder={t("What's happening here?")} onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), setEditing(false))} />
              <button type="submit" className="btn btn-primary btn-sm">
                {t("Save")}
              </button>
            </form>
          ) : p.caption ? (
            <p className="lb-caption">
              {p.caption}
              {p.canEdit ? (
                <button type="button" className="icon-btn sm lb-edit" onClick={() => setEditing(true)} aria-label={t("Change the caption")}>
                  <Pencil size={13} />
                </button>
              ) : null}
            </p>
          ) : p.canEdit ? (
            <button type="button" className="lb-add-caption" onClick={() => setEditing(true)}>
              <Pencil size={13} /> {t("Add a caption")}
            </button>
          ) : null}
          <span className="lb-meta" suppressHydrationWarning>
            {p.by ? <b>{p.by.name}</b> : null}
            {p.takenAt ? <span title={t("Taken")}>{fullLabel(p.takenAt)}</span> : <span>{t("Added {when}", { when: relative(p.createdAt) })}</span>}
          </span>
        </div>
      </div>
      {node}
    </div>
  );
}
