"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Fingerprint, ShieldCheck } from "lucide-react";
import { useSession } from "@/lib/session";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { AdminRole } from "@/lib/types";
import { ROLE_LABELS } from "@/lib/permissions";

/**
 * A0 login — MOCK. Stands in for the backend WebAuthn ceremony:
 *   GET  /admin/v1/auth/webauthn/challenge → navigator.credentials.get()
 *   POST /admin/v1/auth/webauthn/verify    → short-lived HttpOnly cookie
 * Player credentials are never accepted on this surface.
 */
export default function LoginPage() {
  const { signIn } = useSession();
  const router = useRouter();
  const [name, setName] = useState("");
  const [role, setRole] = useState<AdminRole>("OPERATIONS_ADMIN");
  const [authenticating, setAuthenticating] = useState(false);

  const handlePasskey = async () => {
    setAuthenticating(true);
    // Simulate the WebAuthn assertion round-trip.
    await new Promise((r) => setTimeout(r, 900));
    signIn(name || "ops.lead", role);
    router.replace("/");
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
          <div className="space-y-2">
            <Label htmlFor="admin-name">Admin identity</Label>
            <Input
              id="admin-name"
              placeholder="e.g. ops.lead"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label>Role (dev preview)</Label>
            <Select value={role} onValueChange={(v) => setRole(v as AdminRole)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(ROLE_LABELS) as AdminRole[]).map((r) => (
                  <SelectItem key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button className="w-full gap-2" onClick={handlePasskey} disabled={authenticating}>
            <Fingerprint className="size-4" />
            {authenticating ? "Waiting for passkey…" : "Sign in with passkey"}
          </Button>
          <div className="flex items-start gap-2 rounded-md border border-dashed p-3 text-xs text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
            Mock authentication. Real WebAuthn verification, session cookies, and step-up
            auth are provided by the backend (A0). Player sessions are never valid here.
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
