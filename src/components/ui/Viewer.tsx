"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useT } from "@/components/app/AppProvider";

/** One picture in the viewer. Its ratio (width / height) when it's known: then it fills the space (over its thumb till it's here); without, it shows at its own size, no bigger. */
export interface ViewerItem {
  id: string | number;
  src: string;
  alt: string;
  ratio?: number;
  thumb?: string;
  /** a bigger one, for when it's zoomed in far */
  full?: string;
}

/** the most it zooms in, and how far a double tap does */
const MAX = 5;
const TAP_ZOOM = 2.5;
/** from here `full` (an album photo's whole size, up to 4096 px) replaces `src` (its 2048 px one) */
const SHARP_AT = 1.8;
const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";
/** a swipe's curve: off quickly, in gently (as a song's cover in the music app's big player) */
const SWIPE = "cubic-bezier(0.2, 0.7, 0.3, 1)";
/** how long it takes: off to the side, the next one in, and back again when it wasn't far enough */
const OFF = 160;
const IN = 260;
const BACK = 220;
/** past the first or last one it gives less the further it's pulled */
const rubber = (x: number, room: number) => (Math.sign(x) * room * 0.5 * Math.abs(x)) / (room + 0.5 * Math.abs(x));

type Zoom = { s: number; x: number; y: number };
const ONE: Zoom = { s: 1, x: 0, y: 0 };
type Pt = { x: number; y: number };
type Sample = { x: number; y: number; t: number };

/** what the fingers are doing: not decided yet, sliding to the next, pulling it down to close, moving a zoomed photo, pinching */
type Gesture =
  | { kind: "wait"; x0: number; y0: number; t0: number }
  | { kind: "swipe"; x0: number; samples: Sample[]; dx: number; caught?: number }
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
/** the picture `x` px to the side (and `y` down): the further to the side, the fainter */
const look = (x: number, y: number, w: number) => ({
  transform: `translate3d(${x}px, ${y}px, 0)`,
  opacity: String(1 - Math.min(1, Math.abs(x) / Math.max(w, 1)) * 0.6),
});
/** the picture, moved by hand (every frame of a gesture, not through React): there at once, or gliding there (ms) from where it is */
const moveTrack = (el: HTMLElement | null, x: number, y: number, ms = 0, from?: { x: number; y: number }) => {
  if (!el) return;
  const w = el.clientWidth;
  const was = ms && !still() ? (from ? look(from.x, from.y, w) : { transform: getComputedStyle(el).transform, opacity: getComputedStyle(el).opacity }) : null;
  el.getAnimations().forEach((a) => a.cancel());
  if (x || y) Object.assign(el.style, look(x, y, w));
  else Object.assign(el.style, { transform: "", opacity: "" });
  if (was) el.animate([was, look(x, y, w)], { duration: ms, easing: SWIPE });
};
/** the backdrop: lighter while it's pulled down to close (1: as it is) */
const shade = (el: HTMLElement | null, k: number, ms = 0) => {
  if (!el) return;
  el.style.transition = ms ? `background-color ${ms}ms ${SWIPE}` : "none";
  el.style.backgroundColor = k < 1 ? `rgb(3 5 8 / ${(0.97 * k).toFixed(3)})` : "";
};
/** where the picture is right now, partway through a move too */
const trackAt = (el: HTMLElement) => new DOMMatrixReadOnly(getComputedStyle(el).transform);


/**
 * Pictures one at a time, over everything: the album's photos and the pictures in posts, comments and
 * chat. A swipe takes it aside under the finger, fading; let go far enough (or flicked), it goes off
 * that way and the next comes in from the other side, as a song's cover does in the music app's big
 * player. The arrows and the keys too, and a finger catches one that's still moving. Two fingers pinch it bigger or smaller, a double tap (or double click) zooms
 * in where you tapped and out again, and a zoomed one moves under one finger (or the mouse, or the
 * wheel; a trackpad's pinch zooms too); zoomed in far, its `full` takes over, sharper. A swipe down,
 * Esc or a tap beside it closes. Above it `top` (its buttons), below it `bottom` (its caption).
 */
export function Viewer({
  items,
  index,
  onIndex,
  onClose,
  label,
  top,
  bottom,
  keys = true,
  className = "",
  children,
}: {
  items: ViewerItem[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  /** what it's called, for a screen reader (and the shown one's alt, when it has none) */
  label: string;
  top: React.ReactNode;
  bottom?: React.ReactNode;
  /** false while something in it is being typed in: the arrow keys and Esc are theirs */
  keys?: boolean;
  className?: string;
  children?: React.ReactNode;
}) {
  const t = useT();
  const p = items[index];
  const [loaded, setLoaded] = useState<Set<string>>(() => new Set());
  const [sharp, setSharp] = useState<Set<string | number>>(() => new Set());
  const asked = useRef(new Set<string | number>());
  // 0 as it is, 1 zoomed in, 2 so far that the bigger one is wanted
  const [zoomed, setZoomed] = useState<0 | 1 | 2>(0);
  const box = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const photo = useRef<HTMLDivElement>(null);
  const zoom = useRef<Zoom>(ONE);
  const sliding = useRef(false);
  // the one going off to the side (to stop it, when a finger catches it); where the next one starts once
  // it's caught; and which side the next one comes in from (1: the right)
  const slide = useRef<{ dir: number; stop: () => void } | null>(null);
  const carry = useRef<number | null>(null);
  const incoming = useRef(0);
  const gesture = useRef<Gesture | null>(null);
  const fingers = useRef(new Map<number, Pt>());
  const lastTap = useRef<{ x: number; y: number; t: number } | null>(null);
  // (a gesture just ended: the click that follows it isn't a tap on the background)
  const moved = useRef(false);
  // (a finger's double tap is counted here; the browser's own dblclick is for the mouse)
  const lastKind = useRef("mouse");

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

  /** off to the side, then the next one in from the other */
  const slideTo = useCallback(
    (dir: number) => {
      if (sliding.current) return;
      const el = track.current;
      if (!items[index + dir]) return moveTrack(el, 0, 0, BACK);
      sliding.current = true;
      if (zoom.current.s !== 1) commit(ONE, 0);
      const done = () => {
        slide.current = null;
        incoming.current = dir;
        onIndex(index + dir);
      };
      if (still() || !el) return done();
      moveTrack(el, -dir * el.clientWidth * 1.2, 0, OFF);
      const timer = window.setTimeout(done, OFF);
      slide.current = { dir, stop: () => window.clearTimeout(timer) };
    },
    [commit, index, onIndex, items],
  );
  /**
   * a finger down while it moves: going off, the next one is there at once, on its way in; coming in or
   * going back, it holds still where it is. Either way it's under the finger now, and goes on from
   * there (so quick swipes in a row each take one more). How far to the side it is.
   */
  const catchMove = () => {
    const el = track.current;
    if (!el) return null;
    const s = slide.current;
    if (s) {
      s.stop();
      slide.current = null;
      carry.current = s.dir * el.clientWidth * 0.6;
      onIndex(index + s.dir);
      return carry.current;
    }
    if (!el.getAnimations().length) return null;
    const x = trackAt(el).m41;
    if (Math.abs(x) < 1 || Math.abs(trackAt(el).m42) > 1) return null;
    moveTrack(el, x, 0);
    return x;
  };
  const go = useCallback((d: number) => slideTo(d), [slideTo]);

  // the new one in the middle, before it's drawn: the track back where it was, nothing zoomed
  useLayoutEffect(() => {
    sliding.current = false;
    // (caught by a finger on its way: it stays where it was, under that finger; else in from the side it comes from)
    const at = carry.current;
    const from = incoming.current;
    carry.current = null;
    incoming.current = 0;
    if (at === null) {
      gesture.current = null;
      fingers.current.clear();
    }
    const el = track.current;
    if (at !== null) moveTrack(el, at, 0);
    else if (from && el) moveTrack(el, 0, 0, IN, { x: from * el.clientWidth * 0.6, y: 0 });
    else moveTrack(el, 0, 0);
    shade(box.current, 1);
    zoom.current = ONE;
    setZoomed(0);
  }, [index, p?.id]);

  // the keys; the page under it holds still
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!keys || document.querySelectorAll("[aria-modal]").length > 1) return;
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
  }, [go, onClose, keys]);
  useEffect(() => {
    box.current?.focus();
    return () => slide.current?.stop();
  }, []);
  // a new size (turned on its side): unzoomed, as it fits now
  useEffect(() => {
    const f = () => commit(ONE, 0);
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, [commit]);

  // the one after next, ready; those either side (there, but not shown) decoded, so they come in smoothly
  useEffect(() => {
    const q = items[index + 2];
    if (q) new Image().src = q.src;
    track.current?.querySelectorAll<HTMLImageElement>(".lb-slide.aside img").forEach((im) => im.decode?.().catch(() => {}));
  }, [index, items]);

  // zoomed in far: the whole photo, once it's here
  useEffect(() => {
    if (zoomed < 2 || !p?.full || asked.current.has(p.id)) return;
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
    if ((e.target as HTMLElement).closest("button, a, input, textarea") || !photo.current) return;
    const mouse = e.pointerType === "mouse";
    const caught = !mouse && !fingers.current.size && zoom.current.s <= 1.01 ? catchMove() : null;
    if (caught !== null) {
      fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      gesture.current = { kind: "swipe", x0: e.clientX - caught, samples: [{ x: e.clientX, y: e.clientY, t: performance.now() }], dx: caught, caught };
      moved.current = true;
      return;
    }
    if (sliding.current) return;
    if (mouse && (e.button !== 0 || zoom.current.s <= 1.01)) return;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (mouse) stage.current?.setPointerCapture(e.pointerId);
    const g = gesture.current;
    if (fingers.current.size === 2) {
      // (a second finger: whatever the first was doing, it's a pinch now)
      if (g?.kind === "swipe" || g?.kind === "close") {
        setTrack(0, 0, BACK);
        setShade(1, BACK);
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
      // (it starts from here, not with a jump the size of the few px it took to tell)
      const slop = (d: number) => Math.sign(d) * Math.min(Math.abs(d), 8);
      if (Math.abs(dx) > Math.abs(dy)) gesture.current = { kind: "swipe", x0: g.x0 + slop(dx), samples: [{ x: e.clientX, y: e.clientY, t: now }], dx: 0 };
      else if (dy > 0) gesture.current = { kind: "close", y0: g.y0 + slop(dy), samples: [{ x: e.clientX, y: e.clientY, t: now }], dy: 0 };
      else gesture.current = null;
      return onMove(e);
    }
    if (g.kind === "swipe") {
      let dx = e.clientX - g.x0;
      // (nothing that way: it gives a little, less and less, and comes back)
      if ((dx > 0 && !items[index - 1]) || (dx < 0 && !items[index + 1])) dx = rubber(dx, track.current?.clientWidth ?? 0);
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
      const width = track.current?.clientWidth ?? 0;
      const v = speed(g.samples, "x");
      const flick = Math.abs(v) > 0.4 ? (v < 0 ? 1 : -1) : 0;
      let dir = g.dx < 0 ? 1 : -1;
      let goes = Math.abs(g.dx) > width / 4 || (flick === dir && Math.abs(g.dx) > 40);
      if (g.caught !== undefined) {
        // caught on its way: flicked on, the next one again (each flick one more); just touched, it lands
        // where it was going; moved and let go, to whichever is nearer
        if (flick) dir = flick;
        goes = !!flick || (Math.abs(g.dx - g.caught) > 10 && Math.abs(g.dx) > width * 0.5);
      }
      if (goes && items[index + dir]) slideTo(dir);
      else setTrack(0, 0, BACK);
    } else if (g.kind === "close") {
      const v = speed(g.samples, "y");
      if (g.dy > 110 || v > 0.6) {
        if (still()) return onClose();
        setTrack(0, window.innerHeight, 200);
        setShade(0, 200);
        window.setTimeout(onClose, 180);
      } else {
        setTrack(0, 0, BACK);
        setShade(1, BACK);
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
  return (
    <div className={`photo-viewer ${zoomed ? "zoomed" : ""} ${className}`} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} ref={box}>
      <div className="lb-top">{top}</div>

      <div
        className="lb-stage"
        ref={stage}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onDoubleClick={onDoubleClick}
        onClick={(e) => {
          // (a tap beside the picture closes it; not the click that ends a swipe or a pinch)
          const el = e.target as HTMLElement;
          if ((el === e.currentTarget || el.classList.contains("lb-slide") || el.classList.contains("lb-track")) && !moved.current && zoom.current.s <= 1.01) onClose();
        }}
      >
        <div className="lb-track" ref={track}>
          {[-1, 0, 1].map((d) => {
            const q = items[index + d];
            if (!q) return null;
            const src = d === 0 && q.full && sharp.has(q.id) ? q.full : q.src;
            return (
              <div key={q.id} className={`lb-slide ${d ? "aside" : ""}`} aria-hidden={d !== 0 || undefined}>
                <div
                  className={`lb-photo ${q.ratio ? "" : "lb-own-size"}`}
                  ref={d === 0 ? photo : undefined}
                  style={q.ratio ? { ["--r" as string]: q.ratio.toFixed(4), backgroundImage: q.thumb ? `url("${q.thumb}")` : undefined } : undefined}
                >
                  <img
                    key={q.id}
                    src={src}
                    alt={d === 0 ? q.alt || label : ""}
                    className={loaded.has(src) ? "in" : ""}
                    onLoad={() => setLoaded((s) => (s.has(src) ? s : new Set(s).add(src)))}
                    decoding="async"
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
        {index < items.length - 1 && !zoomed ? (
          <button type="button" className="lb-nav next" onClick={() => go(1)} aria-label={t("Next")}>
            <ChevronRight size={30} />
          </button>
        ) : null}
      </div>

      <div className="lb-info">{bottom}</div>
      {children}
    </div>
  );
}
