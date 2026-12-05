"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ApiError, login, signup } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function DevLoginForm() {
  const router = useRouter();
  const [username, setUsername] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [referralCode, setReferralCode] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      try {
        await signup(username, password, referralCode || undefined);
      } catch (err) {
        // 409 = username taken → fall back to login
        if (err instanceof ApiError && err.status === 409) {
          await login(username, password);
        } else {
          throw err;
        }
      }
      toast.success("خوش اومدی!");
      router.push("/home");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "به سرور نرسیدیم. اینترنتت رو چک کن.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="mt-8 flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <label htmlFor="dev-username" className="text-sm font-medium text-text-primary">
          اسم کاربری
        </label>
        <Input
          id="dev-username"
          autoComplete="username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          minLength={3}
          maxLength={24}
          required
        />
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor="dev-password" className="text-sm font-medium text-text-primary">
          رمز
        </label>
        <Input
          id="dev-password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          minLength={10}
          required
        />
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor="dev-referral" className="text-sm font-medium text-text-primary">
          کد دعوت <span className="text-text-muted">(اگه داری)</span>
        </label>
        <Input
          id="dev-referral"
          value={referralCode}
          onChange={(e) => setReferralCode(e.target.value.trim())}
          minLength={6}
          maxLength={16}
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "داریم می‌ریم تو…" : "بریم تو بازی"}
      </Button>
    </form>
  );
}
