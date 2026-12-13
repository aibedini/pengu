"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MapPin } from "lucide-react";
import { toast } from "sonner";

import { ApiError, getMe, login, signup } from "@/lib/api";
import type { MeResponse } from "@/lib/types";
import { districtName, welcomeText as t } from "@/lib/fa";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Art } from "@/components/play/art";

const DISTRICTS = [
  ["Old Quarter", "old_quarter"],
  ["Pearl Row", "pearl_row"],
  ["Dockside", "dockside"],
  ["Iron Yard", "iron_yard"],
] as const;

/** Handoff 01: the publish landing. One Continue action signs in or creates the account. */
export default function Welcome() {
  const router = useRouter();
  const [me, setMe] = React.useState<MeResponse | null>(null);
  const [username, setUsername] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // An invite link (/welcome?ref=CODE) is kept until signup, even across a reload.
  React.useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get("ref");
    if (ref) localStorage.setItem("pengu.ref", ref.slice(0, 16));
  }, []);

  React.useEffect(() => {
    let live = true;
    getMe().then(
      (m) => live && setMe(m),
      () => undefined
    );
    return () => {
      live = false;
    };
  }, []);

  // A brand-new player starts with the mentor's tutorial fight.
  const next = (m: MeResponse, fresh = false) =>
    m.admissionStatus === "ACTIVE" ? (fresh ? "/play/tutorial" : "/play") : "/activate";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      let fresh = true;
      try {
        const ref = localStorage.getItem("pengu.ref") ?? undefined;
        try {
          await signup(username.trim(), password, ref);
        } catch (err) {
          // A stale or mistyped invite code must not block signing up.
          if (ref && err instanceof ApiError && err.code === "INVALID_REFERRAL") {
            localStorage.removeItem("pengu.ref");
            await signup(username.trim(), password);
          } else throw err;
        }
        localStorage.removeItem("pengu.ref");
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          fresh = false;
          await login(username.trim(), password);
        } else throw err;
      }
      const m = await getMe();
      toast.success(t.welcome);
      router.push(next(m, fresh));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.noServer);
      setPending(false);
    }
  }

  return (
    <div className="theme-noir min-h-dvh bg-background text-text-primary">
      <main className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-8">
        {/* Hero */}
        <section className="relative flex flex-col items-center gap-3 overflow-hidden rounded-2xl border border-border bg-gradient-to-b from-surface-elevated via-surface to-background px-4 pt-6 pb-5 text-center">
          <h1 className="text-4xl font-black tracking-tight text-ice">{t.brand}</h1>
          <p className="text-sm text-text-muted">{t.tagline}</p>
          <Art src="characters/godfather" size={180} className="drop-shadow-2xl" alt="" />
          <ul className="flex flex-col gap-2 text-start text-sm">
            {t.premise.map((line) => (
              <li key={line} className="flex gap-2">
                <span className="mt-2 size-1.5 shrink-0 rounded-full bg-gold" aria-hidden />
                {line}
              </li>
            ))}
          </ul>
        </section>

        {/* Districts */}
        <section aria-labelledby="d-h" className="flex flex-col gap-2">
          <h2 id="d-h" className="text-sm font-bold">
            {t.districts}
          </h2>
          <ul className="grid grid-cols-4 gap-2">
            {DISTRICTS.map(([name, art]) => (
              <li key={art} className="flex flex-col items-center gap-1 rounded-xl border border-border bg-surface p-2 text-center">
                <Art src={`districts/${art}`} size={52} />
                <span className="text-[11px] font-semibold">{districtName(name)}</span>
              </li>
            ))}
          </ul>
          <p className="flex items-center gap-2 text-xs text-text-muted">
            <MapPin className="size-4 text-ice" aria-hidden /> {t.placed}
          </p>
        </section>

        <p className="rounded-xl border border-gold/40 bg-gold/10 p-3 text-xs">{t.test}</p>

        {/* Entry */}
        {me ? (
          <section className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4 text-center">
            <p className="font-semibold">{t.signedIn(me.user.username)}</p>
            {me.admissionStatus !== "ACTIVE" && <p className="text-sm text-text-muted">{t.needsActivation}</p>}
            <Button asChild variant="gold" size="lg" className="h-12">
              <Link href={next(me)}>{me.admissionStatus === "ACTIVE" ? t.continue : t.activate}</Link>
            </Button>
          </section>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4" aria-describedby="f-sub">
            <h2 className="text-sm font-bold">{t.formTitle}</h2>
            <p id="f-sub" className="text-xs text-text-muted">
              {t.formSub}
            </p>
            <label className="flex flex-col gap-1 text-sm">
              {t.username}
              <Input
                dir="ltr"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                minLength={3}
                maxLength={24}
                required
                className="h-11"
                aria-describedby="u-hint"
              />
              <span id="u-hint" className="text-[11px] text-text-muted">
                {t.usernameHint}
              </span>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t.password}
              <Input
                dir="ltr"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={10}
                required
                className="h-11"
                aria-describedby="p-hint"
              />
              <span id="p-hint" className="text-[11px] text-text-muted">
                {t.passwordHint}
              </span>
            </label>
            {error && (
              <p role="alert" className="text-sm text-combat">
                {error}
              </p>
            )}
            <Button type="submit" variant="gold" size="lg" className="h-12" disabled={pending}>
              {pending ? t.going : t.go}
            </Button>
          </form>
        )}

        <Link href="/" className="mx-auto min-h-11 text-xs text-text-muted underline underline-offset-4">
          {t.classic}
        </Link>
      </main>
    </div>
  );
}
