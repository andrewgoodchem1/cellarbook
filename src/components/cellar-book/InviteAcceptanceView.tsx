"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Beer, MailCheck } from "lucide-react";

import { acceptCellarInvite } from "@/app/cellar-actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { sendVerificationEmail, useSession } from "@/lib/auth-client";

export default function InviteAcceptanceView({ token }: { token: string }) {
  const router = useRouter();
  const { data: session, isPending: sessionPending } = useSession();
  const [status, setStatus] = useState("Checking your invitation…");
  const [error, setError] = useState("");
  const [started, setStarted] = useState(false);
  const [verificationPending, setVerificationPending] = useState(false);
  const [verificationNotice, setVerificationNotice] = useState("");

  useEffect(() => {
    if (!session?.user?.emailVerified || !token || started) return;
    setStarted(true);
    void acceptCellarInvite(token).then(() => {
      setStatus("You’re on the team. Opening your shared stock book…");
      router.replace("/");
      router.refresh();
    }).catch((cause: unknown) => {
      setError(cause instanceof Error ? cause.message : "This invitation couldn’t be accepted.");
    });
  }, [router, session?.user, started, token]);

  const returnPath = `/invite/accept?token=${encodeURIComponent(token)}`;
  const loginHref = `/login?next=${encodeURIComponent(returnPath)}`;

  return (
    <main className="grid min-h-dvh place-items-center bg-background px-4 py-10 text-foreground">
      <Card className="w-full max-w-md border-border bg-card shadow-sm">
        <CardHeader className="space-y-4 px-6 pt-7 sm:px-8">
          <div className="flex size-11 items-center justify-center rounded-full bg-primary text-primary-foreground"><Beer size={20} strokeWidth={1.7} /></div>
          <div><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">CellarBook staff access</p><CardTitle className="mt-2 font-heading text-3xl">Join your pub group</CardTitle><CardDescription className="mt-2 leading-6">Accept your invitation to use the shared stock book with your own account.</CardDescription></div>
        </CardHeader>
        <CardContent className="space-y-4 px-6 pb-7 sm:px-8">
          {!token && <p role="alert" className="rounded-md border border-destructive/25 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">This invitation link is missing its sign-in token.</p>}
          {sessionPending && <p className="text-sm text-muted-foreground">Checking your account…</p>}
          {!sessionPending && !session?.user && token && <><p className="text-sm leading-6 text-muted-foreground">Sign in or create an account using the email address this invitation was sent to.</p><Button nativeButton={false} render={<Link href={loginHref} />} className="w-full">Sign in to accept</Button></>}
          {session?.user && !session.user.emailVerified && token && <div className="space-y-3">
            <p className="text-sm leading-6 text-muted-foreground">Confirm your email address before joining this organisation. Email delivery must be configured by the owner.</p>
            <Button disabled={verificationPending} onClick={async () => {
              setVerificationPending(true);
              setError("");
              try {
                const result = await sendVerificationEmail({ email: session.user.email, callbackURL: returnPath });
                if (result.error) setError(result.error.message || "Couldn’t request confirmation.");
                else setVerificationNotice("Confirmation requested. If email delivery is connected, check your inbox and spam folder.");
              } catch { setError("Couldn’t request confirmation. Try again shortly."); }
              finally { setVerificationPending(false); }
            }}>{verificationPending ? "Requesting…" : "Request confirmation email"}</Button>
            {verificationNotice && <p role="status" className="text-sm text-muted-foreground">{verificationNotice}</p>}
          </div>}
          {session?.user?.emailVerified && !error && <div className="flex items-center gap-2 rounded-md border border-border bg-muted/25 p-3 text-sm"><MailCheck size={17} className="shrink-0 text-primary" />{status}</div>}
          {error && <><p role="alert" className="rounded-md border border-destructive/25 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">{error}</p><Button nativeButton={false} render={<Link href={loginHref} />} variant="outline" className="w-full">Return to sign-in</Button></>}
        </CardContent>
      </Card>
    </main>
  );
}
