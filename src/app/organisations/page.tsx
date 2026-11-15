import { globalAdminCandidates } from "@/lib/cellar-global-access";
import { canManageCustomerOrganisations } from "@/lib/cellar-owner";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { getCellarMembership, getCellarMemberships } from "@/lib/cellar-workspace";
import OrganisationsView from "@/components/cellar-book/OrganisationsView";

export default async function OrganisationsPage({ searchParams }: { searchParams: Promise<{ name?: string }> }) {
  const { name } = await searchParams;
  const currentUser = await getUser();
  if (!currentUser) {
    const destination = `/organisations${name ? `?name=${encodeURIComponent(name.slice(0, 80))}` : ""}`;
    redirect(`/login?next=${encodeURIComponent(destination)}`);
  }
  const memberships = await getCellarMemberships(currentUser.id);
  const active = await getCellarMembership(currentUser.id);
  const ownerEmail = process.env.CELLARBOOK_OWNER_EMAIL?.trim().toLowerCase();
  const isOwner = Boolean(ownerEmail && currentUser.email.trim().toLowerCase() === ownerEmail);
  const canManage = canManageCustomerOrganisations(currentUser);
  return <OrganisationsView
    organisations={memberships.map(({ groupId, groupName, role }) => ({ id: groupId, name: groupName, role }))}
    globalAdmins={canManage ? await globalAdminCandidates() : null}
    activeId={active?.groupId ?? null}
    canCreate={!memberships.length || canManage}
    ownerNeedsVerification={isOwner && !currentUser.emailVerified && !canManage}
    initialName={typeof name === "string" ? name.slice(0, 80) : ""}
    memberId={currentUser.id}
    memberEmail={currentUser.email}
  />;
}
