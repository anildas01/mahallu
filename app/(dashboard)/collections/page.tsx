import { getPendingCollections } from "@/actions/payment.actions";
import { PendingCollectionList } from "@/components/collections/PendingCollectionList";

export default async function CollectionsPage({
  searchParams,
}: {
  searchParams: Promise<{ query?: string; month?: string; year?: string }>;
}) {
  const params = await searchParams;
  const query = params.query;
  const month = params.month ? parseInt(params.month) : undefined;
  const year = params.year ? parseInt(params.year) : undefined;

  const data = await getPendingCollections(query, month, year);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <h1 className="text-3xl font-bold tracking-tight">Pending Collections</h1>
      </div>
      <PendingCollectionList data={data} />
    </div>
  );
}
