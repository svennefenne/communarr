import "server-only";
import { PDFDocument, PDFString, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";
import sharp from "sharp";
import { encode } from "uqr";
import { mediaFile } from "./uploads";
import type { T } from "./i18n";
import { balances, ctxOf, dayText, formatPhone, kr, periodDays, rangeText, settle, sharesOf, spanText, splitDays, splitTotal, swishLink, swishNumber, swishQrText, type SplitView, type Transfer } from "./costMath";

/**
 * What each person in a split gets when it's sent out (as in Noterat): a PDF with everything, their part
 * first (with a Swish QR code for each payment, and a link to tap for someone reading on their phone),
 * then every expense with their share of it, everyone's balance (with the days they were there, or that
 * they pay nothing), and who pays whom. The split's message comes first, and its picture is behind every
 * page. The same PDF is mailed, downloaded and previewed. A4, pdf-lib's Helvetica (Latin-1: å, ä, ö, é;
 * anything else becomes "?", and emoji go), in the reader's language.
 */

export interface LetterOptions {
  t: T;
  /** who sent it */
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

/** a file name for someone's PDF: "midsommar-2026-anna.pdf" */
export function letterFile(v: SplitView, personId: number) {
  const slug = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40);
  const who = v.people.find((p) => p.id === personId)?.name ?? "";
  return `${[slug(v.title), slug(who)].filter(Boolean).join("-") || "split"}.pdf`;
}

/** What Helvetica (WinAnsi) can write: Latin-1 and a few more. Emoji go; anything else is "?". */
const latin1 = (s: string) =>
  s
    .replace(/[  ]/g, " ")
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

export async function costPdf(v: SplitView, personId: number, o: LetterOptions): Promise<Uint8Array> {
  const { t } = o;
  const locale = t.locale ?? "en-GB";
  const k = (n: number) => `${n < 0 ? "-" : ""}${kr(Math.abs(n), locale)}`;
  const me = v.people.find((p) => p.id === personId)!;
  const part = personPart(v, personId);
  const now = o.now ?? new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const period = periodDays(v.firstDay, v.lastDay);
  const ctx = ctxOf(v);
  const nameOf = (id: number) => v.people.find((p) => p.id === id)?.name ?? "?";

  const pdf = await PDFDocument.create();
  pdf.setTitle(latin1(`${v.title}: ${t("Summary for {name}", { name: me.name })}`));
  pdf.setCreator(latin1(o.site));
  pdf.setProducer(latin1(o.site));
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const back = await backdrop(pdf, v.background);

  // (the picture first, so everything is on top of it: all of it, in the middle of the page, as much of it as they chose)
  const addPage = () => {
    const p = pdf.addPage([W, H]);
    if (back) {
      const s = Math.min(W / back.width, H / back.height);
      p.drawImage(back, { x: (W - back.width * s) / 2, y: (H - back.height * s) / 2, width: back.width * s, height: back.height * s, opacity: v.backgroundOpacity / 100 });
    }
    return p;
  };
  let page: PDFPage = addPage();
  let y = H - M;
  const newPage = () => {
    page = addPage();
    y = H - M;
  };
  const room = (h: number) => {
    if (y - h < M + 20) newPage();
  };
  const write = (s: string, x: number, size: number, font: PDFFont = regular, color: RGB = C.text) => page.drawText(latin1(s), { x, y, size, font, color });
  const widthOf = (s: string, size: number, font: PDFFont = regular) => font.widthOfTextAtSize(latin1(s), size);
  const right = (s: string, xRight: number, size: number, font: PDFFont = regular, color: RGB = C.text) => write(s, xRight - widthOf(s, size, font), size, font, color);
  /** cut to fit a column */
  const fit = (s: string, max: number, size: number, font: PDFFont = regular) => {
    const whole = latin1(s);
    let out = whole;
    while (out.length > 1 && font.widthOfTextAtSize(`${out}…`, size) > max) out = out.slice(0, -1);
    return out === whole && font.widthOfTextAtSize(whole, size) <= max ? whole : `${out.trimEnd()}…`;
  };
  /** text in lines that fit `max` (its own line breaks kept; a word too long for a line is cut) */
  const wrap = (s: string, max: number, size: number) =>
    s.split("\n").flatMap((para) => {
      const out: string[] = [];
      let line = "";
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const next = line ? `${line} ${word}` : word;
        if (widthOf(next, size) <= max) line = next;
        else {
          if (line) out.push(line);
          line = widthOf(word, size) <= max ? word : fit(word, max, size);
        }
      }
      return [...out, line];
    });
  const rule = (color: RGB = C.line, thickness = 0.75) => page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness, color });
  const link = (url: string, x: number, yBottom: number, w: number, h: number) => {
    const annot = pdf.context.register(
      pdf.context.obj({ Type: "Annot", Subtype: "Link", Rect: [x, yBottom, x + w, yBottom + h], Border: [0, 0, 0], A: { Type: "Action", S: "URI", URI: PDFString.of(url) } }),
    );
    page.node.addAnnot(annot);
  };
  const qr = (text: string, x: number, yTop: number, size: number) => {
    const code = encode(text, { ecc: "M", border: 0 });
    const cell = size / code.size;
    page.drawRectangle({ x: x - 6, y: yTop - size - 6, width: size + 12, height: size + 12, color: C.white });
    code.data.forEach((row, r) =>
      row.forEach((on, c) => {
        if (on) page.drawRectangle({ x: x + c * cell, y: yTop - (r + 1) * cell, width: cell + 0.02, height: cell + 0.02, color: C.text });
      }),
    );
  };

  // the stripes, and the head
  STRIPES.forEach((color, i) => page.drawRectangle({ x: (W / 6) * i, y: H - 6, width: W / 6 + 0.5, height: 6, color }));
  y -= 24;
  write(fit(v.title, W - 2 * M, 24, bold), M, 24, bold);
  y -= 20;
  const days = splitDays(v);
  write([t("Summary for {name}", { name: me.name }), rangeText(v.firstDay ?? days.from, v.lastDay ?? days.to, locale)].filter(Boolean).join("  •  "), M, 11, regular, C.muted);
  y -= 14;
  write(t("Sent {date} by {name}", { date: dayText(today, locale, { year: true, weekday: false }), name: o.by }), M, 9, regular, C.muted);
  y -= 22;

  // the message to everyone, with an amber edge
  if (v.message) {
    const lines = wrap(v.message, W - 2 * M - 16, 11);
    const top = y;
    for (const l of lines) {
      y -= 15;
      if (l) write(l, M + 14, 11);
    }
    page.drawRectangle({ x: M, y: y - 5, width: 2.5, height: top - y + 1, color: STRIPES[1] });
    y -= 26;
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
  room(boxH + 10);
  page.drawRectangle({ x: M, y: y - boxH, width: W - 2 * M, height: boxH, color: tone.bg });
  y -= 30;
  write(part.payTotal > 0 ? t("You pay {amount} kr", { amount: k(part.payTotal) }) : part.getTotal > 0 ? t("You get {amount} kr back", { amount: k(part.getTotal) }) : t("You're even"), M + 16, 18, bold, tone.fg);
  if (!part.payTotal && !part.getTotal) {
    y -= 18;
    write(t("Nothing to pay or get back."), M + 16, 10.5, regular, C.muted);
  }
  for (const n of notes) {
    y -= 16;
    write(fit(n, W - 2 * M - 32, 10.5), M + 16, 10.5, regular, C.muted);
  }
  y -= 16;
  for (const tr of rows) {
    if (part.payTotal > 0) {
      const p = v.people.find((x) => x.id === tr.to)!;
      const number = swishNumber(p.phone);
      const top = y - 4;
      if (number) {
        qr(swishQrText({ to: number, amount: tr.amount, message: v.title }), M + 22, top, 96);
        y = top - 14;
        write(t("To {name}", { name: p.name }), M + 136, 12, bold);
        y -= 20;
        write(`${k(tr.amount)} kr`, M + 136, 16, bold, C.owing);
        y -= 16;
        write(`Swish ${formatPhone(number)}`, M + 136, 10.5, regular, C.muted);
        y -= 14;
        write(t("Scan the code with the Swish app."), M + 136, 10.5, regular, C.muted);
        y -= 18;
        const tap = t("On your phone: tap here to open Swish");
        write(tap, M + 136, 10.5, bold, C.link);
        const w = widthOf(tap, 10.5, bold);
        page.drawLine({ start: { x: M + 136, y: y - 2 }, end: { x: M + 136 + w, y: y - 2 }, thickness: 0.75, color: C.link });
        link(swishLink({ to: number, amount: tr.amount, message: v.title }), M + 132, y - 6, w + 8, 18);
        y = top - 124 + 4;
      } else {
        y -= 14;
        write(t("To {name}", { name: p.name }), M + 16, 12, bold);
        right(`${k(tr.amount)} kr`, W - M - 16, 12, bold, C.owing);
        y -= 16;
        write(fit(t("{name} hasn't given a Swish number. Ask how to pay.", { name: p.name }), W - 2 * M - 32, 10.5), M + 16, 10.5, regular, C.muted);
        y = top - 52 + 4;
      }
    } else {
      y -= 4;
      write(t("From {name}", { name: nameOf(tr.from) }), M + 16, 11.5);
      right(`${k(tr.amount)} kr`, W - M - 16, 11.5, bold, C.owed);
      y -= 18;
    }
  }
  y -= 26;

  const heading = (s: string) => {
    room(60);
    write(s, M, 13, bold);
    y -= 10;
  };

  // every expense, with their share of it
  const order = v.people.map((p) => p.id);
  const how = { days: t("By the day"), equal: t("Equally"), shares: t("In shares"), exact: t("Exact") };
  const col = { day: M, what: M + 64, paidBy: M + 208, how: M + 292, amount: W - M - 80, share: W - M };
  heading(t("All expenses"));
  const header = () => {
    y -= 14;
    write(period.length ? t("Days") : t("Day"), col.day, 9, bold, C.muted);
    write(t("What"), col.what, 9, bold, C.muted);
    write(t("Paid by"), col.paidBy, 9, bold, C.muted);
    write(t("Shared"), col.how, 9, bold, C.muted);
    right(t("Amount"), col.amount, 9, bold, C.muted);
    right(t("Your share"), col.share, 9, bold, C.muted);
    y -= 6;
    rule();
  };
  header();
  for (const e of v.expenses) {
    if (y - 18 < M + 20) {
      newPage();
      header();
    }
    y -= 16;
    const shares = sharesOf(e, order, ctx);
    const mine = shares.get(personId) ?? 0;
    const counted = shares.size > 0;
    const span = spanText(e, period, locale, { weekday: false });
    write(fit("all" in span ? t("all days") : "text" in span ? span.text : t.n(span.count, "{n} day", "{n} days"), col.what - col.day - 6, 9), col.day, 9, regular, counted ? C.text : C.muted);
    write(fit(e.text || t("Expense"), col.paidBy - col.what - 10, 10), col.what, 10, regular, counted ? C.text : C.muted);
    write(fit(nameOf(e.paidBy), col.how - col.paidBy - 8, 10), col.paidBy, 10, regular, counted ? C.text : C.muted);
    write(fit(how[e.mode], col.amount - col.how - 54, 9), col.how, 9, regular, C.muted);
    right(k(e.amount), col.amount, 10, regular, counted ? C.text : C.muted);
    right(mine ? k(mine) : "–", col.share, 10, mine ? bold : regular, mine ? C.text : C.muted);
    y -= 6;
    rule();
  }
  if (!v.expenses.length) {
    y -= 16;
    write(t("Nothing yet."), col.what, 10, regular, C.muted);
  }
  y -= 16;
  const bs = balances(v);
  write(t("In all"), col.what, 10, bold);
  right(k(splitTotal(v)), col.amount, 10, bold);
  right(k(bs.find((b) => b.person.id === personId)?.share ?? 0), col.share, 10, bold);
  y -= 30;

  // everyone
  heading(t("Per person"));
  y -= 14;
  const pc = { name: M, days: M + 220, paid: M + 330, share: M + 410, balance: W - M };
  write(t("Person"), pc.name, 9, bold, C.muted);
  if (period.length) write(t("Days"), pc.days, 9, bold, C.muted);
  right(t("Paid"), pc.paid, 9, bold, C.muted);
  right(t("Their part"), pc.share, 9, bold, C.muted);
  right(t("Balance"), pc.balance, 9, bold, C.muted);
  y -= 6;
  rule();
  for (const b of bs) {
    room(24);
    y -= 16;
    const p = b.person;
    const self = p.id === personId;
    write(fit(p.name, (period.length ? pc.days : pc.paid - 80) - pc.name - 12, 10.5, self ? bold : regular), pc.name, 10.5, self ? bold : regular);
    if (p.exempt) write(t("pays nothing"), period.length ? pc.days : pc.paid - 150, 9, regular, C.muted);
    else if (period.length) write(t("{n} of {of}", { n: ctx.days.get(p.id) ?? 0, of: period.length }), pc.days, 10, regular, (ctx.days.get(p.id) ?? 0) < period.length ? C.text : C.muted);
    right(k(b.paid), pc.paid, 10.5);
    right(k(b.share), pc.share, 10.5);
    right(`${b.net > 0 ? "+" : ""}${k(b.net)}`, pc.balance, 10.5, bold, b.net > 0 ? C.owed : b.net < 0 ? C.owing : C.muted);
    y -= 6;
    rule();
  }
  y -= 30;

  // who pays whom: kept on one page when it fits on one
  const rowsHigh = 26 + 22 * Math.max(1, part.transfers.length);
  if (rowsHigh < H - 2 * M - 80) room(rowsHigh + 40);
  heading(t("Settling up"));
  if (part.transfers.length === 0) {
    y -= 16;
    write(v.expenses.length ? t("Nobody needs to pay anything.") : t("Nothing yet."), M, 10.5, regular, C.muted);
  }
  const tc = { from: M, to: M + 200, day: M + 400, amount: W - M };
  const pairs = (list: { from: number; to: number; amount: number; day?: string }[], quiet: boolean) => {
    y -= 14;
    write(t("Pays"), tc.from, 9, bold, C.muted);
    write(t("To"), tc.to, 9, bold, C.muted);
    right(t("Amount"), tc.amount, 9, bold, C.muted);
    y -= 6;
    rule();
    for (const tr of list) {
      room(24);
      y -= 16;
      const mine = !quiet && (tr.from === personId || tr.to === personId);
      const font = mine ? bold : regular;
      const color = quiet ? C.muted : C.text;
      write(fit(nameOf(tr.from), tc.to - tc.from - 12, 10.5, font), tc.from, 10.5, font, color);
      write(fit(nameOf(tr.to), tc.day - tc.to - 12, 10.5, font), tc.to, 10.5, font, color);
      if (tr.day) write(dayText(tr.day, locale, { weekday: false }), tc.day, 10.5, regular, C.muted);
      right(`${k(tr.amount)} kr`, tc.amount, 10.5, font, color);
      y -= 6;
      rule();
    }
  };
  if (part.transfers.length) pairs(part.transfers, false);
  if (v.payments.length) {
    y -= 30;
    heading(t("Already paid"));
    pairs(v.payments, true);
  }

  // the footer, on every page
  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    const text = [v.title, o.site, ...(pages.length > 1 ? [t("Page {n} of {of}", { n: i + 1, of: pages.length })] : [])].join("  •  ");
    p.drawText(latin1(text), { x: M, y: 28, size: 8, font: regular, color: C.muted });
  });
  return pdf.save();
}
