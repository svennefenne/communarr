"use client";

import { useEffect, useMemo, useState } from "react";
import { ExternalLink, X } from "lucide-react";
import { useT } from "@/components/app/AppProvider";
import { Viewer } from "@/components/ui/Viewer";

/** The pictures in a post, a comment or a chat message, big (openLightbox): swipes, pinches and all, as the albums' (see Viewer). */
export function Lightbox() {
  const t = useT();
  const [state, setState] = useState<{ images: { src: string; alt: string }[]; index: number } | null>(null);
  useEffect(() => {
    const on = (e: Event) => setState((e as CustomEvent).detail);
    window.addEventListener("hd:lightbox", on);
    return () => window.removeEventListener("hd:lightbox", on);
  }, []);
  const images = state?.images;
  // (the same picture twice in one post is two)
  const items = useMemo(() => (images ?? []).map((im, i) => ({ id: `${i}:${im.src}`, src: im.src, alt: im.alt })), [images]);
  if (!state || !items[state.index]) return null;
  const n = items.length;
  const img = state.images[state.index];
  return (
    <Viewer
      items={items}
      index={state.index}
      onIndex={(index) => setState((s) => (s ? { ...s, index } : s))}
      onClose={() => setState(null)}
      label={t("Picture")}
      className="over-all"
      top={
        <>
          {n > 1 ? (
            <span className="lb-count mono">
              {state.index + 1} / {n}
            </span>
          ) : null}
          <span className="grow" />
          <a className="icon-btn lb-btn" href={img.src} target="_blank" rel="noopener" title={t("Open the picture on its own")} aria-label={t("Open the picture on its own")}>
            <ExternalLink size={19} />
          </a>
          <button type="button" className="icon-btn lb-btn" onClick={() => setState(null)} title={t("Close")} aria-label={t("Close")}>
            <X size={22} />
          </button>
        </>
      }
      bottom={img.alt ? <p className="lb-caption lb-alt">{img.alt}</p> : null}
    />
  );
}
