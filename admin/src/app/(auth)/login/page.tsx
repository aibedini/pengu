"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Fingerprint, KeyRound, ShieldCheck } from "lucide-react";
import { useSession } from "@/lib/session";
import { enrollWithPasskey, loginWithPasskey } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

/**
 * Real admin login. Runs the full WebAuthn ceremony against the backend:
 *   POST /admin/v1/auth/webauthn/challenge → navigator.credentials.get() →
 *   POST /admin/v1/auth/webauthn/verify → HttpOnly session cookie
 * First-time admins (INVITED status) use the "Enroll passkey" tab with their
 * one-time enrollment token (emailed by the backend during provisioning).
 * Player credentials are never accepted on this surface.
 */
export default function LoginPage() {
  const { signIn } = useSession();
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "enroll">("login");
  const [handle, setHandle] = useState("");
  const [enrollmentToken, setEnrollmentToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fail = (err: unknown) => {
    setError(
      err instanceof Error
        ? err.message
        : "Something went wrong. If this persists, contact a Super Admin.",
    );
    setBusy(false);
  };

  const handleLogin = async () => {
    if (!handle.trim()) {
      setError("Enter your admin handle.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const session = await loginWithPasskey(handle);
      signIn(session);
      router.replace("/");
    } catch (err) {
      fail(err);
    }
  };

  const handleEnroll = async () => {
    if (!handle.trim() || !enrollmentToken.trim()) {
      setError("Enter your handle and the enrollment token from your invitation.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await enrollWithPasskey(handle.trim(), enrollmentToken.trim());
      setMode("login");
      setEnrollmentToken("");
      setError(
        "Passkey enrolled. Your account is now ACTIVE — sign in with the same handle and passkey.",
      );
    } catch (err) {
      fail(err);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <Card className="w-full max-w-sm">
        <CardHeader className="text-center">
          <div className="mx-auto mb-2 text-3xl">🐧</div>
          <CardTitle>Penguin World Admin</CardTitle>
          <CardDescription>
            Separate admin surface · passkey required · all actions audited
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Tabs value={mode} onValueChange={(v) => { setMode(v as "login" | "enroll"); setError(null); }}>
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="login">Sign in</TabsTrigger>
              <TabsTrigger value="enroll">Enroll passkey</TabsTrigger>
            </TabsList>

            <TabsContent value="login" className="space-y-4 pt-2">
              <div className="space-y-2">
                <Label htmlFor="admin-handle">Admin handle</Label>
                <Input
                  id="admin-handle"
                  placeholder="e.g. ops.lead"
                  autoComplete="username"
                  value={handle}
                  onChange={(e) => setHandle(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && void handleLogin()}
                />
              </div>
              <Button className="w-full gap-2" onClick={handleLogin} disabled={busy || !handle.trim()}>
                <Fingerprint className="size-4" />
                {busy ? "Waiting for passkey…" : "Sign in with passkey"}
              </Button>
            </TabsContent>

            <TabsContent value="enroll" className="space-y-4 pt-2">
              <div className="space-y-2">
                <Label htmlFor="enroll-handle">Admin handle</Label>
                <Input
                  id="enroll-handle"
                  placeholder="e.g. ops.lead"
                  value={handle}
                  onChange={(e) => setHandle(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="enroll-token">Enrollment token</Label>
                <Input
                  id="enroll-token"
                  placeholder="One-time token from your invitation"
                  className="font-mono"
                  value={enrollmentToken}
                  onChange={(e) => setEnrollmentToken(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Expires after 48h or once used. The token is single-use.
                </p>
              </div>
              <Button
                className="w-full gap-2"
                variant="outline"
                onClick={handleEnroll}
                disabled={busy || !handle.trim() || !enrollmentToken.trim()}
              >
                <KeyRound className="size-4" />
                {busy ? "Waiting for passkey…" : "Enroll passkey"}
              </Button>
            </TabsContent>
          </Tabs>

          {error ? (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-xs text-amber-400">
              {error}
            </div>
          ) : null}

          <div className="flex items-start gap-2 rounded-md border border-dashed p-3 text-xs text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
            WebAuthn/passkey only — no passwords, ever. Sessions are short-lived and every
            sensitive action requires a recent step-up verification.
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

