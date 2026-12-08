"use client";

import { useMemo } from "react";
import { renderSVG } from "uqr";
import { ExternalLink } from "lucide-react";
import { useT } from "@/components/app/AppProvider";
import { Avatar } from "@/components/ui/Avatar";
import { clientT } from "@/lib/i18n";
import { dayText, kr, rangeText, spanText, swishLink, swishNumber, swishQrText, type SplitExpense, type SplitPerson } from "@/lib/costMath";

/** öre as the site's language writes kronor: "1 234", "283,33" */
export const money = (ore: number) => kr(ore, clientT().locale ?? "sv-SE");

/** "lör 15 juli" (with the year when asked) */
export const dayLabel = (day: string, o: { year?: boolean; weekday?: boolean } = {}) => dayText(day, clientT().locale, o);

/** The days an expense was for: "alla dagar", "lör 15 juli", "10–12 juli", "3 dagar" */
export function SpanLabel({ e, period, year }: { e: Pick<SplitExpense, "day" | "days">; period: readonly string[]; year?: boolean }) {
  const t = useT();
  const s = spanText(e, period, clientT().locale, { year });
  return <>{"all" in s ? t("all days") : "text" in s ? s.text : t.n(s.count, "{n} day", "{n} days")}</>;
}

/** "10–17 juli 2026", "30 juni–3 juli 2026", "" for none */
export const dayRange = (from: string | null, to: string | null) => rangeText(from, to, clientT().locale);

/** The split's days to tick: the days someone was there, or the days an expense was for. */
export function DayPicker({ period, on, label, onChange }: { period: readonly string[]; on: ReadonlySet<string>; label: string; onChange: (next: Set<string>) => void }) {
  return (
    <div className="cost-days" role="group" aria-label={label}>
      {period.map((d) => {
        const is = on.has(d);
        return (
          <button
            key={d}
            type="button"
            className={`cost-day ${is ? "on" : ""}`}
            aria-pressed={is}
            onClick={() => {
              const next = new Set(on);
              if (is) next.delete(d);
              else next.add(d);
              onChange(next);
            }}
          >
            <span>{dayLabel(d, { weekday: true }).split(" ")[0]}</span>
            <b className="mono">{Number(d.slice(8))}</b>
          </button>
        );
      })}
    </div>
  );
}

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
