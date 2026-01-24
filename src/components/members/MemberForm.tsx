import { addMember } from "@/actions/member.actions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";

export function MemberForm() {
  return (
    <form action={addMember}>
      <Card className="max-w-xl">
        <CardHeader>
          <CardTitle>Add Member</CardTitle>
        </CardHeader>

        <CardContent className="space-y-4">
          <div>
            <Label>Name</Label>
            <Input name="name" placeholder="Full name" required />
          </div>

          <div>
            <Label>House Name</Label>
            <Input name="houseName" placeholder="House / Family name" />
          </div>

          <div>
            <Label>Phone Number</Label>
            <Input name="phone" placeholder="Mobile number" />
          </div>

          <div>
            <Label>Monthly Amount (₹)</Label>
            <Input
              name="monthlyAmount"
              type="number"
              placeholder="100"
              required
            />
          </div>

          <div className="flex items-center gap-3">
            <Switch name="isActive" defaultChecked />
            <Label>Active Member</Label>
          </div>

          <Button type="submit" className="w-full">
            Save Member
          </Button>
        </CardContent>
      </Card>
    </form>
  );
}
