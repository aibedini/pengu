import { ClassicLinkBridge } from "@/components/play/classic-link-bridge";
import { Hud } from "@/components/play/hud";
import { PlayNav } from "@/components/play/play-nav";
import { PlayShellProvider } from "@/components/play/shell-data";
import { ShellGate } from "@/components/play/shell-gate";
import { MotionPrefSync } from "@/components/play/motion-pref";

/**
 * The publish UI ("Frozen Noir", Pengu_Page_Handoff). Lives beside the classic
 * test UI in app/(classic); both read the same API. Pages here that still
 * re-export a classic page are waiting for their new design.
 */
export default function PlayLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="theme-noir flex min-h-dvh flex-col text-text-primary lg:ps-24">
      <PlayShellProvider>
        <MotionPrefSync />
        <Hud />
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col pb-28 lg:pb-10">
          <ShellGate>
            <ClassicLinkBridge>{children}</ClassicLinkBridge>
          </ShellGate>
        </main>
        <PlayNav />
      </PlayShellProvider>
    </div>
  );
}
