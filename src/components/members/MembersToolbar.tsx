import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

export function MembersToolbar() {
  return (
    <div className="flex flex-wrap gap-2 mb-4">
      <Input className="max-w-xs" placeholder="Search..." />
      <Button variant="outline">All</Button>
      <Button variant="outline">Pending</Button>
      <Button variant="outline">Paid</Button>
      <Button variant="outline">Partial</Button>
      <Button className="ml-auto">+ Add Member</Button>
    </div>
  );
}
