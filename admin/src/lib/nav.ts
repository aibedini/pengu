import type { Permission } from "./permissions";
import {
  Activity,
  BookOpen,
  CalendarClock,
  ClipboardList,
  FileSearch,
  Gauge,
  Gavel,
  KeyRound,
  Landmark,
  ListChecks,
  Map,
  MessagesSquare,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Siren,
  Swords,
  Store,
  UserCog,
  Users,
  UsersRound,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  permission: Permission;
  children?: { label: string; href: string; permission: Permission }[];
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    title: "نمای کلی",
    items: [
      { label: "داشبورد", href: "/", icon: Gauge, permission: "dashboard.view" },
      { label: "دنیای بازی", href: "/game", icon: Map, permission: "game.view" },
    ],
  },
  {
    title: "بازیکن‌ها",
    items: [
      { label: "بازیکن‌ها", href: "/players", icon: Users, permission: "users.view" },
      { label: "لیست انتظار", href: "/waitlist", icon: ClipboardList, permission: "waitlist.view" },
    ],
  },
  {
    title: "شهر",
    items: [
      { label: "باندها", href: "/game/families", icon: UsersRound, permission: "game.view" },
      { label: "خیابان: جایزه، سرقت، زندان", href: "/game/street", icon: Siren, permission: "game.view" },
      { label: "مبارزه‌ها", href: "/fights", icon: Swords, permission: "fights.view" },
      { label: "رویدادها", href: "/events", icon: CalendarClock, permission: "tasks.view" },
      { label: "مأموریت‌ها", href: "/tasks", icon: ListChecks, permission: "tasks.view" },
      { label: "بازار", href: "/marketplace", icon: Store, permission: "marketplace.view" },
    ],
  },
  {
    title: "نظم و انضباط",
    items: [
      { label: "چت‌ها", href: "/moderation", icon: MessagesSquare, permission: "moderation.view" },
      { label: "بن و سکوت", href: "/sanctions", icon: Gavel, permission: "sanctions.view" },
      { label: "تقلب و امنیت", href: "/risk", icon: ShieldAlert, permission: "risk.view" },
    ],
  },
  {
    title: "پول",
    items: [
      {
        label: "مالی",
        href: "/finance/deposits",
        icon: Landmark,
        permission: "finance.view",
        children: [
          { label: "واریزها", href: "/finance/deposits", permission: "deposits.view" },
          { label: "دفتر حساب", href: "/finance/ledger", permission: "ledger.view" },
          { label: "برداشت‌ها", href: "/finance/withdrawals", permission: "withdrawals.view" },
        ],
      },
    ],
  },
  {
    title: "فنی و مدیریت",
    items: [
      { label: "آمار", href: "/analytics", icon: Activity, permission: "analytics.view" },
      { label: "سلامت سیستم", href: "/system", icon: ShieldCheck, permission: "system.view" },
      { label: "تنظیمات", href: "/configuration", icon: Settings2, permission: "config.view" },
      { label: "کارنامه‌ی مدیرها", href: "/audit", icon: FileSearch, permission: "audit.view" },
      { label: "مدیرها", href: "/admins", icon: UserCog, permission: "admins.manage" },
      { label: "سطح‌های دسترسی", href: "/roles", icon: KeyRound, permission: "dashboard.view" },
      { label: "راهنما و آموزش", href: "/help", icon: BookOpen, permission: "dashboard.view" },
    ],
  },
];

/** Flat list (kept for older imports). */
export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);
