import { getUser } from "@/lib/auth";
import { CostError, letterPdf } from "@/lib/costs";
import { requestT } from "@/lib/t";

export const dynamic = "force-dynamic";

/**
 * GET /api/costs/<split>/pdf?person=<id>: someone's summary as the PDF that's mailed. For the person
 * themself, and for whoever runs the split (to look at before it goes). ?download makes it a file.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getUser();
  const t = await requestT();
  if (!user) return new Response(t("Log in first."), { status: 401 });
  const url = new URL(req.url);
  try {
    const { file, bytes } = await letterPdf(user, Number((await params).id), Number(url.searchParams.get("person")));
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
