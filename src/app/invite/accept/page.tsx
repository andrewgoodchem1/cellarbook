import InviteAcceptanceView from "@/components/cellar-book/InviteAcceptanceView";

export default async function InviteAcceptancePage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return <InviteAcceptanceView token={token ?? ""} />;
}
