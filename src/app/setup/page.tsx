import { redirect } from "next/navigation";

import GroupSetupView from "@/components/cellar-book/GroupSetupView";
import { getUser } from "@/lib/auth";
import { getCellarMembership } from "@/lib/cellar-workspace";

export default async function GroupSetupPage() {
  const currentUser = await getUser();
  if (!currentUser) redirect("/login?next=%2Fsetup");
  if (await getCellarMembership(currentUser.id)) redirect("/");
  return <GroupSetupView memberName={currentUser.name} />;
}
