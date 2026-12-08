import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { sectionFor, sectionHead } from "@/lib/sections";
import { SectionHead } from "@/components/sections/SectionHead";

export const dynamic = "force-dynamic";

export default async function SectionPages({ params, children }: { params: Promise<{ section: string }>; children: React.ReactNode }) {
  const u = await requireUser();
  const g = sectionFor(u, (await params).section);
  if (!g) notFound();
  return (
    <div className="page sec-page">
      <SectionHead s={sectionHead(u, g)} />
      {children}
    </div>
  );
}
