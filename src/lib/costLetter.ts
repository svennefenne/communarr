import "server-only";
import { degrees, PDFDocument, PDFString, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";
import sharp from "sharp";
import { encode } from "uqr";
import { mediaFile } from "./uploads";
import type { T } from "./i18n";
import { balances, ctxOf, dayText, formatPhone, kr, periodDays, rangeText, settle, sharesOf, spanText, splitDays, splitTotal, swishLink, swishNumber, swishQrText, type SplitPerson, type SplitView, type Transfer } from "./costMath";

/**
 * The PDFs of a split. What each person in it gets when it's sent out (as in Noterat): everything, their
 * part first (with a Swish QR code for each payment, and a link to tap for someone reading on their
 * phone), then every expense with their share of it, everyone's balance (with the days they were there, or
 * that they pay nothing), and who pays whom; the split's message first. The same PDF is mailed, downloaded
 * and previewed. And the whole calculation, for whoever runs it: everyone's balance, who pays whom, and each
 * one's share of each expense. The split's picture is behind every page. A4, pdf-lib's Helvetica (Latin-1:
 * å, ä, ö, é; anything else becomes "?", and emoji go), in the reader's language.
 */

export interface LetterOptions {
  t: T;
  /** who sent it (the whole calculation: who took it out) */
  by: string;
  site: string;
  now?: Date;
}

/** One person's side of it: what they pay to whom, what they get from whom. */
export function personPart(v: SplitView, personId: number) {
  const transfers = settle(v);
  const pay = transfers.filter((t) => t.from === personId);
  const get = transfers.filter((t) => t.to === personId);
  return { transfers, pay, get, payTotal: pay.reduce((s, t) => s + t.amount, 0), getTotal: get.reduce((s, t) => s + t.amount, 0) };
}

const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);

/** a file name for someone's PDF: "midsommar-2026-anna.pdf" */
export function letterFile(v: SplitView, personId: number) {
  const who = v.people.find((p) => p.id === personId)?.name ?? "";
  return `${[slug(v.title), slug(who)].filter(Boolean).join("-") || "split"}.pdf`;
}

/** a file name for the whole calculation: "midsommar-2026-calculation.pdf" */
export function wholeFile(v: SplitView, t: T) {
  return `${[slug(v.title), slug(t("calculation"))].filter(Boolean).join("-") || "split"}.pdf`;
}

/** What Helvetica (WinAnsi) can write: Latin-1 and a few more. Emoji go; anything else is "?". */
const latin1 = (s: string) =>
  s
    .replace(/[\u202f\u2009]/g, "\u00a0")
    .replace(/[−‐‑]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\p{Extended_Pictographic}|[‍️\u{1f3fb}-\u{1f3ff}]/gu, "")
    .replace(/[^\x20-\x7e\xa0-\xff–—…•€→]/g, "?")
    .replace(/→/g, "->");

// the site's colours, on paper: ink, the logo's six stripes across the top, amber for paying, green for getting
const C = {
  text: rgb(0.11, 0.12, 0.13),
  muted: rgb(0.4, 0.41, 0.42),
  line: rgb(0.86, 0.85, 0.82),
  owed: rgb(0.2, 0.45, 0.22),
  owedSoft: rgb(0.9, 0.95, 0.9),
  owing: rgb(0.55, 0.34, 0.0),
  owingSoft: rgb(0.99, 0.95, 0.86),
  paper: rgb(0.96, 0.95, 0.92),
  white: rgb(1, 1, 1),
  link: rgb(0.16, 0.42, 0.58),
};
const STRIPES = ["#efe3c8", "#e2a634", "#cc4a30", "#4f8f50", "#2f74a0", "#5a5066"].map((h) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255));

const W = 595.28;
const H = 841.89;
const M = 48;

/** the split's picture, for behind every page: a JPEG on white (pdf-lib takes JPEG and PNG; uploads are WebP), at about 200 dpi */
async function backdrop(pdf: PDFDocument, url: string | null): Promise<PDFImage | null> {
  const file = url?.startsWith("/media/") ? mediaFile(url.slice("/media/".length).split("/")) : null;
  if (!file) return null;
  try {
    const jpg = await sharp(file).flatten({ background: "#ffffff" }).resize(1654, 2339, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
    return await pdf.embedJpg(jpg);
  } catch {
    return null;
  }
}

/**
 * A split's PDF as it's written: A4 pages (standing, or lying down for a wide table) with the split's
 * picture behind each, a pen going down them (y, from the bottom, at the baseline of what's written next),
 * and what writes on them.
 */
class Sheet {
  page!: PDFPage;
  y = 0;
  w = W;
  h = H;

  private constructor(
    readonly pdf: PDFDocument,
    readonly regular: PDFFont,
    readonly bold: PDFFont,
    private readonly back: PDFImage | null,
    private readonly opacity: number,
  ) {}

  static async open(v: SplitView, title: string, site: string): Promise<Sheet> {
    const pdf = await PDFDocument.create();
    pdf.setTitle(latin1(title));
    pdf.setCreator(latin1(site));
    pdf.setProducer(latin1(site));
    const regular = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const d = new Sheet(pdf, regular, bold, await backdrop(pdf, v.background), v.backgroundOpacity / 100);
    d.newPage();
    return d;
  }

  /** a new page (lying down, or as the last one), the picture first so everything is on top of it (all of it, in the middle, as much of it as they chose), the pen at the top */
  newPage(wide = this.w > this.h) {
    [this.w, this.h] = wide ? [H, W] : [W, H];
    this.page = this.pdf.addPage([this.w, this.h]);
    const b = this.back;
    if (b) {
      const s = Math.min(this.w / b.width, this.h / b.height);
      this.page.drawImage(b, { x: (this.w - b.width * s) / 2, y: (this.h - b.height * s) / 2, width: b.width * s, height: b.height * s, opacity: this.opacity });
    }
    this.y = this.h - M;
  }

  /** room for `h` more on this page, or the next one */
  room(h: number) {
    if (this.y - h < M + 20) this.newPage();
  }

  write(s: string, x: number, size: number, font: PDFFont = this.regular, color: RGB = C.text) {
    this.page.drawText(latin1(s), { x, y: this.y, size, font, color });
  }

  widthOf(s: string, size: number, font: PDFFont = this.regular) {
    return font.widthOfTextAtSize(latin1(s), size);
  }

  right(s: string, xRight: number, size: number, font: PDFFont = this.regular, color: RGB = C.text) {
    this.write(s, xRight - this.widthOf(s, size, font), size, font, color);
  }

  /** cut to fit a column */
  fit(s: string, max: number, size: number, font: PDFFont = this.regular) {
    const whole = latin1(s);
    let out = whole;
    while (out.length > 1 && font.widthOfTextAtSize(`${out}…`, size) > max) out = out.slice(0, -1);
    return out === whole && font.widthOfTextAtSize(whole, size) <= max ? whole : `${out.trimEnd()}…`;
  }

  /** text in lines that fit `max` (its own line breaks kept; a word too long for a line is cut) */
  wrap(s: string, max: number, size: number) {
    return s.split("\n").flatMap((para) => {
      const out: string[] = [];
      let line = "";
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const next = line ? `${line} ${word}` : word;
        if (this.widthOf(next, size) <= max) line = next;
        else {
          if (line) out.push(line);
          line = this.widthOf(word, size) <= max ? word : this.fit(word, max, size);
        }
      }
      return [...out, line];
    });
  }

  /** a line across, under what was just written (to `to`: the page's right margin) */
  rule(color: RGB = C.line, thickness = 0.75, to = this.w - M) {
    this.page.drawLine({ start: { x: M, y: this.y }, end: { x: to, y: this.y }, thickness, color });
  }

  link(url: string, x: number, yBottom: number, w: number, h: number) {
    const annot = this.pdf.context.register(
      this.pdf.context.obj({ Type: "Annot", Subtype: "Link", Rect: [x, yBottom, x + w, yBottom + h], Border: [0, 0, 0], A: { Type: "Action", S: "URI", URI: PDFString.of(url) } }),
    );
    this.page.node.addAnnot(annot);
  }

  qr(text: string, x: number, yTop: number, size: number) {
    const code = encode(text, { ecc: "M", border: 0 });
    const cell = size / code.size;
    this.page.drawRectangle({ x: x - 6, y: yTop - size - 6, width: size + 12, height: size + 12, color: C.white });
    code.data.forEach((row, r) =>
      row.forEach((on, c) => {
        if (on) this.page.drawRectangle({ x: x + c * cell, y: yTop - (r + 1) * cell, width: cell + 0.02, height: cell + 0.02, color: C.text });
      }),
    );
  }

  heading(s: string) {
    this.room(60);
    this.write(s, M, 13, this.bold);
    this.y -= 10;
  }

  /** the stripes, the split's name, what this is (and its days), and who sent it when */
  head(v: SplitView, what: string, sent: string, locale: string) {
    STRIPES.forEach((color, i) => this.page.drawRectangle({ x: (this.w / 6) * i, y: this.h - 6, width: this.w / 6 + 0.5, height: 6, color }));
    this.y -= 24;
    this.write(this.fit(v.title, this.w - 2 * M, 24, this.bold), M, 24, this.bold);
    this.y -= 20;
    const days = splitDays(v);
    this.write([what, rangeText(v.firstDay ?? days.from, v.lastDay ?? days.to, locale)].filter(Boolean).join("  •  "), M, 11, this.regular, C.muted);
    this.y -= 14;
    this.write(sent, M, 9, this.regular, C.muted);
    this.y -= 22;
  }

  /** the footer, on every page */
  finish(t: T, ...what: string[]) {
    const pages = this.pdf.getPages();
    pages.forEach((p, i) => {
      const text = [...what, ...(pages.length > 1 ? [t("Page {n} of {of}", { n: i + 1, of: pages.length })] : [])].join("  •  ");
      p.drawText(latin1(text), { x: M, y: 28, size: 8, font: this.regular, color: C.muted });
    });
    return this.pdf.save();
  }
}

const today = (now: Date) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
const money = (locale: string) => (n: number) => `${n < 0 ? "-" : ""}${kr(Math.abs(n), locale)}`;

/** everyone: their days, what they paid, their part (what they've paid each other, when they have) and what that comes to; `self` in bold */
function perPerson(d: Sheet, v: SplitView, t: T, k: (n: number) => string, o: { self?: number; settled?: boolean } = {}) {
  const period = periodDays(v.firstDay, v.lastDay);
  const ctx = ctxOf(v);
  d.heading(t("Per person"));
  d.y -= 14;
  const pc = o.settled ? { name: M, days: M + 190, paid: M + 290, share: M + 360, settled: M + 430, balance: W - M } : { name: M, days: M + 220, paid: M + 330, share: M + 410, settled: 0, balance: W - M };
  d.write(t("Person"), pc.name, 9, d.bold, C.muted);
  if (period.length) d.write(t("Days"), pc.days, 9, d.bold, C.muted);
  d.right(t("Paid"), pc.paid, 9, d.bold, C.muted);
  d.right(t("Their part"), pc.share, 9, d.bold, C.muted);
  if (o.settled) d.right(t("Already paid"), pc.settled, 9, d.bold, C.muted);
  d.right(t("Balance"), pc.balance, 9, d.bold, C.muted);
  d.y -= 6;
  d.rule();
  for (const b of balances(v)) {
    d.room(24);
    d.y -= 16;
    const p = b.person;
    const font = p.id === o.self ? d.bold : d.regular;
    d.write(d.fit(p.name, (period.length ? pc.days : pc.paid - 80) - pc.name - 12, 10.5, font), pc.name, 10.5, font);
    if (p.exempt) d.write(t("pays nothing"), period.length ? pc.days : pc.paid - 150, 9, d.regular, C.muted);
    else if (period.length) d.write(t("{n} of {of}", { n: ctx.days.get(p.id) ?? 0, of: period.length }), pc.days, 10, d.regular, (ctx.days.get(p.id) ?? 0) < period.length ? C.text : C.muted);
    d.right(k(b.paid), pc.paid, 10.5);
    d.right(k(b.share), pc.share, 10.5);
    if (o.settled) d.right(b.settled ? `${b.settled > 0 ? "+" : ""}${k(b.settled)}` : "–", pc.settled, 10.5, d.regular, b.settled ? C.text : C.muted);
    d.right(`${b.net > 0 ? "+" : ""}${k(b.net)}`, pc.balance, 10.5, d.bold, b.net > 0 ? C.owed : b.net < 0 ? C.owing : C.muted);
    d.y -= 6;
    d.rule();
  }
}

/** who pays whom (kept on one page when it fits on one; `self`'s in bold), and what's already paid */
function settling(d: Sheet, v: SplitView, transfers: Transfer[], t: T, k: (n: number) => string, locale: string, self?: number) {
  const nameOf = (id: number) => v.people.find((p) => p.id === id)?.name ?? "?";
  const rowsHigh = 26 + 22 * Math.max(1, transfers.length);
  if (rowsHigh < H - 2 * M - 80) d.room(rowsHigh + 40);
  d.heading(t("Settling up"));
  if (transfers.length === 0) {
    d.y -= 16;
    d.write(v.expenses.length ? t("Nobody needs to pay anything.") : t("Nothing yet."), M, 10.5, d.regular, C.muted);
  }
  const tc = { from: M, to: M + 200, day: M + 400, amount: W - M };
  const pairs = (list: { from: number; to: number; amount: number; day?: string }[], quiet: boolean) => {
    d.y -= 14;
    d.write(t("Pays"), tc.from, 9, d.bold, C.muted);
    d.write(t("To"), tc.to, 9, d.bold, C.muted);
    d.right(t("Amount"), tc.amount, 9, d.bold, C.muted);
    d.y -= 6;
    d.rule();
    for (const tr of list) {
      d.room(24);
      d.y -= 16;
      const mine = !quiet && (tr.from === self || tr.to === self);
      const font = mine ? d.bold : d.regular;
      const color = quiet ? C.muted : C.text;
      d.write(d.fit(nameOf(tr.from), tc.to - tc.from - 12, 10.5, font), tc.from, 10.5, font, color);
      d.write(d.fit(nameOf(tr.to), tc.day - tc.to - 12, 10.5, font), tc.to, 10.5, font, color);
      if (tr.day) d.write(dayText(tr.day, locale, { weekday: false }), tc.day, 10.5, d.regular, C.muted);
      d.right(`${k(tr.amount)} kr`, tc.amount, 10.5, font, color);
      d.y -= 6;
      d.rule();
    }
  };
  if (transfers.length) pairs(transfers, false);
  if (v.payments.length) {
    d.y -= 30;
    d.heading(t("Already paid"));
    pairs(v.payments, true);
  }
}

export async function costPdf(v: SplitView, personId: number, o: LetterOptions): Promise<Uint8Array> {
  const { t } = o;
  const locale = t.locale ?? "en-GB";
  const k = money(locale);
  const me = v.people.find((p) => p.id === personId)!;
  const part = personPart(v, personId);
  const period = periodDays(v.firstDay, v.lastDay);
  const ctx = ctxOf(v);
  const nameOf = (id: number) => v.people.find((p) => p.id === id)?.name ?? "?";

  const d = await Sheet.open(v, `${v.title}: ${t("Summary for {name}", { name: me.name })}`, o.site);
  d.head(v, t("Summary for {name}", { name: me.name }), t("Sent {date} by {name}", { date: dayText(today(o.now ?? new Date()), locale, { year: true, weekday: false }), name: o.by }), locale);

  // the message to everyone, with an amber edge
  if (v.message) {
    const lines = d.wrap(v.message, W - 2 * M - 16, 11);
    const top = d.y;
    for (const l of lines) {
      d.y -= 15;
      if (l) d.write(l, M + 14, 11);
    }
    d.page.drawRectangle({ x: M, y: d.y - 5, width: 2.5, height: top - d.y + 1, color: STRIPES[1] });
    d.y -= 26;
  }

  // their part
  const tone = part.payTotal > 0 ? { bg: C.owingSoft, fg: C.owing } : part.getTotal > 0 ? { bg: C.owedSoft, fg: C.owed } : { bg: C.paper, fg: C.text };
  const rows = part.payTotal > 0 ? part.pay : part.get;
  // (a payment with its Swish code is tall; without a number, two lines)
  const rowH = (tr: Transfer) => (part.payTotal > 0 ? (swishNumber(v.people.find((p) => p.id === tr.to)?.phone ?? "") ? 124 : 52) : 22);
  const there = ctx.days.get(personId) ?? 0;
  const done = part.payTotal || part.getTotal ? [] : v.payments.filter((p) => p.from === personId || p.to === personId);
  const notes = [
    ...done.map((p) => (p.from === personId ? t("You paid {amount} kr to {name}.", { amount: k(p.amount), name: nameOf(p.to) }) : t("{name} paid you {amount} kr.", { amount: k(p.amount), name: nameOf(p.from) }))),
    ...(me.exempt ? [t("You pay nothing{why}, but you get back what you paid.", { why: me.note ? ` (${me.note})` : "" })] : []),
    ...(!me.exempt && period.length && there < period.length ? [t("You were there {n} of {of} days, and pay for those.", { n: there, of: period.length })] : []),
  ];
  const boxH = 50 + rows.reduce((s, tr) => s + rowH(tr), 0) + notes.length * 16 + (part.payTotal || part.getTotal ? 0 : 14);
  d.room(boxH + 10);
  d.page.drawRectangle({ x: M, y: d.y - boxH, width: W - 2 * M, height: boxH, color: tone.bg });
  d.y -= 30;
  d.write(part.payTotal > 0 ? t("You pay {amount} kr", { amount: k(part.payTotal) }) : part.getTotal > 0 ? t("You get {amount} kr back", { amount: k(part.getTotal) }) : t("You're even"), M + 16, 18, d.bold, tone.fg);
  if (!part.payTotal && !part.getTotal) {
    d.y -= 18;
    d.write(t("Nothing to pay or get back."), M + 16, 10.5, d.regular, C.muted);
  }
  for (const n of notes) {
    d.y -= 16;
    d.write(d.fit(n, W - 2 * M - 32, 10.5), M + 16, 10.5, d.regular, C.muted);
  }
  d.y -= 16;
  for (const tr of rows) {
    if (part.payTotal > 0) {
      const p = v.people.find((x) => x.id === tr.to)!;
      const number = swishNumber(p.phone);
      const top = d.y - 4;
      if (number) {
        d.qr(swishQrText({ to: number, amount: tr.amount, message: v.title }), M + 22, top, 96);
        d.y = top - 14;
        d.write(t("To {name}", { name: p.name }), M + 136, 12, d.bold);
        d.y -= 20;
        d.write(`${k(tr.amount)} kr`, M + 136, 16, d.bold, C.owing);
        d.y -= 16;
        d.write(`Swish ${formatPhone(number)}`, M + 136, 10.5, d.regular, C.muted);
        d.y -= 14;
        d.write(t("Scan the code with the Swish app."), M + 136, 10.5, d.regular, C.muted);
        d.y -= 18;
        const tap = t("On your phone: tap here to open Swish");
        d.write(tap, M + 136, 10.5, d.bold, C.link);
        const w = d.widthOf(tap, 10.5, d.bold);
        d.page.drawLine({ start: { x: M + 136, y: d.y - 2 }, end: { x: M + 136 + w, y: d.y - 2 }, thickness: 0.75, color: C.link });
        d.link(swishLink({ to: number, amount: tr.amount, message: v.title }), M + 132, d.y - 6, w + 8, 18);
        d.y = top - 124 + 4;
      } else {
        d.y -= 14;
        d.write(t("To {name}", { name: p.name }), M + 16, 12, d.bold);
        d.right(`${k(tr.amount)} kr`, W - M - 16, 12, d.bold, C.owing);
        d.y -= 16;
        d.write(d.fit(t("{name} hasn't given a Swish number. Ask how to pay.", { name: p.name }), W - 2 * M - 32, 10.5), M + 16, 10.5, d.regular, C.muted);
        d.y = top - 52 + 4;
      }
    } else {
      d.y -= 4;
      d.write(t("From {name}", { name: nameOf(tr.from) }), M + 16, 11.5);
      d.right(`${k(tr.amount)} kr`, W - M - 16, 11.5, d.bold, C.owed);
      d.y -= 18;
    }
  }
  d.y -= 26;

  // every expense, with their share of it
  const order = v.people.map((p) => p.id);
  const how = { days: t("By the day"), equal: t("Equally"), shares: t("In shares"), exact: t("Exact") };
  const col = { day: M, what: M + 64, paidBy: M + 208, how: M + 292, amount: W - M - 80, share: W - M };
  d.heading(t("All expenses"));
  const header = () => {
    d.y -= 14;
    d.write(period.length ? t("Days") : t("Day"), col.day, 9, d.bold, C.muted);
    d.write(t("What"), col.what, 9, d.bold, C.muted);
    d.write(t("Paid by"), col.paidBy, 9, d.bold, C.muted);
    d.write(t("Shared"), col.how, 9, d.bold, C.muted);
    d.right(t("Amount"), col.amount, 9, d.bold, C.muted);
    d.right(t("Your share"), col.share, 9, d.bold, C.muted);
    d.y -= 6;
    d.rule();
  };
  header();
  for (const e of v.expenses) {
    if (d.y - 18 < M + 20) {
      d.newPage();
      header();
    }
    d.y -= 16;
    const shares = sharesOf(e, order, ctx);
    const mine = shares.get(personId) ?? 0;
    const counted = shares.size > 0;
    const span = spanText(e, period, locale, { weekday: false });
    d.write(d.fit("all" in span ? t("all days") : "text" in span ? span.text : t.n(span.count, "{n} day", "{n} days"), col.what - col.day - 6, 9), col.day, 9, d.regular, counted ? C.text : C.muted);
    d.write(d.fit(e.text || t("Expense"), col.paidBy - col.what - 10, 10), col.what, 10, d.regular, counted ? C.text : C.muted);
    d.write(d.fit(nameOf(e.paidBy), col.how - col.paidBy - 8, 10), col.paidBy, 10, d.regular, counted ? C.text : C.muted);
    d.write(d.fit(how[e.mode], col.amount - col.how - 54, 9), col.how, 9, d.regular, C.muted);
    d.right(k(e.amount), col.amount, 10, d.regular, counted ? C.text : C.muted);
    d.right(mine ? k(mine) : "–", col.share, 10, mine ? d.bold : d.regular, mine ? C.text : C.muted);
    d.y -= 6;
    d.rule();
  }
  if (!v.expenses.length) {
    d.y -= 16;
    d.write(t("Nothing yet."), col.what, 10, d.regular, C.muted);
  }
  d.y -= 16;
  d.write(t("In all"), col.what, 10, d.bold);
  d.right(k(splitTotal(v)), col.amount, 10, d.bold);
  d.right(k(balances(v).find((b) => b.person.id === personId)?.share ?? 0), col.share, 10, d.bold);
  d.y -= 30;

  perPerson(d, v, t, k, { self: personId });
  d.y -= 30;
  settling(d, v, part.transfers, t, k, locale, personId);

  return d.finish(t, v.title, o.site);
}

/** first names, where they tell people apart (else the whole name) */
function shortNames(people: SplitPerson[]) {
  const first = (n: string) => n.split(" ")[0] || n;
  const count = new Map<string, number>();
  for (const p of people) count.set(first(p.name), (count.get(first(p.name)) ?? 0) + 1);
  return new Map(people.map((p) => [p.id, count.get(first(p.name))! > 1 ? p.name : first(p.name)]));
}

/**
 * The whole calculation, for whoever runs the split: what it all came to, everyone's balance (with what
 * they've already paid each other), who pays whom, and then each one's share of each expense: a column a
 * person, who paid it shaded, and the sums under it, with how each way of sharing works. Its pages lie down
 * when the people don't fit standing (and more people than fit lying down go on to more pages).
 */
export async function wholePdf(v: SplitView, o: LetterOptions): Promise<Uint8Array> {
  const { t } = o;
  const locale = t.locale ?? "en-GB";
  const k = money(locale);
  const period = periodDays(v.firstDay, v.lastDay);
  const ctx = ctxOf(v);
  const order = v.people.map((p) => p.id);
  const transfers = settle(v);
  const bs = new Map(balances(v).map((b) => [b.person.id, b]));
  const short = shortNames(v.people);

  const d = await Sheet.open(v, `${v.title}: ${t("The whole calculation")}`, o.site);
  d.head(v, t("The whole calculation"), t("Printed {date} by {name}", { date: dayText(today(o.now ?? new Date()), locale, { year: true, weekday: false }), name: o.by }), locale);

  // what it comes to
  const figures: [string, string][] = [
    [t("In all"), `${k(splitTotal(v))} kr`],
    [t("People"), String(v.people.length)],
    [t("Expenses"), String(v.expenses.length)],
    ...(period.length ? [[t("Days"), String(period.length)] as [string, string]] : []),
    [t("Still to pay"), `${k(transfers.reduce((s, x) => s + x.amount, 0))} kr`],
  ];
  const boxH = 58;
  d.page.drawRectangle({ x: M, y: d.y - boxH, width: W - 2 * M, height: boxH, color: C.paper });
  // (the sums in kr get twice the room of the counts)
  const weight = (value: string) => (value.endsWith(" kr") ? 2 : 1);
  const unit = (W - 2 * M - 32) / figures.reduce((s, [, value]) => s + weight(value), 0);
  const top = d.y;
  let fx = M + 16;
  for (const [label, value] of figures) {
    const fw = unit * weight(value);
    d.y = top - 22;
    d.write(d.fit(label, fw - 10, 9, d.bold), fx, 9, d.bold, C.muted);
    d.y = top - 44;
    d.write(d.fit(value, fw - 10, 16, d.bold), fx, 16, d.bold);
    fx += fw;
  }
  d.y = top - boxH - 30;

  perPerson(d, v, t, k, { settled: v.payments.length > 0 });
  d.y -= 30;
  settling(d, v, transfers, t, k, locale);

  // each one's share of each expense: the expense, what it cost, then a column a person
  // (lying down, the columns go nearer the page's edge)
  const whatW = 124;
  const amountW = 52;
  const gap = 8;
  const x0 = M + whatW + amountW + gap;
  const edge = (wide: boolean) => (wide ? 30 : M);
  const fits = (wide: boolean) => Math.max(1, Math.floor(((wide ? H : W) - edge(wide) - x0) / 30));
  const wide = v.people.length > fits(false);
  const groups = Math.ceil(v.people.length / fits(wide));
  const per = Math.ceil(v.people.length / groups);
  const how = { days: ` · ${t("by the day")}`, shares: ` · ${t("in shares")}`, exact: ` · ${t("exact amounts")}`, equal: "" };
  // (the names up at a slant, so the columns can be narrow)
  const names = 8;
  const longest = Math.min(72, Math.max(0, ...v.people.map((p) => d.widthOf(p.name, names))));
  const headH = longest * Math.sin(Math.PI / 3) + 12;

  for (let g = 0; g < groups; g++) {
    const people = v.people.slice(g * per, (g + 1) * per);
    if (wide || g > 0 || d.y - (headH + 120) < M + 20) d.newPage(wide);
    else d.y -= 30;
    const colW = Math.min(64, (d.w - edge(wide) - x0) / people.length);
    const end = x0 + colW * people.length;
    const cx = (i: number) => x0 + colW * i;
    /** a number in a column: on the right, smaller when it doesn't fit */
    const cell = (s: string, i: number, font: PDFFont, color: RGB, size = 7.5) => {
      const fitted = Math.min(size, (colW - 3.5) / Math.max(1, d.widthOf(s, 1, font)));
      d.right(s, cx(i) + colW - 2, fitted, font, color);
    };
    /** every other column a shade darker, to follow one down */
    const bands = (bottom: number, h: number) =>
      people.forEach((_, i) => {
        if (i % 2) d.page.drawRectangle({ x: cx(i), y: bottom, width: colW, height: h, color: C.paper, opacity: 0.7 });
      });

    const header = () => {
      d.y -= headH;
      people.forEach((p, i) => {
        d.page.drawText(d.fit(p.name, 72, names), { x: cx(i) + colW / 2 + names * 0.3, y: d.y + 2, size: names, font: d.regular, color: C.text, rotate: degrees(60) });
      });
      d.write(t("Expense"), M, 9, d.bold, C.muted);
      d.right(t("Amount"), M + whatW + amountW, 9, d.bold, C.muted);
      d.y -= 6;
      d.rule(C.line, 0.75, end);
      if (period.length) {
        d.y -= 12;
        bands(d.y - 4, 12);
        d.write(t("Days there"), M, 8, d.regular, C.muted);
        people.forEach((p, i) => {
          const n = ctx.days.get(p.id) ?? 0;
          cell(p.exempt ? "–" : String(n), i, d.regular, !p.exempt && n < period.length ? C.text : C.muted);
        });
        d.y -= 4;
        d.rule(C.line, 0.75, end);
      }
    };

    // the heading, and beside it what the numbers are and what the shading is
    const title = groups > 1 ? `${t("How each expense is shared")} (${g + 1}/${groups})` : t("How each expense is shared");
    const explain = t("Each one's share of each expense, in kr.");
    d.room(60);
    d.write(title, M, 13, d.bold);
    let lx = M + d.widthOf(title, 13, d.bold) + 16;
    d.write(explain, lx, 9, d.regular, C.muted);
    lx += d.widthOf(explain, 9) + 12;
    d.page.drawRectangle({ x: lx, y: d.y - 1.5, width: 9, height: 9, color: C.owedSoft, borderColor: C.owed, borderWidth: 0.5 });
    d.write(t("who paid it"), lx + 13, 9, d.regular, C.muted);
    d.y -= 10;
    header();

    const rowH = 20;
    for (const e of v.expenses) {
      if (d.y - rowH < M + 20) {
        d.newPage();
        header();
      }
      const top = d.y;
      const bottom = top - rowH;
      bands(bottom, rowH);
      const payer = people.findIndex((p) => p.id === e.paidBy);
      if (payer >= 0) d.page.drawRectangle({ x: cx(payer), y: bottom, width: colW, height: rowH, color: C.owedSoft });
      const shares = sharesOf(e, order, ctx);
      const counted = shares.size > 0;
      const span = spanText(e, period, locale, { weekday: false });
      const when = "all" in span ? t("all days") : "text" in span ? span.text : t.n(span.count, "{n} day", "{n} days");
      d.y = top - 9;
      d.write(d.fit(e.text || t("Expense"), whatW - 8, 8.5), M, 8.5, d.regular, counted ? C.text : C.muted);
      d.right(k(e.amount), M + whatW + amountW, 8.5, d.regular, counted ? C.text : C.muted);
      d.y = top - 16.5;
      d.write(d.fit(`${when} · ${t("{name} paid", { name: short.get(e.paidBy) ?? "?" })}${counted ? how[e.mode] : ` · ${t("isn't counted")}`}`, whatW - 8, 6.5), M, 6.5, d.regular, C.muted);
      d.y = top - 12.5;
      people.forEach((p, i) => {
        const n = shares.get(p.id);
        if (n) cell(k(n), i, d.regular, C.text);
        else cell("–", i, d.regular, C.line);
      });
      d.y = bottom;
      d.rule(C.line, 0.75, end);
    }
    if (!v.expenses.length) {
      d.y -= 16;
      d.write(t("Nothing yet."), M, 10, d.regular, C.muted);
      d.y -= 6;
    }

    // the sums: their part (the column's), what they paid, what they've paid each other, and what it comes to
    const sums: { label: string; total: string; of: (id: number) => number; strong?: boolean; signed?: boolean }[] = [
      { label: t("Their part"), total: k(splitTotal(v)), of: (id) => bs.get(id)?.share ?? 0, strong: true },
      { label: t("Paid"), total: k(splitTotal(v)), of: (id) => bs.get(id)?.paid ?? 0 },
      ...(v.payments.length ? [{ label: t("Already paid"), total: "", of: (id: number) => bs.get(id)?.settled ?? 0, signed: true }] : []),
      { label: t("Balance"), total: "", of: (id) => bs.get(id)?.net ?? 0, strong: true, signed: true },
    ];
    if (d.y - sums.length * 16 < M + 20) {
      d.newPage();
      header();
    }
    d.rule(C.muted, 1, end);
    for (const r of sums) {
      const top = d.y;
      bands(top - 16, 16);
      d.y = top - 11.5;
      d.write(r.label, M, 8.5, r.strong ? d.bold : d.regular);
      if (r.total) d.right(r.total, M + whatW + amountW, 8.5, r.strong ? d.bold : d.regular);
      people.forEach((p, i) => {
        const n = r.of(p.id);
        const color = n === 0 ? C.muted : !r.signed ? C.text : n > 0 ? C.owed : C.owing;
        cell(`${r.signed && n > 0 ? "+" : ""}${k(n)}`, i, r.strong ? d.bold : d.regular, color);
      });
      d.y = top - 16;
      d.rule(C.line, 0.75, end);
    }
  }

  // how it's worked out
  const exempt = v.people.filter((p) => p.exempt).map((p) => p.name);
  const modes = new Set(v.expenses.map((e) => e.mode));
  const notes = [
    v.payments.length ? t("Balance = paid − their part + already paid. Plus: gets money back; minus: pays.") : t("Balance = paid − their part. Plus: gets money back; minus: pays."),
    ...(modes.has("days") ? [t("By the day: shared by how many of the days each one was there.")] : []),
    ...(modes.has("shares") ? [t("In shares: by the shares given; two shares pay twice as much as one.")] : []),
    ...(modes.has("exact") ? [t("Exact amounts: as written, and anything left over shared equally.")] : []),
    ...(exempt.length ? [t("Pays nothing, but gets back what they paid: {names}.", { names: exempt.join(", ") })] : []),
  ];
  // (in two columns on a page lying down; they may go nearer the footer than the tables do)
  const cols = d.w > d.h && notes.length > 1 ? 2 : 1;
  const colW = (d.w - 2 * M) / cols;
  const split = Math.ceil(notes.length / cols);
  const lines = [notes.slice(0, split), notes.slice(split)].slice(0, cols).map((c) => c.flatMap((n) => d.wrap(n, colW - 16, 8.5)));
  const need = 10 + 11 * Math.max(...lines.map((c) => c.length));
  if (d.y - need < 44) d.newPage();
  d.y -= 10;
  const from = d.y;
  lines.forEach((c, i) => {
    d.y = from;
    for (const l of c) {
      d.y -= 11;
      d.write(l, M + i * colW, 8.5, d.regular, C.muted);
    }
  });

  return d.finish(t, v.title, t("The whole calculation"), o.site);
}
