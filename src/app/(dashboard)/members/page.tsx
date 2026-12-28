import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  listHouseholdsForSelectAction,
  listMembersAction,
} from "@/actions/member.actions";
import { MembersDirectoryClient } from "@/components/members/MembersDirectoryClient";
import { getCurrentIstDateString } from "@/lib/dates";
import { ALL_ROLES } from "@/lib/rbac";
import { requireSession } from "@/lib/session";

export const metadata: Metadata = {
  title: "Households & Members Register",
};

export default async function MembersPage() {
  const authResult = await requireSession(ALL_ROLES);
  if (!authResult.ok) {
    redirect("/login?next=/members");
  }

  const { actor } = authResult;
  const canCreate =
    actor.role === "PRESIDENT_ADMIN" ||
    actor.role === "SECRETARY" ||
    actor.role === "TREASURER";

  const [membersResult, householdsResult] = await Promise.all([
    listMembersAction({ page: 1, pageSize: 25 }),
    canCreate ? listHouseholdsForSelectAction() : Promise.resolve(null),
  ]);

  const initialData = membersResult.ok
    ? membersResult.data
    : {
        items: [],
        totalCount: 0,
        page: 1,
        pageSize: 25,
        totalPages: 0,
        wards: [],
      };

  const households =
    householdsResult && householdsResult.ok ? householdsResult.data : [];

  return (
    <MembersDirectoryClient
      initialData={initialData}
      households={households}
      defaultJoinedDateIst={getCurrentIstDateString()}
      actorRole={actor.role}
    />
  );
}
