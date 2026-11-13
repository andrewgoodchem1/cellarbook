import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { getCellarMembership, getCellarMemberships } from "@/lib/cellar-workspace";
import OrganisationsView from "@/components/cellar-book/OrganisationsView";

export default async function OrganisationsPage() {
  const currentUser = await getUser();
  if (!currentUser) redirect("/login?next=%2Forganisations");
  const memberships = await getCellarMemberships(currentUser.id);
  const active = await getCellarMembership(currentUser.id);
  const ownerEmail = process.env.CELLARBOOK_OWNER_EMAIL?.trim().toLowerCase();
  const isOwner = Boolean(ownerEmail && currentUser.email.trim().toLowerCase() === ownerEmail);
  return <OrganisationsView
    organisations={memberships.map(({ groupId, groupName, role }) => ({ id: groupId, name: groupName, role }))}
    activeId={active?.groupId ?? null}
    canCreate={!memberships.length || (isOwner && currentUser.emailVerified)}
    ownerNeedsVerification={isOwner && !currentUser.emailVerified}
    memberEmail={currentUser.email}
  />;
}
