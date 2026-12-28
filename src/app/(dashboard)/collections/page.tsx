import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  listPendingForCollectionAction,
  listReceiptsAction,
} from "@/actions/receipt.actions";
import { CollectionsClient } from "@/components/collections/CollectionsClient";
import { getCurrentIstDateString } from "@/lib/dates";
import { ALL_ROLES, canRolePerform } from "@/lib/rbac";
import { requireSession } from "@/lib/session";

export const metadata: Metadata = {
  title: "Collections & Receipts",
};

export default async function CollectionsPage() {
  const authResult = await requireSession(ALL_ROLES);

  if (!authResult.ok) {
    redirect("/login?next=/collections");
  }

  const { actor } = authResult;
  const canCollect = canRolePerform(actor.role, "receipts.create");
  const canBatch = canRolePerform(actor.role, "receipts.createBatch");
  const canVoid = canRolePerform(actor.role, "receipts.void");
  const currentIstDate = getCurrentIstDateString();

  const [pendingRes, receiptsRes] = await Promise.all([
    canCollect
      ? listPendingForCollectionAction({ page: 1, pageSize: 25 })
      : Promise.resolve(null),
    listReceiptsAction({ page: 1, pageSize: 25 }),
  ]);

  const initialPending =
    pendingRes && pendingRes.ok
      ? {
          items: pendingRes.data.items,
          totalCount: pendingRes.data.totalCount,
          page: pendingRes.data.page,
          pageSize: pendingRes.data.pageSize,
          totalPages: pendingRes.data.totalPages,
          wards: pendingRes.data.wards,
          fundCategories: pendingRes.data.fundCategories,
          orgSettings: pendingRes.data.orgSettings,
        }
      : null;

  const initialReceipts = receiptsRes.ok
    ? receiptsRes.data
    : {
        items: [],
        totalCount: 0,
        page: 1,
        pageSize: 25,
        totalPages: 1,
      };

  return (
    <CollectionsClient
      actorRole={actor.role}
      actorName={actor.name}
      canCollect={canCollect}
      canBatch={canBatch}
      canVoid={canVoid}
      currentIstDate={currentIstDate}
      initialPending={initialPending}
      initialReceipts={initialReceipts}
    />
  );
}
