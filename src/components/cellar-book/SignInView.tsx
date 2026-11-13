"use client";

import { useState, type FormEvent } from "react";
import { ArrowRight, Beer, LockKeyhole, Mail } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sendVerificationEmail, signIn, signUp, signInWithGoogle } from "@/lib/auth-client";

export default function SignInView({ nextPath, googleEnabled }: { nextPath: string; googleEnabled: boolean }) {
  const [creatingAccount, setCreatingAccount] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [verificationSent, setVerificationSent] = useState(false);
  const [verificationNotice, setVerificationNotice] = useState("");
  const [resending, setResending] = useState(false);
  const [pending, setPending] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setPending(true);
    try {
      const result = creatingAccount
        ? await signUp.email({ name: name.trim(), email: email.trim(), password, callbackURL: nextPath })
        : await signIn.email({ email: email.trim(), password, callbackURL: nextPath });
      if (result.error) {
        setError(result.error.message || "We couldn’t sign you in. Check your details and try again.");
        return;
      }
      if (creatingAccount && nextPath.startsWith("/invite/accept?")) {
        window.location.replace(nextPath);
        return;
      }
      if (creatingAccount) {
        setVerificationSent(true);
        setVerificationNotice(`Your account is created. If email delivery is configured, check ${email.trim()} for a confirmation link. You can also return to sign in now.`);
        return;
      }
      window.location.replace(nextPath);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We couldn’t sign you in. Try again.");
    } finally {
      setPending(false);
    }
  };

  const resendVerification = async () => {
    setError("");
    setResending(true);
    try {
      const result = await sendVerificationEmail({ email: email.trim(), callbackURL: nextPath });
      if (result.error) {
        setError(result.error.message || "We couldn’t send another confirmation link. Try again.");
        return;
      }
      setVerificationNotice(`A confirmation was requested for ${email.trim()}. Delivery depends on the email service being configured.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We couldn’t send another confirmation link. Try again.");
    } finally {
      setResending(false);
    }
  };

  const google = async () => {
    setError("");
    setPending(true);
    try {
      const completed = await signInWithGoogle(nextPath);
      if (completed) window.location.replace(nextPath);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Google sign-in didn’t finish. Try again.");
    } finally {
      setPending(false);
    }
  };

  return (
    <main className="grid min-h-dvh place-items-center bg-background px-4 py-10 text-foreground">
      <Card className="w-full max-w-md border-border bg-card shadow-sm">
        <CardHeader className="space-y-4 px-6 pt-7 sm:px-8">
          <div className="flex size-11 items-center justify-center rounded-full bg-primary text-primary-foreground"><Beer size={20} strokeWidth={1.7} /></div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">CellarBook staff access</p>
            <CardTitle className="mt-2 font-heading text-3xl">{creatingAccount ? "Create your account" : "Welcome back"}</CardTitle>
            <CardDescription className="mt-2 leading-6">Sign in to your pub group’s shared stock book.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-5 px-6 pb-7 sm:px-8">
          {googleEnabled && <>
            <Button variant="outline" className="h-11 w-full" onClick={google} disabled={pending}>Continue with Google</Button>
            <div className="flex items-center gap-3 text-[10px] uppercase tracking-[0.15em] text-muted-foreground"><span className="h-px flex-1 bg-border" />or use email<span className="h-px flex-1 bg-border" /></div>
          </>}
          {verificationSent ? <div className="space-y-4">
            <p role="status" className="rounded-md border border-border bg-muted/25 px-3 py-3 text-sm leading-6">{verificationNotice}</p>
            {error && <p role="alert" className="rounded-md border border-destructive/25 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">{error}</p>}
            <Button type="button" variant="outline" className="w-full" onClick={resendVerification} disabled={resending}>{resending ? "Sending…" : "Resend confirmation email"}</Button>
            <Button type="button" className="w-full" onClick={() => { setVerificationSent(false); setCreatingAccount(false); setError(""); }}>Return to sign in</Button>
          </div> : <>
          <form className="space-y-4" onSubmit={submit}>
            {creatingAccount && <div className="space-y-2"><Label htmlFor="account-name">Your name</Label><Input id="account-name" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Full name" required maxLength={100} /></div>}
            <div className="space-y-2"><Label htmlFor="account-email">Email address</Label><div className="relative"><Mail size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground" /><Input id="account-email" className="pl-9" autoComplete="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@yourpub.co.uk" required /></div></div>
            <div className="space-y-2"><Label htmlFor="account-password">Password</Label><div className="relative"><LockKeyhole size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground" /><Input id="account-password" className="pl-9" autoComplete={creatingAccount ? "new-password" : "current-password"} type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 8 characters" minLength={8} required /></div></div>
            {error && <p role="alert" className="rounded-md border border-destructive/25 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">{error}</p>}
            <Button type="submit" className="h-11 w-full gap-2" disabled={pending}>{pending ? "Please wait…" : creatingAccount ? "Create account" : "Sign in"}<ArrowRight size={16} /></Button>
          </form>
          <p className="text-center text-sm text-muted-foreground">{creatingAccount ? "Already have an account?" : "New to this pub group?"}{" "}<button type="button" className="font-semibold text-primary underline-offset-4 hover:underline" onClick={() => { setCreatingAccount((current) => !current); setError(""); }}>{creatingAccount ? "Sign in" : "Create an account"}</button></p>
          <p className="text-center text-xs leading-5 text-muted-foreground">Staff can join a group with an invitation from its Group Admin.</p>
          </>}
        </CardContent>
      </Card>
    </main>
  );
}
