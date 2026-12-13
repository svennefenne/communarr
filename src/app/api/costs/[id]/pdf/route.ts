import { getUser, userForLinkKey } from "@/lib/auth";
import { calculationPdf, CostError, letterPdf } from "@/lib/costs";
import { requestT } from "@/lib/t";

export const dynamic = "force-dynamic";

/**
 * GET /api/costs/<split>/pdf?person=<id>: someone's summary as the PDF that's mailed. For the person
 * themself, and for whoever runs the split (to look at before it goes). Without ?person: the whole
 * calculation, for whoever runs it. ?download makes it a file; ?key (SplitView.pdfKey) lets it open
 * without the log-in cookie.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const url = new URL(req.url);
  // (or a key in the link: the apps open it in the system's browser, without the log-in cookie)
  const user = (await getUser()) ?? userForLinkKey(url.searchParams.get("key"), url.pathname);
  const t = await requestT();
  if (!user) return new Response(url.searchParams.has("key") ? t("The link has run out: open the page again and use the link there.") : t("Log in first."), { status: 401 });
  try {
    const id = Number((await params).id);
    const person = url.searchParams.get("person");
    const { file, bytes } = person === null ? await calculationPdf(user, id) : await letterPdf(user, id, Number(person));
    const how = url.searchParams.has("download") ? "attachment" : "inline";
    return new Response(Buffer.from(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${how}; filename="${file.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "")}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    if (e instanceof CostError) return new Response(t("Not found"), { status: 404 });
    throw e;
  }
}
