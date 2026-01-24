import { getMembers } from "@/actions/member.actions";
import { MembersTable } from "@/components/members/MembersTable";
import { AddMemberDialog } from "@/components/members/AddMemberDialog";

export default async function MembersPage({
  searchParams,
}: {
  searchParams: Promise<{ query?: string }>;
}) {
  const query = (await searchParams).query;
  const members = await getMembers(query);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold tracking-tight">Members</h1>
        <AddMemberDialog />
      </div>

      <MembersTable members={members} />
    </div>
  );
}
