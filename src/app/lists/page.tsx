import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

/** Lists are on the polls page now (beside the polls, or alone when polls are off): its tab there. */
export default async function ListsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requireUser();
  if (!getSettings().features.lists) notFound();
  const { tab } = await searchParams;
  redirect(`/polls?${tab === "todo" || tab === "mine" ? `tab=${tab}&` : ""}kind=lists`);
}
