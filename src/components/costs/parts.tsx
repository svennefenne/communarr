"use client";

import { useMemo } from "react";
import { renderSVG } from "uqr";
import { ExternalLink } from "lucide-react";
import { useT } from "@/components/app/AppProvider";
import { Avatar } from "@/components/ui/Avatar";
import { clientT } from "@/lib/i18n";
import { dayText, kr, rangeText, swishLink, swishNumber, swishQrText, type SplitPerson } from "@/lib/costMath";

/** öre as the site's language writes kronor: "1 234", "283,33" */
export const money = (ore: number) => kr(ore, clientT().locale ?? "sv-SE");

/** "lör 15 juli" (with the year when asked) */
export const dayLabel = (day: string, o: { year?: boolean; weekday?: boolean } = {}) => dayText(day, clientT().locale, o);

/** "10–17 juli 2026", "30 juni–3 juli 2026", "" for none */
export const dayRange = (from: string | null, to: string | null) => rangeText(from, to, clientT().locale);

/** someone in a split: their picture, or the first letters of a name written in */
export function PersonMark({ p, size = 32 }: { p: SplitPerson; size?: number }) {
  return <Avatar user={p.user ?? { id: 0, name: p.name, avatar: null, accent: "#5a5066" }} size={size} />;
}

/**
 * Paying someone with Swish: a button that opens the Swish app with it all filled in (on a phone), and the
 * same as a QR code to scan with the Swish app (from a computer's screen).
 */
export function SwishPay({ to, amount, message, qr = true }: { to: SplitPerson; amount: number; message: string; qr?: boolean }) {
  const t = useT();
  const number = swishNumber(to.phone);
  const svg = useMemo(() => (number && qr ? renderSVG(swishQrText({ to: number, amount, message }), { border: 2 }) : ""), [number, amount, message, qr]);
  if (!number) return <span className="small muted">{t("{name} hasn't given a Swish number.", { name: to.name.split(" ")[0] })}</span>;
  return (
    <div className="swish">
      {svg ? (
        <span className="swish-qr" role="img" aria-label={t("A QR code for Swish: {amount} kr to {name}", { amount: money(amount), name: to.name })} dangerouslySetInnerHTML={{ __html: svg }} />
      ) : null}
      <a className="btn btn-primary swish-open" href={swishLink({ to: number, amount, message })} target="_blank" rel="noopener noreferrer">
        <ExternalLink size={15} /> {t("Open Swish")}
      </a>
    </div>
  );
}
