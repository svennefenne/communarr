import { getUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { photoFileName, photoFor, photoJpeg } from "@/lib/photos";
import { requestT } from "@/lib/t";

export const dynamic = "force-dynamic";

/** GET /api/photos/<id>: the photo, whole, as a JPEG to download ("Summer 2017 012.jpg") */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getUser();
  const t = await requestT();
  if (!user) return new Response(t("Log in first."), { status: 401 });
  const f = photoFor(user, Number((await params).id));
  if (!f) return new Response(t("Not found"), { status: 404 });
  // (its number in the album, in the album's order)
  const ids = (db().prepare("select id from photos where album_id = ? order by taken_at is null, taken_at, created_at, id").all(f.a.id) as { id: number }[]).map((r) => r.id);
  const body = await photoJpeg(f.p);
  const name = photoFileName(f.a.title, ids.indexOf(f.p.id) + 1, ids.length);
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Length": String(body.length),
      "Content-Disposition": `attachment; filename="${name.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
