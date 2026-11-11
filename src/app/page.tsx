import DashboardView from "@/components/cellar-book/DashboardView";
import CellarBookShell from "@/components/cellar-book/CellarBookShell";
import { getUser } from "@/lib/auth";
import { getCellarMembership, readCellarSnapshot } from "@/lib/cellar-workspace";
import { redirect } from "next/navigation";

export default async function Home() {
  const currentUser = await getUser();
  if (!currentUser) redirect("/login?next=%2F");
  const member = await getCellarMembership(currentUser.id);
  if (!member) redirect("/setup");
  const snapshot = await readCellarSnapshot(member, currentUser.id);
  return (
    <CellarBookShell snapshot={snapshot}>
      <DashboardView />
    </CellarBookShell>
  );
}
