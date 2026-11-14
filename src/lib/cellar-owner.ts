import "server-only";

/** Server configuration, never a client-supplied owner claim. */
export function canManageCustomerOrganisations(currentUser: { id: string; email: string; emailVerified: boolean }): boolean {
  const ownerId = process.env.CELLARBOOK_OWNER_USER_ID?.trim();
  // When pinned, the immutable account ID is authoritative. Do not fall back to email.
  if (ownerId) return currentUser.id === ownerId;
  const ownerEmail = process.env.CELLARBOOK_OWNER_EMAIL?.trim().toLowerCase();
  return Boolean(ownerEmail && currentUser.emailVerified && currentUser.email.trim().toLowerCase() === ownerEmail);
}
