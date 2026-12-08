import { getUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { groupRow } from "@/lib/groups";
import { albumRow, canSeePhotos, photoFileName, photoJpeg, type PhotoRow } from "@/lib/photos";
import { zipStream } from "@/lib/zip";
import { requestT } from "@/lib/t";

export const dynamic = "force-dynamic";

/** GET /api/albums/<id>: the whole album as a ZIP of JPEGs ("Summer 2017.zip"), made as it downloads */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getUser();
  const t = await requestT();
  if (!user) return new Response(t("Log in first."), { status: 401 });
  const a = albumRow(Number((await params).id));
  const g = a ? groupRow(a.group_id) : null;
  if (!a || !g || !canSeePhotos(user, g)) return new Response(t("Not found"), { status: 404 });
  const rows = db().prepare("select * from photos where album_id = ? order by taken_at is null, taken_at, created_at, id").all(a.id) as PhotoRow[];
  if (!rows.length) return new Response(t("Not found"), { status: 404 });
  async function* files() {
    let n = 0;
    for (const p of rows) {
      n++;
      try {
        yield { name: photoFileName(a!.title, n, rows.length), data: await photoJpeg(p), at: p.taken_at ?? p.created_at };
      } catch {
        // (a photo whose file is gone: left out)
      }
    }
  }
  const name = `${photoFileName(a.title, 0, 1).replace(/ 00\.jpg$/, "")}.zip`;
  return new Response(zipStream(files()), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${name.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
