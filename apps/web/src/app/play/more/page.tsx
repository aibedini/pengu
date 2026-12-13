import Link from "next/link";
import {
  Award,
  Bell,
  BookOpen,
  Briefcase,
  ChevronLeft,
  Crosshair,
  Crown,
  Eye,
  Footprints,
  Gift,
  Heart,
  History,
  ListChecks,
  Medal,
  MessageCircle,
  Palette,
  PartyPopper,
  Settings,
  Shirt,
  Ticket,
  Trophy,
  Users,
  Wallet,
  Warehouse,
  type LucideIcon,
} from "lucide-react";

import { playMore, playText } from "@/lib/fa";

const icons: Record<string, LucideIcon> = {
  research: BookOpen,
  crew: Users,
  operations: Footprints,
  intelligence: Eye,
  hideouts: Warehouse,
  social: MessageCircle,
  family: Users,
  friends: Heart,
  bounties: Crosshair,
  jobs: Briefcase,
  events: PartyPopper,
  pass: Ticket,
  vip: Crown,
  invite: Gift,
  style: Palette,
  notifications: Bell,
  missions: ListChecks,
  achievements: Medal,
  season: Award,
  leaderboard: Trophy,
  penguin: Shirt,
  profile: Settings,
  wallet: Wallet,
};

/** Secondary screens that don't fit the five tabs. */
export default function MorePage() {
  return (
    <div className="flex flex-col gap-6 px-4 py-4">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-bold">{playText.moreTitle}</h1>
        <p className="text-sm text-text-muted">{playText.moreIntro}</p>
      </header>

      {playMore.map((group) => (
        <section key={group.title} className="flex flex-col gap-2" aria-labelledby={`more-${group.title}`}>
          <h2 id={`more-${group.title}`} className="text-xs font-semibold text-text-muted">
            {group.title}
          </h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {group.items.map((it) => {
              const Icon = icons[it.key] ?? BookOpen;
              return (
                <li key={it.key}>
                  <Link
                    href={it.href}
                    className="flex min-h-16 items-center gap-3 rounded-xl border border-border bg-surface px-3 py-2 hover:border-border-strong"
                  >
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-ice/10 text-ice">
                      <Icon className="size-5" aria-hidden />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="text-sm font-semibold">{it.name}</span>
                      <span className="text-xs text-text-muted">{it.about}</span>
                    </span>
                    <ChevronLeft className="size-4 shrink-0 text-text-muted rtl:rotate-0 ltr:rotate-180" aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      <Link
        href="/home"
        className="flex min-h-11 items-center gap-3 rounded-xl border border-dashed border-border px-3 py-2 text-text-muted hover:text-text-primary"
      >
        <History className="size-5 shrink-0" aria-hidden />
        <span className="flex flex-col">
          <span className="text-sm">{playText.classicUi}</span>
          <span className="text-xs">{playText.classicUiNote}</span>
        </span>
      </Link>
      <p className="text-xs text-text-muted">{playText.testMoneyNote}</p>
    </div>
  );
}
