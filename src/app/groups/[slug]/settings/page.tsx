import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { canManageGroup, groupInfo, groupRole, groupRow } from "@/lib/groups";
import { GroupForm } from "@/components/groups/GroupForm";
import { DeleteGroup } from "@/components/groups/DeleteGroup";
import { GroupColumns } from "@/components/groups/GroupColumns";
import { SectionSettings } from "@/components/sections/SectionSettings";
import { linkChoices, sectionLinks } from "@/lib/sections";

export const dynamic = "force-dynamic";

export default async function GroupSettings({ params }: { params: Promise<{ slug: string }> }) {
  const u = await requireUser();
  const row = groupRow(decodeURIComponent((await params).slug));
  if (!row) return null;
  if (!canManageGroup(u, row)) redirect(`/groups/${row.slug}`);
  return (
    <GroupColumns u={u} g={row}>
      <div className="panel panel-pad">
        <GroupForm group={groupInfo(u, row)} />
      </div>
      {/* (a section of its own in the menu: site admins only) */}
      {u.isAdmin ? <SectionSettings groupId={row.id} name={row.name} address={row.section} open={!!row.section_open} links={sectionLinks(row)} choices={linkChoices(row)} /> : null}
      {groupRole(row.id, u.id) === "owner" || u.isAdmin ? <DeleteGroup id={row.id} name={row.name} /> : null}
    </GroupColumns>
  );
}
