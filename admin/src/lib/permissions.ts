import type { AdminRole } from "./types";

/**
 * RBAC permission matrix — frontend mirror of backend authorization
 * (apps/api/internal/admin/service.go RolePermissions, also served at
 * GET /admin/v1/roles). The backend is authoritative; this only drives UI
 * visibility and disabled states. Keep both in step.
 */
export const PERMISSIONS = [
  "dashboard.view",
  "users.view",
  "users.view_sensitive", // email, wallet, financial history
  "users.invite",
  "users.cancel_invite",
  "users.suspend",
  "users.unsuspend",
  "waitlist.view",
  "waitlist.invite",
  "penguins.view",
  "inventory.view",
  "grants.issue",
  "marketplace.view",
  "marketplace.manage",
  "tasks.view",
  "tasks.manage",
  "fights.view",
  "fights.control", // pause/resume/retry nightly pipeline
  "fights.emergency_stop",
  "finance.view",
  "deposits.view",
  "ledger.view",
  "ledger.adjust",
  "withdrawals.view",
  "withdrawals.approve",
  "risk.view",
  "risk.act",
  "analytics.view",
  "system.view",
  "config.view",
  "config.publish",
  "emergency.execute",
  "audit.view",
  "admins.manage",
  "game.view", // world, families, heists, bounties, jail, season
  "game.manage", // release from jail, finish builds, cancel bounties/heists, fix families
  "economy.goods", // give or take fish and goods (never coins)
  "sanctions.view",
  "sanctions.mute",
  "sanctions.ban",
  "moderation.view", // read chats
  "moderation.act", // remove messages, rename players
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const ALL: readonly Permission[] = PERMISSIONS;

const READ_ONLY_SET: Permission[] = [
  "dashboard.view", "users.view", "waitlist.view", "penguins.view", "inventory.view", "marketplace.view",
  "tasks.view", "fights.view", "finance.view", "deposits.view", "ledger.view", "withdrawals.view",
  "risk.view", "analytics.view", "system.view", "config.view", "audit.view", "game.view",
  "sanctions.view", "moderation.view",
];

export const ROLE_PERMISSIONS: Record<AdminRole, readonly Permission[]> = {
  SUPER_ADMIN: ALL,
  GAME_MASTER: [
    "dashboard.view", "users.view", "penguins.view", "inventory.view", "grants.issue", "game.view",
    "game.manage", "economy.goods", "sanctions.view", "sanctions.mute", "sanctions.ban", "moderation.view",
    "moderation.act", "marketplace.view", "tasks.view", "tasks.manage", "fights.view", "analytics.view",
    "config.view", "audit.view",
  ],
  OPERATIONS_ADMIN: [
    "dashboard.view", "users.view", "users.view_sensitive", "users.invite", "users.cancel_invite",
    "users.suspend", "users.unsuspend", "waitlist.view", "waitlist.invite", "penguins.view", "inventory.view",
    "grants.issue", "marketplace.view", "tasks.view", "fights.view", "fights.control", "fights.emergency_stop",
    "analytics.view", "system.view", "config.view", "audit.view", "game.view", "game.manage",
    "sanctions.view", "sanctions.mute", "sanctions.ban", "moderation.view",
  ],
  FINANCE_ADMIN: [
    "dashboard.view", "users.view", "users.view_sensitive", "finance.view", "deposits.view", "ledger.view",
    "ledger.adjust", "withdrawals.view", "withdrawals.approve", "analytics.view", "audit.view", "game.view",
  ],
  RISK_ADMIN: [
    "dashboard.view", "users.view", "users.view_sensitive", "users.suspend", "users.unsuspend", "waitlist.view",
    "fights.view", "risk.view", "risk.act", "analytics.view", "audit.view", "game.view", "sanctions.view",
    "sanctions.mute", "sanctions.ban", "moderation.view",
  ],
  CONTENT_ADMIN: [
    "dashboard.view", "users.view", "penguins.view", "inventory.view", "marketplace.view", "marketplace.manage",
    "tasks.view", "tasks.manage", "fights.view", "analytics.view", "config.view", "audit.view", "game.view",
  ],
  SUPPORT: [
    "dashboard.view", "users.view", "penguins.view", "inventory.view", "game.view", "sanctions.view",
    "moderation.view", "fights.view", "tasks.view", "audit.view",
  ],
  MODERATOR: [
    "dashboard.view", "users.view", "game.view", "sanctions.view", "sanctions.mute", "moderation.view",
    "moderation.act", "audit.view",
  ],
  READ_ONLY: READ_ONLY_SET,
};

export function hasPermission(role: AdminRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export const ROLE_ORDER: AdminRole[] = [
  "SUPER_ADMIN", "GAME_MASTER", "OPERATIONS_ADMIN", "FINANCE_ADMIN", "RISK_ADMIN",
  "CONTENT_ADMIN", "SUPPORT", "MODERATOR", "READ_ONLY",
];

export const ROLE_LABELS: Record<AdminRole, string> = {
  SUPER_ADMIN: "مدیر کل",
  GAME_MASTER: "گیم‌مستر",
  OPERATIONS_ADMIN: "مدیر عملیات",
  FINANCE_ADMIN: "مدیر مالی",
  RISK_ADMIN: "مدیر امنیت و تقلب",
  CONTENT_ADMIN: "مدیر محتوا",
  SUPPORT: "پشتیبانی",
  MODERATOR: "ناظر چت",
  READ_ONLY: "فقط دیدن",
};

/** One plain sentence per role: what this person is here for. */
export const ROLE_DESCRIPTIONS: Record<AdminRole, string> = {
  SUPER_ADMIN: "همه‌کاره است. مدیرهای دیگر را می‌سازد، نقش می‌دهد و دکمه‌های اضطراری دستش است.",
  GAME_MASTER: "دستش توی خود بازی باز است: کالا و ماهی می‌دهد، از زندان آزاد می‌کند، خانواده‌ها را درست می‌کند، بن و سکوت می‌کند. به سکه و پول دست نمی‌زند.",
  OPERATIONS_ADMIN: "شب‌های مبارزه، لیست انتظار و حساب بازیکن‌ها را می‌گرداند و اگر لازم شد مبارزه‌ها را نگه می‌دارد.",
  FINANCE_ADMIN: "واریز، برداشت و دفتر حساب سکه‌ها با اوست. هر جابه‌جایی پول فقط از راه دفتر حساب.",
  RISK_ADMIN: "دنبال تقلب و چندحسابی می‌گردد و بازیکن مشکوک را محدود یا بن می‌کند.",
  CONTENT_ADMIN: "بازار، مأموریت‌ها و رویدادهای آخر هفته را می‌چیند.",
  SUPPORT: "جواب بازیکن‌ها را می‌دهد. همه‌چیز را می‌بیند و یادداشت پشتیبانی می‌گذارد، ولی چیزی را عوض نمی‌کند.",
  MODERATOR: "چت‌ها را می‌خواند، پیام بد را پاک می‌کند، اسم زشت را عوض می‌کند و تا یک هفته سکوت می‌دهد.",
  READ_ONLY: "فقط می‌بیند. برای کسی که می‌خواهد گزارش بگیرد یا یاد بگیرد.",
};

/** Plain Persian for every permission, shown on the roles page. */
export const PERMISSION_LABELS: Record<Permission, string> = {
  "dashboard.view": "دیدن داشبورد",
  "users.view": "دیدن بازیکن‌ها",
  "users.view_sensitive": "دیدن اطلاعات حساس (کیف پول، تراکنش‌ها)",
  "users.invite": "دعوت بازیکن",
  "users.cancel_invite": "پس گرفتن دعوت",
  "users.suspend": "تعلیق حساب",
  "users.unsuspend": "برداشتن تعلیق",
  "waitlist.view": "دیدن لیست انتظار",
  "waitlist.invite": "دعوت گروهی از لیست انتظار",
  "penguins.view": "دیدن پنگوئن بازیکن",
  "inventory.view": "دیدن کوله‌پشتی",
  "grants.issue": "دادن آیتم",
  "marketplace.view": "دیدن بازار",
  "marketplace.manage": "تغییر بازار",
  "tasks.view": "دیدن مأموریت‌ها و رویدادها",
  "tasks.manage": "ساختن مأموریت و رویداد",
  "fights.view": "دیدن مبارزه‌ها",
  "fights.control": "نگه‌داشتن و ادامه‌ی شب مبارزه",
  "fights.emergency_stop": "توقف اضطراری مبارزه‌ها",
  "finance.view": "دیدن بخش مالی",
  "deposits.view": "دیدن واریزها",
  "ledger.view": "دیدن دفتر حساب",
  "ledger.adjust": "اصلاح دفتر حساب",
  "withdrawals.view": "دیدن برداشت‌ها",
  "withdrawals.approve": "تأیید یا رد برداشت",
  "risk.view": "دیدن تقلب‌ها",
  "risk.act": "اقدام روی تقلب",
  "analytics.view": "دیدن آمار",
  "system.view": "دیدن سلامت سرورها",
  "config.view": "دیدن تنظیمات",
  "config.publish": "انتشار تنظیمات",
  "emergency.execute": "دکمه‌های اضطراری",
  "audit.view": "دیدن کارنامه‌ی مدیرها",
  "admins.manage": "مدیریت مدیرها",
  "game.view": "دیدن دنیای بازی",
  "game.manage": "دست بردن در بازی (زندان، ساخت، خانواده، جایزه، دزدی)",
  "economy.goods": "دادن یا گرفتن ماهی و کالا",
  "sanctions.view": "دیدن بن‌ها و سکوت‌ها",
  "sanctions.mute": "سکوت دادن (تا یک هفته)",
  "sanctions.ban": "بن کردن و سکوت طولانی",
  "moderation.view": "خواندن چت‌ها",
  "moderation.act": "پاک کردن پیام و عوض کردن اسم",
};

/** Groups for the roles page. */
export const PERMISSION_GROUPS: { title: string; items: Permission[] }[] = [
  { title: "بازیکن‌ها", items: ["dashboard.view", "users.view", "users.view_sensitive", "users.invite", "users.cancel_invite", "users.suspend", "users.unsuspend", "waitlist.view", "waitlist.invite", "penguins.view", "inventory.view", "grants.issue"] },
  { title: "دنیای بازی", items: ["game.view", "game.manage", "economy.goods", "marketplace.view", "marketplace.manage", "tasks.view", "tasks.manage", "fights.view", "fights.control", "fights.emergency_stop"] },
  { title: "نظم و انضباط", items: ["sanctions.view", "sanctions.mute", "sanctions.ban", "moderation.view", "moderation.act", "risk.view", "risk.act"] },
  { title: "پول", items: ["finance.view", "deposits.view", "ledger.view", "ledger.adjust", "withdrawals.view", "withdrawals.approve"] },
  { title: "فنی و مدیریت", items: ["analytics.view", "system.view", "config.view", "config.publish", "emergency.execute", "audit.view", "admins.manage"] },
];
