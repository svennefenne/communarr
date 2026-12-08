import Link from "next/link";
import { ChevronLeft, ChevronRight, MessagesSquare, Plus } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { sectionFor, sectionParts } from "@/lib/sections";
import { categories, PAGE_SIZE, threads } from "@/lib/forum";
import { getSettings } from "@/lib/settings";
import { requestT } from "@/lib/t";
import { ThreadList } from "@/components/forum/ThreadList";
import { Empty } from "@/components/ui/ui";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ section: string }> }) {
  const u = await requireUser();
  const g = sectionFor(u, (await params).section);
  return { title: `${(await requestT())("Forum")}${g ? ` · ${g.name}` : ""}` };
}

/**
 * The section's forum: the threads in its categories (the group's own, and any linked to it), as they
 * are in the forum; a thread opens there.
 */
export default async function SectionForum({ params, searchParams }: { params: Promise<{ section: string }>; searchParams: Promise<{ cat?: string; page?: string }> }) {
  const u = await requireUser();
  const t = await requestT();
  // (the layout says 404 too, but a page runs beside it)
  const g = sectionFor(u, (await params).section);
  if (!g) notFound();
  if (!getSettings().features.forum) notFound();
  const sp = await searchParams;
  const base = `/${g.section}/forum`;
  const mine = sectionParts(u, g).categories.map((c) => c.id);
  const cats = categories(u).filter((c) => mine.includes(c.id));
  const cat = cats.find((c) => c.id === Number(sp.cat)) ?? null;
  const page = Math.max(1, Number(sp.page) || 1);
  const { list, total } = threads(u, cat ? { categoryId: cat.id, page } : { categoryIds: mine, page });
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const link = (o: { cat?: number | null; page?: number }) => {
    const c = o.cat === undefined ? cat?.id : o.cat;
    const q = [c ? `cat=${c}` : "", (o.page ?? 1) > 1 ? `page=${o.page}` : ""].filter(Boolean).join("&");
    return q ? `${base}?${q}` : base;
  };
  const startIn = cat ?? cats.find((c) => !c.locked || u.isMod);
  if (!cats.length)
    return (
      <div className="panel">
        <Empty icon={<MessagesSquare size={24} />} title={t("No forum here yet")} />
      </div>
    );
  return (
    <>
      <div className="row between wrap sec-bar">
        {cats.length > 1 ? (
          <div className="pills">
            <Link href={link({ cat: null })} className={`pill ${!cat ? "active" : ""}`}>
              {t("Everything")}
            </Link>
            {cats.map((c) => (
              <Link key={c.id} href={link({ cat: c.id })} className={`pill ${cat?.id === c.id ? "active" : ""}`}>
                <span className="cat-dot" style={{ background: c.color }} /> {c.name}
              </Link>
            ))}
          </div>
        ) : (
          <Link href={`/forum/${cats[0].slug}`} className="small muted">
            {t("Forum")} · {cats[0].name}
          </Link>
        )}
        {startIn && (!startIn.locked || u.isMod) ? (
          <Link href={`/forum/new?cat=${startIn.id}`} className="btn btn-primary">
            <Plus size={16} /> {t("New thread")}
          </Link>
        ) : null}
      </div>
      {list.length ? (
        <ThreadList threads={list} showCategory={cats.length > 1 && !cat} />
      ) : (
        <div className="panel">
          <Empty icon={<MessagesSquare size={24} />} title={t("No threads here yet")}>
            {startIn ? (
              <Link href={`/forum/new?cat=${startIn.id}`} className="link">
                {t("Start the first one")}
              </Link>
            ) : null}
          </Empty>
        </div>
      )}
      {pages > 1 ? (
        <nav className="pager" aria-label={t("Pages")}>
          {page > 1 ? (
            <Link href={link({ page: page - 1 })} className="btn btn-sm">
              <ChevronLeft size={15} /> {t("Newer")}
            </Link>
          ) : (
            <span />
          )}
          <span className="small muted">{t("Page {page} of {pages}", { page, pages })}</span>
          {page < pages ? (
            <Link href={link({ page: page + 1 })} className="btn btn-sm">
              {t("Older")} <ChevronRight size={15} />
            </Link>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </>
  );
}
