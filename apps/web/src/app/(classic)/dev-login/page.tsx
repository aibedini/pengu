import { notFound } from "next/navigation";

import { DevLoginForm } from "./form";

/** Dev-only sign-in (signup → login fallback). 404s in production. */
export default function DevLoginPage() {
  if (process.env.NODE_ENV === "production") notFound();

  return (
    <main className="flex flex-1 flex-col justify-center px-6 py-16">
      <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-text-muted">
        پنگو • فقط برای تست
      </p>
      <h1 className="mt-1 font-display text-3xl font-bold tracking-tighter">ورود</h1>
      <p className="mt-1 text-sm text-text-muted">
        اسم تازه بزنی، برات حساب ساخته می‌شه. اسمی که از قبل داری، می‌ری تو همون حساب.
      </p>
      <DevLoginForm />
    </main>
  );
}
