import CellarBookShell from "@/components/cellar-book/CellarBookShell";
import { getUser } from "@/lib/auth";
import { getCellarMembership, getCellarMemberships, readCellarSnapshot } from "@/lib/cellar-workspace";
import { redirect } from "next/navigation";

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const currentUser = await getUser();
  if (!currentUser) redirect("/login?next=%2Fledger");
  const member = await getCellarMembership(currentUser.id);
  if (!member) redirect((await getCellarMemberships(currentUser.id)).length ? "/organisations" : "/setup");
  const snapshot = await readCellarSnapshot(member, currentUser.id);
  return <CellarBookShell snapshot={snapshot}>{children}</CellarBookShell>;
}
