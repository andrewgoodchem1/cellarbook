import AccountDashboardView from "@/components/cellar-book/AccountDashboardView";
import { getUser } from "@/lib/auth";

export default async function AccountPage() {
  const user = await getUser();
  const ownerEmail = process.env.CELLARBOOK_OWNER_EMAIL?.trim().toLowerCase();
  const isOwner = !!ownerEmail && !!user?.emailVerified && user.email.trim().toLowerCase() === ownerEmail;
  const feedbackEmail = process.env.NEXT_PUBLIC_CELLARBOOK_FEEDBACK_EMAIL?.trim();
  const feedbackHref = feedbackEmail
    ? `mailto:${feedbackEmail}?subject=${encodeURIComponent("CellarBook feedback")}`
    : null;

  return <AccountDashboardView today={new Date().toISOString().slice(0, 10)} isOwner={isOwner} feedbackHref={feedbackHref} />;
}
