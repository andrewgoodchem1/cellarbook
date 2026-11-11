import { redirect } from "next/navigation";

import SignInView from "@/components/cellar-book/SignInView";
import { getUser, googleSignInEnabled } from "@/lib/auth";
import { getCellarMembership } from "@/lib/cellar-workspace";

function safeNextPath(value: string | undefined): string {
  return value && value.startsWith("/") && !value.startsWith("//") ? value : "/";
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const nextPath = safeNextPath(next);
  const currentUser = await getUser();
  if (currentUser) {
    if (await getCellarMembership(currentUser.id)) redirect(nextPath);
    if (nextPath.startsWith("/invite/accept")) redirect(nextPath);
    redirect("/setup");
  }
  return <SignInView nextPath={nextPath} googleEnabled={googleSignInEnabled} />;
}
