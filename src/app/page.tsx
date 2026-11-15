import { redirect } from "next/navigation";
import DashboardView from "@/components/cellar-book/DashboardView";
import CellarBookShell from "@/components/cellar-book/CellarBookShell";
import GroupSetupView from "@/components/cellar-book/GroupSetupView";
import SignInView from "@/components/cellar-book/SignInView";
import { getUser, googleSignInEnabled } from "@/lib/auth";
import { getCellarMembership, getCellarMemberships, hasPendingCellarJoinRequest, hasOpenCellarInvitation, readCellarSnapshot } from "@/lib/cellar-workspace";

export default async function Home() {
  const currentUser = await getUser();
  if (!currentUser) return <SignInView nextPath="/" googleEnabled={googleSignInEnabled} />;
  const member = await getCellarMembership(currentUser.id);
  if (!member) {
    if ((await getCellarMemberships(currentUser.id)).length) redirect("/organisations");
    if (await hasPendingCellarJoinRequest(currentUser.id) || await hasOpenCellarInvitation(currentUser.email)) redirect("/joining");
    return <GroupSetupView memberName={currentUser.name} />;
  }
  const snapshot = await readCellarSnapshot(member, currentUser.id);
  return (
    <CellarBookShell snapshot={snapshot}>
      <DashboardView />
    </CellarBookShell>
  );
}
