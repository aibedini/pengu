/**
 * Persian text helpers for the admin console.
 *
 * Voice (docs/AI_GAME_GUIDE.md §13): plain, warm, everyday Persian. Say what a
 * button does and what happens after, like a colleague would. No jargon where a
 * normal word works; game words match the player app (apps/web/src/lib/fa.ts).
 */

export function num(n: number | null | undefined): string {
  return Math.trunc(Number(n ?? 0)).toLocaleString("fa-IR");
}

export function dateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("fa-IR", { year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function dateOnly(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("fa-IR", { year: "numeric", month: "long", day: "numeric" });
}

/** «۵ دقیقه پیش» / «۳ ساعت دیگر» */
export function relative(iso: string | null | undefined): string {
  if (!iso) return "—";
  const diff = (new Date(iso).getTime() - Date.now()) / 1000;
  const a = Math.abs(diff);
  const unit = a < 60 ? null : a < 3600 ? `${num(a / 60)} دقیقه` : a < 86400 ? `${num(a / 3600)} ساعت` : `${num(a / 86400)} روز`;
  if (!unit) return "همین الان";
  return diff < 0 ? `${unit} پیش` : `${unit} دیگر`;
}

export const goodName: Record<string, string> = {
  fish: "ماهی",
  ice: "یخ",
  pearls: "مروارید",
  contraband: "جنس قاچاق",
  arms: "اسلحه",
};

export function goodsLine(goods: Record<string, number> | null | undefined): string {
  const parts = Object.entries(goods ?? {})
    .filter(([, v]) => v)
    .map(([k, v]) => `${num(v)} ${goodName[k] ?? k}`);
  return parts.length ? parts.join("، ") : "هیچی";
}

const districtNames: Record<string, string> = {
  "Old Quarter": "محله قدیمی",
  "Pearl Row": "راسته مروارید",
  Dockside: "کنار اسکله",
  "Iron Yard": "حیاط آهن",
};
export const districtName = (n: string) => districtNames[n] ?? n;

export const buildingName: Record<string, string> = {
  headquarters: "ساختمان اصلی",
  stash_house: "انبار مخفی",
  fish_market: "ماهی‌فروشی",
  racket: "کارگاه",
  speakeasy: "کافه مخفی",
  union_hall: "پاتوق کارگرها",
  fixer_office: "دفتر پارتی",
  smuggler_dock: "اسکله قاچاق",
  night_crew: "بنّاهای شب‌کار",
  cold_storage: "سردخونه",
  counting_room: "اتاق حساب‌وکتاب",
};

export const heistName: Record<string, string> = {
  bank_truck: "ماشین پول بانک",
  pearl_vault: "گاوصندوق مروارید",
  arms_depot: "انبار اسلحه",
};

export const familyRoleName: Record<string, string> = { BOSS: "رئیس", UNDERBOSS: "معاون", MEMBER: "عضو" };

export const statusName: Record<string, string> = {
  OPEN: "باز",
  CLAIMED: "برده شد",
  EXPIRED: "تمام شد",
  PLANNING: "در حال چیدن",
  RUNNING: "در جریان",
  DONE: "تمام شد",
  CANCELLED: "لغو شد",
  BAN: "بن",
  MUTE: "سکوت",
  ACTIVE: "فعال",
  SUSPENDED: "معلق",
  WAITLISTED: "در صف",
  INVITED: "دعوت‌شده",
};

export const channelName: Record<string, string> = { dm: "پیام خصوصی", district: "چت محله", family: "چت باند" };

/** Audit action codes in plain words. Unknown codes fall back to the code itself. */
export const actionName: Record<string, string> = {
  ADMIN_INVITE_USER: "دعوت بازیکن",
  ADMIN_CANCEL_INVITE: "پس گرفتن دعوت",
  ADMIN_SUSPEND_USER: "تعلیق حساب",
  ADMIN_UNSUSPEND_USER: "برداشتن تعلیق",
  ADMIN_INVITE_WAITLIST: "دعوت گروهی",
  ADMIN_GRANT: "دادن آیتم",
  ADMIN_SCHEDULE_EVENT: "ساختن رویداد",
  ADMIN_CANCEL_EVENT: "لغو رویداد",
  ADMIN_FAMILY_EDIT: "ویرایش باند",
  ADMIN_FAMILY_KICK: "بیرون کردن از باند",
  ADMIN_FAMILY_BOSS: "عوض کردن رئیس باند",
  ADMIN_BOUNTY_CANCEL: "لغو جایزه‌ی سر",
  ADMIN_HEIST_CANCEL: "لغو سرقت",
  ADMIN_GOODS_ADJUST: "دادن یا گرفتن کالا",
  ADMIN_FINISH_BUILD: "تمام کردن ساخت",
  ADMIN_JAIL_RELEASE: "آزادی از زندان",
  ADMIN_HEAT_RESET: "صفر کردن حساسیت پلیس",
  ADMIN_RENAME_PLAYER: "عوض کردن اسم بازیکن",
  ADMIN_MUTE_PLAYER: "سکوت",
  ADMIN_UNMUTE_PLAYER: "برداشتن سکوت",
  ADMIN_BAN_PLAYER: "بن",
  ADMIN_UNBAN_PLAYER: "برداشتن بن",
  ADMIN_REMOVE_MESSAGE: "پاک کردن پیام",
  ADMIN_PROVISION: "ساختن مدیر",
  ADMIN_CHANGE_ROLE: "عوض کردن نقش مدیر",
};

/** Persian for server error messages the admin may see. */
export function errorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  const map: Record<string, string> = {
    "admin permission denied": "نقش شما اجازه‌ی این کار را ندارد.",
    "reason must be 3-2000 characters": "دلیل را بنویسید (دست‌کم چند کلمه).",
    "this player is not in jail": "این بازیکن الان زندان نیست.",
    "nothing is being built": "این بازیکن الان چیزی نمی‌سازد.",
    "this bounty is not open": "این جایزه دیگر باز نیست.",
    "this heist is already over": "این سرقت تمام شده است.",
    "make another member the boss first": "اول یک نفر دیگر را رئیس کنید، بعد رئیس قبلی را بیرون کنید.",
    "that player is not in this family": "این بازیکن عضو این باند نیست.",
    "that player is already the boss": "این بازیکن خودش رئیس است.",
    "another family already uses that name or tag": "یک باند دیگر همین اسم یا نشان را دارد.",
    "the player does not have that much to take": "بازیکن این‌قدر ندارد که کم کنید.",
    "this player has no hideout yet": "این بازیکن هنوز مخفیگاه ندارد.",
    "that name is taken": "این اسم را یکی دیگر برداشته.",
    "this sanction is no longer in force": "این تنبیه دیگر فعال نیست.",
    "a mute longer than a week needs sanctions.ban": "سکوت بیشتر از یک هفته یا همیشگی فقط از دست کسی برمی‌آید که اجازه‌ی بن دارد.",
    "this player has never done a job": "این بازیکن هنوز هیچ کاری نکرده که حساسیت داشته باشد.",
    "recent WebAuthn verification required": "برای این کار باید دوباره با کلید عبور تأیید کنید.",
    "resource not found": "پیدا نشد.",
  };
  return map[msg] ?? msg;
}
