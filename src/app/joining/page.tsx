import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { getCellarMembership, getCellarMemberships, hasPendingCellarJoinRequest } from "@/lib/cellar-workspace";

export default async function JoiningPage() {
  const user = await getUser();
  if (!user) redirect("/login?next=%2Fjoining");
  if (await getCellarMembership(user.id)) redirect("/");
  if ((await getCellarMemberships(user.id)).length) redirect("/organisations");
  const pending = await hasPendingCellarJoinRequest(user.id);
  return <main className="mx-auto max-w-lg space-y-4 px-4 py-12"><h1 className="font-heading text-3xl">{pending ? "Waiting for admin approval" : "No active join request"}</h1><p className="text-sm leading-6">{pending ? "Your login is ready, but access to the pub group is waiting for a Group Admin. Ask them to open People & access and approve your account. Do not create a new pub group." : "Open the original private invitation link and select Request access from admin. If the link expired or was rejected, ask your admin for a new one. Do not create a new pub group."}</p><p className="text-sm">Reopen your invitation link to check approval, or reload this page after your admin confirms.</p><Link href="/login" className="text-sm underline">Back to sign-in</Link></main>;
}
