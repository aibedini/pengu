import type { Permission } from "./permissions";
import {
  Activity,
  CalendarClock,
  ClipboardList,
  Coins,
  FileSearch,
  Gauge,
  Landmark,
  ListChecks,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Swords,
  Store,
  UserCog,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  permission: Permission;
  children?: { label: string; href: string; permission: Permission }[];
}

export const NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", href: "/", icon: Gauge, permission: "dashboard.view" },
  { label: "Players", href: "/players", icon: Users, permission: "users.view" },
  { label: "Waitlist", href: "/waitlist", icon: ClipboardList, permission: "waitlist.view" },
  { label: "Fights", href: "/fights", icon: Swords, permission: "fights.view" },
  { label: "Marketplace", href: "/marketplace", icon: Store, permission: "marketplace.view" },
  { label: "Tasks", href: "/tasks", icon: ListChecks, permission: "tasks.view" },
  { label: "Events", href: "/events", icon: CalendarClock, permission: "tasks.view" },
  {
    label: "Finance",
    href: "/finance/deposits",
    icon: Landmark,
    permission: "finance.view",
    children: [
      { label: "Deposits", href: "/finance/deposits", permission: "deposits.view" },
      { label: "Ledger", href: "/finance/ledger", permission: "ledger.view" },
      { label: "Withdrawals", href: "/finance/withdrawals", permission: "withdrawals.view" },
    ],
  },
  { label: "Risk", href: "/risk", icon: ShieldAlert, permission: "risk.view" },
  { label: "Analytics", href: "/analytics", icon: Activity, permission: "analytics.view" },
  { label: "System", href: "/system", icon: ShieldCheck, permission: "system.view" },
  { label: "Configuration", href: "/configuration", icon: Settings2, permission: "config.view" },
  { label: "Audit", href: "/audit", icon: FileSearch, permission: "audit.view" },
  { label: "Admins", href: "/admins", icon: UserCog, permission: "admins.manage" },
];

// Re-export icons used by finance children rendering
export { Coins, Wallet };
