import { getUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { addPhoto } from "@/lib/photos";
import { UserError } from "@/lib/errors";
import { requestT } from "@/lib/t";

export const dynamic = "force-dynamic";

// a few at once per member: a phone sending a whole week's photos queues them (the page sends three at a time)
const g = globalThis as typeof globalThis & { __hdPhotos?: Map<number, number> };
const busy = (g.__hdPhotos ??= new Map());

/** POST /api/photos (multipart: file, album) → the photo, as the album shows it */
export async function POST(req: Request) {
  const user = await getUser();
  const t = await requestT();
  if (!user) return Response.json({ error: t("Log in first.") }, { status: 401 });
  if ((busy.get(user.id) ?? 0) >= 4) return Response.json({ error: t("Hold on, still working on your last pictures.") }, { status: 429 });
  busy.set(user.id, (busy.get(user.id) ?? 0) + 1);
  try {
    const fd = await req.formData().catch(() => null);
    const file = fd?.get("file");
    const album = Number(fd?.get("album"));
    if (!(file instanceof File) || !album) return Response.json({ error: t("No file.") }, { status: 400 });
    const max = getSettings().maxUploadMb * 1024 * 1024;
    if (file.size > max) return Response.json({ error: t("That picture is too big ({n} MB at most).", { n: getSettings().maxUploadMb }) }, { status: 413 });
    return Response.json(await addPhoto(user, album, Buffer.from(await file.arrayBuffer()), file.name));
  } catch (e) {
    if (!(e instanceof UserError)) console.error(e);
    return Response.json({ error: e instanceof UserError ? e.translated(t) : t("That picture couldn't be read.") }, { status: 400 });
  } finally {
    busy.set(user.id, Math.max(0, (busy.get(user.id) ?? 1) - 1));
  }
}
