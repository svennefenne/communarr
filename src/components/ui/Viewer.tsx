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
type Glide = { ms: number; ease: string };
/**
 * how a picture moves on once it's let go, `d` px to where it's headed: as fast as the finger was going
 * that way (`v` px/ms; none given: a firm push, for a key or an arrow), then slowing gently to a stop.
 * The further, the longer, but never long; `most` caps it.
 */
const glide = (d: number, v?: number, most = 420): Glide => {
  const far = Math.abs(d);
  const top = Math.min(most, Math.max(300, 260 + far * 0.3));
  const u = v === undefined ? (2.4 * far) / top : Math.max(0, v * Math.sign(d));
  const ms = Math.round(Math.min(top, Math.max(220, (2.4 * far) / Math.max(u, 0.001))));
  // its speed as it starts, against its average: what the finger had, so it carries straight on
  const k = Math.min(4, Math.max(0.4, (u * ms) / Math.max(far, 1)));
  return { ms, ease: `cubic-bezier(0.25, ${(k / 4).toFixed(3)}, ${(0.25 + k / 16).toFixed(3)}, 1)` };
};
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
/** the row of pictures, moved by hand (every frame of a gesture, not through React) */
const moveTrack = (el: HTMLElement | null, x: number, y: number, g?: Glide) => {
  if (!el) return;
  el.style.transition = g?.ms ? `transform ${g.ms}ms ${g.ease}` : "none";
  el.style.transform = x || y ? `translate3d(${x}px, ${y}px, 0)` : "";
};
/** the backdrop: lighter while it's pulled down to close (1: as it is) */
const shade = (el: HTMLElement | null, k: number, g?: Glide) => {
  if (!el) return;
  el.style.transition = g?.ms ? `background-color ${g.ms}ms ${g.ease}` : "none";
  el.style.backgroundColor = k < 1 ? `rgb(3 5 8 / ${(0.97 * k).toFixed(3)})` : "";
};
/** where the row of pictures is right now, partway through a move too */
const trackAt = (el: HTMLElement) => new DOMMatrixReadOnly(getComputedStyle(el).transform);
/** one photo to the next: its width and the space between them (wider beside the arrows) */
const step = (el: HTMLElement | null) => (el ? el.clientWidth + (parseFloat(getComputedStyle(el).getPropertyValue("--lb-gap")) || 0) : 0);


/**
 * Pictures one at a time, over everything: the album's photos and the pictures in posts, comments and
 * chat. The ones either side wait beside it: a swipe slides them in (a quick flick is enough), the
 * arrows and the keys too. Two fingers pinch it bigger or smaller, a double tap (or double click) zooms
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
  // the slide under way (to stop it, when a finger catches it), and where the next one starts once it's caught
  const slide = useRef<{ dir: number; stop: () => void } | null>(null);
  const carry = useRef<number | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const fingers = useRef(new Map<number, Pt>());
  const lastTap = useRef<{ x: number; y: number; t: number } | null>(null);
  // (a gesture just ended: the click that follows it isn't a tap on the background)
  const moved = useRef(false);
  // (a finger's double tap is counted here; the browser's own dblclick is for the mouse)
  const lastKind = useRef("mouse");

  const setTrack = (x: number, y: number, g?: Glide) => moveTrack(track.current, x, y, g);
  const setShade = (k: number, g?: Glide) => shade(box.current, k, g);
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

  /** `from`: where the track is now; `v`: how fast the finger sent it (none: a key or an arrow) */
  const slideTo = useCallback(
    (dir: number, from = 0, v?: number) => {
      if (sliding.current) return;
      const el = track.current;
      if (!items[index + dir]) return moveTrack(el, 0, 0, glide(-from, v));
      sliding.current = true;
      if (zoom.current.s !== 1) commit(ONE, 0);
      const width = step(el);
      const done = () => {
        slide.current = null;
        onIndex(index + dir);
      };
      if (still() || !el || !width) return done();
      const g = glide(-dir * width - from, v);
      moveTrack(el, -dir * width, 0, g);
      const stop = () => {
        el.removeEventListener("transitionend", end);
        window.clearTimeout(timer);
      };
      const timer = window.setTimeout(() => {
        stop();
        done();
      }, g.ms + 80);
      const end = (e: TransitionEvent) => {
        if (e.target !== el) return;
        stop();
        done();
      };
      el.addEventListener("transitionend", end);
      slide.current = { dir, stop };
    },
    [commit, index, onIndex, items],
  );
  /**
   * a finger down while it slides: it holds still where it is, and is already the next one (so a quick
   * second swipe carries straight on, instead of waiting for the first to land). How far off the middle it is.
   */
  const catchSlide = () => {
    const s = slide.current;
    const el = track.current;
    if (!s || !el) return null;
    s.stop();
    slide.current = null;
    const x = trackAt(el).m41;
    moveTrack(el, x, 0);
    carry.current = x + s.dir * step(el);
    onIndex(index + s.dir);
    return carry.current;
  };
  const go = useCallback((d: number) => slideTo(d), [slideTo]);

  // the new one in the middle, before it's drawn: the track back where it was, nothing zoomed
  useLayoutEffect(() => {
    sliding.current = false;
    // (caught by a finger on its way: it stays where it was, under that finger)
    const at = carry.current;
    carry.current = null;
    if (at === null) {
      gesture.current = null;
      fingers.current.clear();
    }
    moveTrack(track.current, at ?? 0, 0);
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

  // the one after next, ready (those either side are already there)
  useEffect(() => {
    const q = items[index + 2];
    if (q) new Image().src = q.src;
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
    if (sliding.current) {
      const at = mouse || fingers.current.size ? null : catchSlide();
      if (at === null) return;
      fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      gesture.current = { kind: "swipe", x0: e.clientX - at, samples: [{ x: e.clientX, y: e.clientY, t: performance.now() }], dx: at, caught: at };
      moved.current = true;
      return;
    }
    if (mouse && (e.button !== 0 || zoom.current.s <= 1.01)) return;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (mouse) stage.current?.setPointerCapture(e.pointerId);
    const g = gesture.current;
    if (fingers.current.size === 2) {
      // (a second finger: whatever the first was doing, it's a pinch now)
      if (g?.kind === "swipe" || g?.kind === "close") {
        const back = glide(-(g.kind === "swipe" ? g.dx : g.dy));
        setTrack(0, 0, back);
        setShade(1, back);
      }
      gesture.current = pinchFrom();
      moved.current = true;
    } else if (fingers.current.size === 1) {
      const now = performance.now();
      const at = track.current && !mouse ? trackAt(track.current) : null;
      if (zoom.current.s > 1.01) gesture.current = { kind: "pan", x0: e.clientX, y0: e.clientY, z0: zoom.current, live: zoom.current };
      else if (at && Math.abs(at.m41) > 1 && Math.abs(at.m42) < 1) {
        // (still springing back from a swipe that didn't go: it stops under the finger, and goes on from there)
        setTrack(at.m41, 0);
        gesture.current = { kind: "swipe", x0: e.clientX - at.m41, samples: [{ x: e.clientX, y: e.clientY, t: now }], dx: at.m41 };
        moved.current = true;
      } else gesture.current = { kind: "wait", x0: e.clientX, y0: e.clientY, t0: now };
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
      if ((dx > 0 && !items[index - 1]) || (dx < 0 && !items[index + 1])) dx = rubber(dx, step(track.current));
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
      const flick = Math.abs(v) > 0.35 ? (v < 0 ? 1 : -1) : 0;
      let dir = g.dx < 0 ? 1 : -1;
      let goes = Math.abs(g.dx) > width * 0.18 || flick === dir;
      if (g.caught !== undefined) {
        // caught on its way: flicked on, the next one again (each flick one more); just touched, it lands
        // where it was going; moved and let go, to whichever is nearer
        if (flick) dir = flick;
        goes = !!flick || (Math.abs(g.dx - g.caught) > 10 && Math.abs(g.dx) > width * 0.5);
      }
      if (goes && items[index + dir]) slideTo(dir, g.dx, v);
      else setTrack(0, 0, glide(-g.dx, v));
    } else if (g.kind === "close") {
      const v = speed(g.samples, "y");
      if (g.dy > 110 || v > 0.6) {
        if (still()) return onClose();
        const out = glide(window.innerHeight - g.dy, v, 300);
        setTrack(0, window.innerHeight, out);
        setShade(0, out);
        window.setTimeout(onClose, out.ms - 20);
      } else {
        const back = glide(-g.dy, v);
        setTrack(0, 0, back);
        setShade(1, back);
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
              <div key={q.id} className="lb-slide" style={{ left: `calc(${d} * (100% + var(--lb-gap)))` }} aria-hidden={d !== 0 || undefined}>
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
