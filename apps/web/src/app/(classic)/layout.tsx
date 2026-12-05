import { BottomNav } from "@/components/layout/bottom-nav";

/** The current (test) UI: phone-width column and the six-tab bottom nav. */
export default function ClassicLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col pb-24">{children}</div>
      <BottomNav />
    </>
  );
}
