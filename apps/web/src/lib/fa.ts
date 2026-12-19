/**
 * Persian text for the whole game.
 *
 * Voice: talk like a friendly person, not like a form or a translation.
 * Short, everyday words a kid and a grandma both get. Read docs/AI_GAME_GUIDE.md §13
 * before you add or change any line here.
 *
 * The API sends English names, descriptions and error messages. The UI never shows
 * them as they are: it looks the key up here and only falls back to the server text
 * when a key is missing (for example a new admin item nobody translated yet).
 */

import type { BuildingKey, CrewJob, EquipmentSlot, FavorKey, GoodKey, Rarity, TechBranch } from "./types";

// ---------- Numbers and time ----------

const faDigits = "۰۱۲۳۴۵۶۷۸۹";

/** Turns any Latin digits in a string into Persian digits. */
export function faDigitsOf(s: string | number): string {
  return String(s).replace(/[0-9]/g, (d) => faDigits[Number(d)]);
}

/** Whole number with Persian digits and thousands separator: 12500 -> ۱۲٬۵۰۰ */
export function num(n: number): string {
  return Math.floor(n).toLocaleString("fa-IR");
}

/**
 * Signed number for changes: +۵ / −۳.
 * Wrapped in a left-to-right isolate so the sign stays on the left of the
 * number inside Persian (right-to-left) text instead of jumping to its end.
 */
export function signed(n: number): string {
  if (n > 0) return `\u2066+${num(n)}\u2069`;
  if (n < 0) return `\u2066−${num(-n)}\u2069`;
  return num(0);
}

/** Short number: 1250 -> ۱٫۳ هزار, 2400000 -> ۲٫۴ میلیون */
export function short(n: number): string {
  const one = (x: number) => faDigitsOf(x.toFixed(1).replace(/\.0$/, "")).replace(".", "٫");
  if (n >= 1_000_000) return `${one(n / 1_000_000)} میلیون`;
  if (n >= 10_000) return `${num(Math.round(n / 1000))} هزار`;
  if (n >= 1_000) return `${one(n / 1000)} هزار`;
  return num(n);
}

/** 3725 -> «۱ ساعت و ۲ دقیقه», 45 -> «۴۵ ثانیه» */
export function duration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return m > 0 ? `${num(h)} ساعت و ${num(m)} دقیقه` : `${num(h)} ساعت`;
  if (m > 0) return s % 60 > 0 ? `${num(m)} دقیقه و ${num(s % 60)} ثانیه` : `${num(m)} دقیقه`;
  return `${num(s)} ثانیه`;
}

/** Time left until an ISO date, or null when it has passed. */
export function timeLeft(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return null;
  return duration(Math.ceil(ms / 60000) * 60);
}

/** «۵ دقیقه پیش» style. */
export function ago(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "همین الان";
  if (s < 3600) return `${num(s / 60)} دقیقه پیش`;
  if (s < 86400) return `${num(s / 3600)} ساعت پیش`;
  if (s < 86400 * 7) return `${num(s / 86400)} روز پیش`;
  return dateFa(iso);
}

/** Persian calendar date: ۱۴ آذر */
export function dateFa(iso: string): string {
  return new Date(iso).toLocaleDateString("fa-IR", { day: "numeric", month: "long" });
}

/** Persian calendar date and time: ۱۴ آذر، ۲۱:۳۰ */
export function dateTimeFa(iso: string): string {
  return new Date(iso).toLocaleString("fa-IR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
}

/** Clock time: ۲۳:۵۹ */
export function clockFa(iso: string): string {
  return new Date(iso).toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit" });
}

// ---------- Goods ----------

export const goodName: Record<GoodKey, string> = {
  fish: "ماهی",
  ice: "یخ",
  pearls: "مروارید",
  contraband: "جنس قاچاق",
  arms: "اسلحه",
};

/** «۳۰۰ ماهی»، «۲ هزار یخ» */
export function goodAmount(key: GoodKey | string, amount: number): string {
  return `${short(amount)} ${goodName[key as GoodKey] ?? key}`;
}

/** List of goods for loot lines: «۳۰۰ ماهی و ۵۰ یخ», or «هیچی» when empty. */
export function goodsList(goods: Record<string, number>): string {
  const parts = Object.entries(goods)
    .filter(([, v]) => v > 0)
    .map(([k, v]) => goodAmount(k, v));
  if (parts.length === 0) return "هیچی";
  if (parts.length === 1) return parts[0];
  return `${parts.slice(0, -1).join("، ")} و ${parts[parts.length - 1]}`;
}

// ---------- City ----------

/** District names come from the database in English; these are the Persian ones. */
const districtNames: Record<string, string> = {
  "Old Quarter": "محله قدیمی",
  "Pearl Row": "راسته مروارید",
  Dockside: "کنار اسکله",
  "Iron Yard": "حیاط آهن",
};

export function districtName(name: string): string {
  return districtNames[name] ?? name;
}

// ---------- Hideout buildings ----------

export const buildingName: Record<BuildingKey, string> = {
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
  gym: "باشگاه",
  garage: "گاراژ",
  armory: "اسلحه‌خونه",
  bunker: "پناهگاه",
  law_office: "دفتر وکیل",
  watchtower: "برج دیده‌بانی",
  pawn_shop: "سمساری",
  print_shop: "چاپخونه",
  radio_room: "اتاق بی‌سیم",
  clinic: "درمونگاه",
};

/** What the building is, in one easy line. */
export const buildingAbout: Record<BuildingKey, string> = {
  headquarters: "خونه‌ی اصلی خانواده. هیچ ساختمونی نمی‌تونه ازش بالاتر بره.",
  stash_house: "یه جای قایمکی زیر کف خونه برای نگه داشتن جنس.",
  fish_market: "یه مغازه‌ی آبرومند که برات ماهی درمیاره.",
  racket: "کار اصلی محله رو می‌چرخونه و جنس محله رو تولید می‌کنه.",
  speakeasy: "یه کافه‌ی پشتی که اهل محله ماهی‌هاشون رو اونجا خرج می‌کنن.",
  union_hall: "کارگرهای محله اینجا جمع می‌شن و برای تو کار می‌کنن.",
  fixer_office: "یکی که می‌دونه به کدوم مأمور باید پول داد.",
  smuggler_dock: "قایق‌هایی که شب‌ها بی‌سروصدا جنس میارن.",
  night_crew: "بنّاهایی که شب کار می‌کنن و سؤال نمی‌پرسن.",
  cold_storage: "یه فریزر بزرگ کنار اسکله. جاش زیاده ولی قایم نیست.",
  counting_room: "حسابدارهای پنگوئن که می‌دونن هر ماهی کجا رفته.",
  gym: "کیسه‌بوکس، رینگ و یه مربی که هیچ‌وقت نمی‌خنده.",
  garage: "ماشین‌های تندرو با پلاک تقلبی.",
  armory: "یه اتاق قفل‌شده که هیچ‌کس ازش حرف نمی‌زنه.",
  bunker: "در آهنی، کیسه‌شن و یه راه فرار از پشت.",
  law_office: "وکیل‌های کت‌وشلواری که نیروهات رو از دردسر درمیارن.",
  watchtower: "یه پشت‌بوم که همه‌ی کوچه‌ها ازش پیداست.",
  pawn_shop: "هرچی بیاری می‌خره، هیچی نمی‌پرسه.",
  print_shop: "اعلامیه، پوستر و گاهی هم یه مدرک جعلی.",
  radio_room: "هدفون، بی‌سیم پلیس و کلی چایی.",
  clinic: "دکتری که زخم‌ها رو می‌دوزه و هیچ‌وقت به پلیس زنگ نمی‌زنه.",
};

/** What one level gives you. Keep in sync with apps/api/internal/hideout/catalog.go. */
export const buildingEffect: Record<BuildingKey, string> = {
  headquarters: "بقیه‌ی ساختمون‌ها تا سطح همین ساختمون می‌تونن بالا برن.",
  stash_house: "هر سطح: جای ۳٬۰۰۰ تا بیشتر برای هر جنس.",
  fish_market: "هر سطح: ساعتی ۴۰ ماهی بیشتر.",
  racket: "هر سطح: ساعتی ۲۵ تا بیشتر از جنس محله.",
  speakeasy: "هر سطح: ۳٪ ماهی بیشتر، تا سقف ۹۰٪.",
  union_hall: "هر سطح: ۳٪ جنس محله‌ی بیشتر، تا سقف ۹۰٪.",
  fixer_office: "هر سطح: ساختن ۱٪ ماهی کمتر می‌خواد، تا ۵۰٪.",
  smuggler_dock: "هر سطح: ساختن ۱٪ جنس محله‌ی کمتر می‌خواد، تا ۵۰٪.",
  night_crew: "هر سطح: ساختن ۲٪ زودتر تموم می‌شه، تا ۴۰٪.",
  cold_storage: "هر سطح: جای ۵٬۰۰۰ تا بیشتر برای هر جنس.",
  counting_room: "هر سطح: ساعتی ۱۰ فوت‌وفن بیشتر. با فوت‌وفن ترفند یاد می‌گیری.",
  gym: "هر سطح: حمله و دفاع نیروهات ۱٪ بیشتر، تا ۳۰٪.",
  garage: "هر سطح: جا برای ۵ راننده. راننده‌ها کلی جنس با خودشون برمی‌گردونن.",
  armory: "هر سطح: جا برای ۵ تیرانداز. تیرانداز محکم می‌زنه ولی دفاعش ضعیفه.",
  bunker: "هر سطح: جا برای ۵ محافظ و ۵٪ دفاع بیشتر، تا ۵۰٪.",
  law_office: "هر سطح: جا برای ۲ وکیل. وکیل‌ها تلفات دعوا و داغی دستبرد رو کم می‌کنن.",
  watchtower: "هر سطح: موقع جاسوسی و گرفتن جاسوس، مثل ۲ دیده‌بان بیشتر حساب می‌شه.",
  pawn_shop: "هر سطح: ۵٪ جنس بیشتر از دستبرد و باندهای خیابونی، تا ۵۰٪.",
  print_shop: "هر سطح: ساعتی ۱۵ فوت‌وفن بیشتر.",
  radio_room: "مأموریت‌های سخت‌تر جاسوسی رو باز می‌کنه. هر سطح: ۲٪ ضربه‌ی بیشتر به رئیس محله، تا ۴۰٪.",
  clinic: "هر سطح: ۵٪ از نیروهایی که تو دعوا از دست می‌دی برمی‌گردن، تا ۵۰٪.",
};

// ---------- Tricks (research) ----------

export const branchName: Record<TechBranch, string> = {
  streets: "کار خیابونی",
  brains: "زرنگی",
  docks: "اسکله",
  muscle: "زور و بازو",
};

interface TechText {
  name: string;
  about: string;
  effect: string;
}

/** Keep in sync with apps/api/internal/hideout/research.go. */
const techs: Record<string, TechText> = {
  protection_money: {
    name: "حق حساب",
    about: "هر مغازه‌ی محله هر هفته یه چیزی می‌ده.",
    effect: "ماهی ۵٪ بیشتر میاد.",
  },
  prohibition: {
    name: "جنس ممنوعه",
    about: "شهر یه چیزایی رو ممنوع کرده. خانواده بازم می‌فروشه.",
    effect: "کافه مخفی باز می‌شه.",
  },
  labor_organizing: {
    name: "جمع کردن کارگرها",
    about: "کارگرها دور هم جمع می‌شن، خانواده هم پشتشونه.",
    effect: "پاتوق کارگرها باز می‌شه.",
  },
  cooked_books: {
    name: "دفتر دوبل",
    about: "دو تا دفتر حساب: یکی برای مأمور مالیات، یکی برای رئیس.",
    effect: "ماهی و جنس محله ۱۰٪ بیشتر میاد.",
  },
  ledgers: {
    name: "دفترچه",
    about: "همه چی رو بنویس، بعد دفترچه رو قایم کن.",
    effect: "فوت‌وفن ۱۰٪ بیشتر میاد.",
  },
  bribery: {
    name: "رشوه",
    about: "یاد می‌گیری کدوم مأمور پول می‌گیره، کدوم ماهی.",
    effect: "دفتر پارتی باز می‌شه.",
  },
  off_the_books: {
    name: "کار زیرزیرکی",
    about: "کارهایی که انگار هیچ‌وقت انجام نشدن.",
    effect: "بنّاهای شب‌کار باز می‌شن.",
  },
  franchise: {
    name: "شعبه زدن",
    about: "اسم خانواده تو محله‌های دیگه هم در باز می‌کنه.",
    effect: "می‌تونی یه مخفیگاه دوم تو یه محله‌ی دیگه بزنی.",
  },
  think_tank: {
    name: "اتاق فکر",
    about: "باهوش‌ترین پنگوئن‌های شهر برات فکر می‌کنن.",
    effect: "فوت‌وفن ۲۰٪ بیشتر میاد.",
  },
  loose_floorboards: {
    name: "کف‌پوش لق",
    about: "زیر کف همیشه یه جای خالی پیدا می‌شه.",
    effect: "انبار ۱۰٪ جای بیشتری داره.",
  },
  night_boats: {
    name: "قایق‌های شبونه",
    about: "موتور خاموش، چراغ خاموش، بار رسید.",
    effect: "اسکله قاچاق باز می‌شه.",
  },
  refrigeration: {
    name: "یخچال",
    about: "ماهی رو یخ بیشتر سالم می‌مونه. بقیه چیزا هم همین‌طور.",
    effect: "سردخونه باز می‌شه.",
  },
  bulk_deals: {
    name: "خرید عمده",
    about: "کل کامیون رو بخر، نه یه جعبه.",
    effect: "ساختن ۵٪ ارزون‌تر می‌شه.",
  },
  fence: { name: "مال‌خر", about: "یه رفیق که جنس داغ رو به ماهی سرد تبدیل می‌کنه.", effect: "سمساری باز می‌شه." },
  black_market: { name: "بازار سیاه", about: "یه بازار کامل که رو هیچ نقشه‌ای نیست.", effect: "ماهی و جنس محله ۱۵٪ بیشتر میاد." },
  printing_press: { name: "دستگاه چاپ", about: "هرچی بشه چاپش کرد، می‌شه فروختش.", effect: "چاپخونه باز می‌شه." },
  empire: { name: "امپراتوری", about: "یه محله یعنی خانواده. سه تا محله یعنی امپراتوری.", effect: "می‌تونی مخفیگاه سوم بزنی." },
  mastermind_plan: { name: "نقشه‌ی بی‌نقص", about: "نقشه‌ای که نقشه‌ی دوم و سوم و چهارم هم داره.", effect: "فوت‌وفن ۲۵٪ بیشتر میاد." },
  dynasty: { name: "خاندان", about: "اسم خانواده از همه‌ی آدم‌هاش بیشتر عمر می‌کنه.", effect: "می‌تونی مخفیگاه چهارم بزنی." },
  watch_posts: { name: "پست نگهبانی", about: "سر هر کوچه یه بچه با سوت.", effect: "برج دیده‌بانی باز می‌شه." },
  deep_vaults: { name: "گاوصندوق عمیق", about: "بکن پایین. بازم بکن.", effect: "انبار ۲۰٪ بزرگ‌تر و ۵۰۰ تا از هر جنس از دستبرد در امان." },
  customs_contacts: { name: "آشنا تو گمرک", about: "مأمور بندر حالا پسرخاله‌ست.", effect: "ساختن ۱۰٪ زودتر تموم می‌شه." },
  street_training: { name: "تمرین خیابونی", about: "به نیروها یاد بده درست مشت بزنن.", effect: "حمله ۱۰٪ بیشتر. باشگاه باز می‌شه." },
  getaway_cars: { name: "ماشین فرار", about: "هیچ‌کس پنگوئنِ تو ماشین تندرو رو نمی‌گیره.", effect: "گاراژ و راننده‌ها باز می‌شن." },
  fortify: { name: "سنگربندی", about: "کیسه‌شن، در آهنی، یه سگ که هیچ‌وقت نمی‌خوابه.", effect: "دفاع ۱۰٪ بیشتر. پناهگاه و محافظ‌ها باز می‌شن." },
  gunsmith: { name: "اسلحه‌ساز", about: "یه پنگوئن پیر که هرچی شلیک کنه رو درست می‌کنه.", effect: "اسلحه‌خونه و تیراندازها باز می‌شن." },
  wiretap: { name: "شنود", about: "هر تلفن محله یه شنونده‌ی دوم داره.", effect: "اتاق بی‌سیم باز می‌شه." },
  street_doctor: { name: "دکتر محله", about: "بخیه بدون سؤال.", effect: "درمونگاه باز می‌شه." },
  legal_team: { name: "تیم وکلا", about: "سه تا وکیل و شماره‌ی یه قاضی.", effect: "دفتر وکیل و وکیل‌ها باز می‌شن." },
  iron_discipline: { name: "انضباط آهنی", about: "هیچ‌کس فرار نمی‌کنه. هیچ‌کس لو نمی‌ده.", effect: "حمله و دفاع ۱۵٪ بیشتر." },
};

export function techText(t: { key: string; name: string; description: string; effect: string }): TechText {
  return techs[t.key] ?? { name: t.name, about: t.description, effect: t.effect };
}

export function techName(key: string, fallback = key): string {
  return techs[key]?.name ?? fallback;
}

// ---------- Crew ----------

export const jobName: Record<CrewJob, string> = {
  fishers: "ماهیگیرها",
  runners: "کارگرها",
  accountants: "حسابدارها",
  muscle: "قلدرها",
  lookouts: "دیده‌بان‌ها",
  shooters: "تیراندازها",
  bodyguards: "محافظ‌ها",
  drivers: "راننده‌ها",
  lawyers: "وکیل‌ها",
};

/** One line on what each fighting job is good at. */
export const jobAbout: Partial<Record<CrewJob, string>> = {
  muscle: "همه‌کاره: هم حمله، هم دفاع، هم یه کم جنس میاره.",
  shooters: "حمله‌ی خیلی قوی، دفاع ضعیف. اسلحه‌خونه لازمه.",
  bodyguards: "دفاع خیلی قوی، به درد حمله نمی‌خوره. پناهگاه لازمه.",
  drivers: "تو دعوا کاری نمی‌کنن ولی کلی جنس با خودشون برمی‌گردونن. گاراژ لازمه.",
  lawyers: "هر وکیل ۳٪ تلفات دعوا رو کم می‌کنه (تا ۶۰٪) و داغی دستبرد رو هم. دفتر وکیل لازمه.",
  lookouts: "برای جاسوسی و گرفتن جاسوس.",
};

// ---------- Godfather ----------

interface FavorText {
  name: string;
  about: string;
}

/** Keep in sync with apps/api/internal/hideout/godfather.go. */
const favors: Record<FavorKey, FavorText> = {
  tribute: {
    name: "باج",
    about: "مغازه‌های شهر احترام می‌ذارن: ۳۰۰ ماهی، به‌علاوه‌ی ۱۰۰ تا برای هر سطح ساخت‌وساز محله.",
  },
  shield: {
    name: "امان‌نامه",
    about: "کسی جرئت نمی‌کنه به رفیق پدرخوانده دست بزنه: همه‌ی مخفیگاه‌هات ۱۲ ساعت از دستبرد در امانن.",
  },
  recruits: {
    name: "نیروی تازه",
    about: "ده تا پنگوئن جوون می‌خوان برات کار کنن: ۱۰ نیروی بیشتر، تا جایی که جا داری.",
  },
};

export function favorText(f: { key: FavorKey; name: string; description: string }): FavorText {
  return favors[f.key] ?? { name: f.name, about: f.description };
}

// ---------- Mentor (عمو یخی) ----------

export const mentorName = "عمو یخی";

interface StepText {
  title: string;
  line: string;
  /** What the player must do, as a plain instruction. */
  goal: string;
}

/** Keep in sync with apps/api/internal/progress/mentor.go. */
const mentorSteps: Record<string, StepText> = {
  fish_market: {
    title: "یه مغازه بزن",
    line: "هر خانواده‌ای یه کاسبی آبرومند لازم داره. ماهی خرج همه چی رو می‌ده.",
    goal: "تو مخفیگاهت یه ماهی‌فروشی بساز.",
  },
  headquarters_2: {
    title: "ساختمان اصلی رو بزرگ کن",
    line: "ساختمان اصلی که بزرگ‌تر بشه، بقیه‌ی ساختمون‌ها هم می‌تونن بزرگ بشن.",
    goal: "ساختمان اصلی رو به سطح ۲ برسون.",
  },
  counting_room: {
    title: "حساب‌وکتاب راه بنداز",
    line: "خانواده‌ی زرنگ می‌بره. حسابدارها فوت‌وفن درمیارن، با فوت‌وفن ترفند یاد می‌گیری.",
    goal: "یه اتاق حساب‌وکتاب بساز.",
  },
  research: {
    title: "اولین ترفند",
    line: "فوت‌وفنت رو خرج کن. هر ترفند خانواده رو برای همیشه قوی‌تر می‌کنه.",
    goal: "اولین ترفندت رو یاد بگیر.",
  },
  streak: {
    title: "هر روز سر بزن",
    line: "رئیسی که هر روز میاد، هر روز هم جایزه می‌گیره.",
    goal: "جایزه‌ی امروزت رو از صفحه‌ی خونه بگیر.",
  },
  hire: {
    title: "نیرو بگیر",
    line: "ساختمون‌ها خودشون کار نمی‌کنن. چند تا پنگوئن استخدام کن.",
    goal: "۵ تا نیرو تو یه مخفیگاه داشته باش.",
  },
  assign: {
    title: "بفرستشون سر کار",
    line: "پنگوئن بیکار فقط می‌خوره و می‌خوابه. بهشون کار بده.",
    goal: "به ۵ تا از نیروهات کار بده.",
  },
  donate: {
    title: "به محله کمک کن",
    line: "محله تیم توئه. به ساخت‌وساز محله کمک کنی، همه بیشتر درمیارن.",
    goal: "۱۰۰ ماهی به ساخت‌وساز محله بده.",
  },
  trade: {
    title: "معامله کن",
    line: "محله‌ی تو فقط یه جنس درمیاره. بقیه رو از بازار بخر یا بفروش.",
    goal: "تو بازار جنس بخر یا بفروش.",
  },
  district_chat: {
    title: "با هم‌محله‌ای‌ها آشنا شو",
    line: "امشب کل محله با هم می‌جنگه. یه سلام بده و نقشه‌ی امشب رو بچینین.",
    goal: "تو گپ محله یه پیام بنویس.",
  },
};

export function mentorStep(s: { key: string; title: string; line?: string; goal?: string }): StepText {
  return mentorSteps[s.key] ?? { title: s.title, line: s.line ?? "", goal: s.goal ?? "" };
}

// ---------- Ranks and medals ----------

export const rankName: Record<string, string> = {
  associate: "تازه‌وارد",
  soldier: "سرباز",
  capo: "سرگروه",
  consigliere: "مشاور",
  underboss: "معاون",
  boss: "رئیس",
  godfather: "پدرخوانده",
};

interface MedalText {
  title: string;
  about: string;
}

/** Keep in sync with apps/api/internal/progress/progress.go. */
const medals: Record<string, MedalText> = {
  first_words: { title: "اولین حرف", about: "اولین پیامت رو بفرست." },
  first_brick: { title: "اولین آجر", about: "اولین ساختمونت رو شروع کن." },
  headquarters_5: { title: "پاتوق محکم", about: "ساختمان اصلی رو به سطح ۵ برسون." },
  made_man: { title: "خودی", about: "به سطح ۳ برس و سرباز شو." },
  capo: { title: "سرگروه", about: "به سطح ۶ برس." },
  first_blood: { title: "اولین برد", about: "اولین دعوای شبونه رو ببر." },
  enforcer: { title: "بزن‌بهادر", about: "۱۰ تا دعوای شبونه رو ببر." },
  turf_king: { title: "شاه محله", about: "برای محله‌ای بجنگ که شهر دستشه." },
  turf_dynasty: { title: "سلسله", about: "۵ بار با محله‌ت جنگ محله‌ها رو ببر." },
  loyal_7: { title: "پایه", about: "۷ روز پشت سر هم سر بزن." },
  new_turf: { title: "محله‌ی تازه", about: "خانواده‌ت رو ببر یه محله‌ی دیگه." },
  bright_idea: { title: "فکر بکر", about: "اولین ترفندت رو یاد بگیر." },
  mastermind: { title: "مغز متفکر", about: "۸ تا ترفند یاد بگیر." },
  patron: { title: "خیّر محله", about: "۱٬۰۰۰ ماهی به ساخت‌وساز محله بده." },
  first_deal: { title: "اولین معامله", about: "تو بازار جنس بخر یا بفروش." },
  full_house: { title: "خونه‌ی شلوغ", about: "۲۰ تا نیرو تو یه مخفیگاه داشته باش." },
  first_heist: { title: "اولین دستبرد", about: "اولین دستبردت رو ببر." },
  eyes_everywhere: { title: "چشم همه‌جا", about: "اولین خبر جاسوسی رو بیار." },
  street_regular: { title: "بچه‌محل", about: "۵۰ تا دعوای کوچه بکن." },
  veteran: { title: "کهنه‌کار", about: "۵۰ تا دعوای شبانه بکن." },
  front_liner: { title: "سینه‌سپر", about: "۵ بار تو خط مقدم محله‌ت وایسا." },
  revenge_served: { title: "حساب صاف شد", about: "یه حساب‌کشی رو ببر." },
  city_league: { title: "گنده‌لات", about: "تو یه فصل برس به لیگ شهر." },
  decorated: { title: "مدال‌دار", about: "جایزه‌ی آخر یه فصل رو بگیر." },
  mission_10: { title: "زنبور کارگر", about: "جایزه‌ی ۱۰ تا مأموریت رو بگیر." },
};

/** Unlock ladder for new fighters. */
export const unlockText: Record<string, { name: string; how: (left: number) => string; done: string }> = {
  FEINT: {
    name: "کارت فریب",
    how: (left) => `${num(left)} تا دعوای کوچه‌ی دیگه بکن تا کارت فریب باز بشه.`,
    done: "کارت فریب باز شد! حالا می‌تونی گارد حریف رو دور بزنی.",
  },
  FINISHERS: {
    name: "همه‌ی ضربه‌های آخر",
    how: (left) => `${num(left)} تا دعوای کوچه‌ی دیگه بکن (یا یه شب دعوا کن) تا همه‌ی ضربه‌های آخر باز بشه.`,
    done: "همه‌ی ضربه‌های آخر باز شد! حالا خودت انتخاب کن کی بزنی.",
  },
};

/** Fight missions, by key (progress/target are filled in by the page). */
export const missionText: Record<string, string> = {
  street_3: "۳ تا دعوای کوچه بکن",
  sandbox_1: "یه بار نقشه‌ت رو تو تمرین امتحان کن",
  street_win_2: "۲ تا دعوای کوچه رو ببر",
  night_3: "۳ شب دعوا کن",
  night_win_2: "۲ تا دعوای شبانه رو ببر",
  street_15: "۱۵ تا دعوای کوچه بکن",
  turf_win: "با محله‌ت یه جنگ محله رو ببر",
  front_line: "یه شب تو خط مقدم محله‌ت باش",
  revenge_win: "یه حساب‌کشی رو ببر",
  weekly_chest: "جایزه‌ی ۴ تا مأموریت هفتگی رو بگیر",
};

/** Where to go to make progress on a mission. */
export const missionHref: Record<string, string> = {
  street_3: "/street",
  sandbox_1: "/battle/plan",
  street_win_2: "/street",
  night_3: "/battle",
  night_win_2: "/battle/plan",
  street_15: "/street",
  turf_win: "/war",
  front_line: "/war",
  revenge_win: "/war",
};

export function medalText(key: string, fallbackTitle: string, fallbackAbout = ""): MedalText {
  return medals[key] ?? { title: fallbackTitle, about: fallbackAbout };
}

// ---------- Daily tasks (admin can add more; unknown keys show server text) ----------

const tasks: Record<string, MedalText> = {
  open_intel: { title: "خبر امشب رو بخون", about: "ببین حریف امشبت کیه و چی داره." },
  review_replay: { title: "دعوای قبلی رو ببین", about: "فیلم آخرین دعوات رو ببین." },
  configure_loadout: { title: "وسایلت رو بچین", about: "قبل از قفل شدن، حداقل یه وسیله رو عوض کن یا بپوش." },
  training: { title: "تمرین", about: "۳ تا تمرین انجام بده." },
  visit_market: { title: "یه سر به فروشگاه بزن", about: "جنس‌های امروز فروشگاه رو ببین." },
};

export function taskText(key: string, fallbackTitle: string, fallbackAbout = ""): MedalText {
  return tasks[key] ?? { title: fallbackTitle, about: fallbackAbout };
}

// ---------- Penguin gear ----------

export const slotName: Record<EquipmentSlot, string> = {
  HEAD: "کلاه",
  BODY: "لباس",
  GADGET: "ابزار",
  TACTIC: "ترفند دعوا",
};

export const rarityName: Record<Rarity, string> = {
  COMMON: "معمولی",
  RARE: "کمیاب",
  EPIC: "خفن",
  LEGENDARY: "افسانه‌ای",
};

const items: Record<string, { name: string; effect?: string }> = {
  "Frost Helm": { name: "کلاه یخی" },
  "Aurora Visor": { name: "عینک شفق" },
  "Blizzard Crown": { name: "تاج کولاک", effect: "تو هر دعوا، اولین ضدحمله رو برمی‌گردونه سمت خودش." },
  Nightmail: { name: "زره شب" },
  "Glacier Plate": { name: "زره یخچالی" },
  "Emperor's Shroud": { name: "شنل امپراتور", effect: "تو هر دعوا، اولین طلسم روش اثر نمی‌کنه." },
  "Ice Lantern": { name: "فانوس یخی" },
  "Snowglobe of Whispers": { name: "گوی برفی پچ‌پچ", effect: "هر دعوا رو یه قدم جلوتر شروع می‌کنی." },
  "Slipstream Feint": { name: "جاخالی سریع", effect: "اولین حمله‌ت تو هر دعوا رو نمی‌شه جواب داد." },
  "Frozen Bulwark": { name: "سنگر یخی", effect: "وقتی دفاع می‌کنی، یه کم هم جون می‌گیری." },
  "Peck Order": { name: "قانون نوک", effect: "بردهای پشت سر هم امتیاز بیشتری می‌دن." },
};

export function itemName(name: string): string {
  return items[name]?.name ?? name;
}

export function itemEffect(name: string, effect: string | null | undefined): string | null {
  return items[name]?.effect ?? effect ?? null;
}

export const statName = {
  power: "زور",
  guard: "دفاع",
  speed: "سرعت",
  tactics: "زرنگی",
} as const;

// ---------- Errors ----------

/**
 * One message per API error code. Say what happened and what to do next,
 * like a friend would. Never blame the player.
 */
const errors: Record<string, string> = {
  NETWORK: "به سرور نرسیدیم. اینترنتت رو چک کن و دوباره امتحان کن.",
  UNKNOWN: "یه مشکلی پیش اومد. یه بار دیگه امتحان کن.",
  INTERNAL: "یه مشکلی از طرف ما پیش اومد. چند لحظه دیگه دوباره امتحان کن.",
  UNAUTHORIZED: "باید دوباره وارد بشی.",
  FORBIDDEN: "اجازه‌ی این کار رو نداری.",
  NOT_FOUND: "اینی که دنبالشی پیدا نشد.",
  INVALID_REQUEST: "یه چیزی درست وارد نشده. یه نگاه بنداز و دوباره بزن.",
  RATE_LIMITED: "یه کم آروم‌تر! چند ثانیه صبر کن، بعد دوباره بزن.",
  CONFLICT: "همین الان یه چیزی عوض شد. صفحه رو تازه کن و دوباره امتحان کن.",
  DUPLICATE_REQUEST: "این کار رو همین الان انجام دادی.",
  ACCOUNT_RESTRICTED: "حسابت فعلاً محدود شده. با پشتیبانی حرف بزن.",
  ACCOUNT_BANNED: "حسابت به خاطر زیر پا گذاشتن قانون‌های بازی بسته شده. اگه فکر می‌کنی اشتباه شده، به پشتیبانی پیام بده.",
  MUTED: "فعلاً نمی‌تونی پیام بفرستی. یه مدت که بگذره دوباره باز می‌شه.",
  STEP_UP_REQUIRED: "برای این کار باید یه بار دیگه خودت رو تأیید کنی.",
  USERNAME_TAKEN: "این اسم رو یکی دیگه برداشته. یه اسم دیگه امتحان کن.",
  INVALID_REFERRAL: "این کد معرف درست نیست.",
  WAITLIST_ONLY: "فعلاً فقط با دعوت‌نامه می‌شه اومد. تو صف انتظاری.",
  // money
  INSUFFICIENT_FUNDS: "سکه‌ت کافی نیست.",
  PRICE_CHANGED: "قیمت عوض شد. یه بار دیگه نگاه کن.",
  INVALID_ADDRESS: "این آدرس کیف پول درست نیست. دوباره نگاهش کن.",
  INVALID_DEPOSIT: "این واریز پیدا نشد یا درست نیست.",
  DEPOSIT_ALREADY_CREDITED: "این واریز قبلاً به حسابت اومده.",
  CHAIN_VERIFICATION_UNAVAILABLE: "الان نمی‌تونیم واریز رو چک کنیم. چند دقیقه دیگه دوباره امتحان کن.",
  // penguin and fights
  ALREADY_OWNED: "اینو از قبل داری.",
  ITEM_NOT_IN_CATALOG: "این وسیله دیگه تو فروشگاه نیست.",
  NON_CASH_ITEM: "این وسیله با سکه فروخته نمی‌شه.",
  LOADOUT_LOCKED: "وسایل امشب قفل شده. فردا می‌تونی عوضشون کنی.",
  TASK_ALREADY_COMPLETED: "این کار رو امروز انجام دادی.",
  ALREADY_CLAIMED: "جایزه‌ش رو قبلاً گرفتی.",
  CARD_LOCKED: "این هنوز برات باز نشده. چند تا دعوای کوچه بکن تا باز بشه.",
  MISSION_NOT_READY: "هنوز این مأموریت تموم نشده. یه کم دیگه مونده!",
  ALREADY_ACTIVE: "این از قبل روشنه.",
  // hideout
  INSUFFICIENT_RESOURCES: "جنس کافی نداری. یه کم صبر کن تا جمع بشه.",
  BUILD_QUEUE_BUSY: "بنّاها سرشون شلوغه. بذار ساختمون قبلی تموم بشه.",
  REQUIREMENT_NOT_MET: "هنوز شرایطش جور نیست. ببین چی کم داری.",
  MOVE_COOLDOWN: "تازه اسباب‌کشی کردی. یه مدت دیگه می‌تونی دوباره جابه‌جا بشی.",
  NOT_IN_FAMILY: "تو هیچ باندی نیستی.",
  ALREADY_IN_FAMILY: "الان تو یه باندی. اول از اون بیا بیرون.",
  NAME_TAKEN: "این اسم یا نشان مال یه باند دیگه‌ست. یکی دیگه بذار.",
  LEVEL_TOO_LOW: "هنوز سطحت برای این کار کمه.",
  FAMILY_FULL: "این باند پره.",
  WRONG_DISTRICT: "این باند مال یه محله‌ی دیگه‌ست.",
  NOT_ALLOWED: "این کار از دستت برنمیاد.",
  BOSS_MUST_HAND_OVER: "قبل از رفتن، یکی دیگه رو رئیس باند کن.",
  NO_BUILD: "الان چیزی نمی‌سازی.",
  ALREADY_ASKED: "برای همین ساخت قبلاً کمک خواستی.",
  ALREADY_HELPED: "به این یکی قبلاً کمک کردی.",
  HEIST_BUSY: "باندت الان یه سرقت در جریان داره.",
  NO_HEIST: "الان سرقتی در کار نیست.",
  SEAT_TAKEN: "این نقش پر شده. یه نقش دیگه بگیر.",
  CREW_SHORT: "هنوز همه‌ی جاها پر نشده.",
  HEIST_COOLDOWN: "روزی یه سرقت. فردا دوباره.",
  JAILED: "الان زندانی. صبر کن وقتت تموم شه یا وثیقه بده.",
  NO_ENERGY: "انرژیت تموم شده. هر نیم ساعت یکی پر می‌شه.",
  LOCKED: "این فصل هنوز قفله. فصل قبلی رو تموم کن.",
  NOT_IN_JAIL: "زندان نیست.",
  NOT_ELIGIBLE: "فقط رو سر کسی می‌تونی جایزه بذاری که شب باهات دعوا کرده یا به مخفیگاهت دستبرد زده.",
  DAILY_LIMIT: "برای امروز بسه. فردا دوباره بیا.",
  ALREADY_TRIED: "امروز یه بار سراغ این یکی رفتی. فردا دوباره شانست رو امتحان کن.",
  ALREADY_PLACED: "رو سر این یکی قبلاً جایزه گذاشتی.",
  NO_BOUNTY: "دیگه جایزه‌ای رو سر این نیست. شاید یکی زودتر شکارش کرده.",
  TARGET_TOO_WEAK: "این یکی خیلی از تو ضعیف‌تره. برو سراغ هم‌قدّ خودت.",
  TOO_MANY: "رفیق‌هات به ۲۰۰ تا رسیده. اول یکی رو بردار.",
  LEAVE_FAMILY_FIRST: "تا وقتی تو باندی، نمی‌تونی محله عوض کنی. اول از باند بیا بیرون.",
  DISTRICT_FULL: "این محله دیگه جا نداره. نزدیک نصف دعواکن‌های شهر مال همین‌جان. یه محله‌ی دیگه رو انتخاب کن.",
  RIVALRY_NOT_ALLOWED: "فقط برای دعوای شبی که باختی می‌تونی حساب‌کشی بخوای.",
  RIVALRY_TOO_SOON: "تو این دو هفته یه بار با این حریف حساب‌کشی داشتی. بذار بعداً.",
  WORKS_MAXED: "ساخت‌وساز محله به آخرش رسیده.",
  OFFER_GONE: "یکی زودتر این جنس رو خرید یا آگهی برداشته شد.",
  TOO_MANY_OFFERS: "آگهی‌هات زیاد شده. اول یکی رو بردار.",
  // crew and raids
  CREW_HOUSING_FULL: "جا نداری. ساختمان اصلی رو بزرگ‌تر کن تا جای نیروی بیشتر باز بشه.",
  CREW_REQUIRED: "برای این کار نیرو لازم داری. اول تو صفحه‌ی نیروها بهشون کار بده.",
  CREW_RESTING: "نیروهات دارن نفس می‌گیرن. یه کم دیگه بیا.",
  ALL_GANGS_BEATEN: "همه‌ی باندهای خیابونی رو زدی!",
  BOSS_DEFEATED: "رئیس این هفته زمین خورده.",
  NO_HITS_LEFT: "ضربه‌های امروزت تموم شد. فردا دوباره بیا.",
  ON_VACATION: "مرخصی هستی. اول از مرخصی برگرد.",
  VACATION_COOLDOWN: "هنوز نمی‌تونی دوباره بری مرخصی.",
  NOT_ON_VACATION: "الان مرخصی نیستی.",
  ALLIED_FAMILY: "باندهاتون با هم پیمان دارن؛ نمی‌شه بهش دستبرد زد.",
  PACT_EXISTS: "با این باند پیمان یا پیشنهاد پیمان دارید.",
  TOO_MANY_PACTS: "بیشتر از ۳ پیمان نمی‌شه داشت.",
  NO_BLOCKS: "باندت این هفته بلوکی نداره.",
  EXPEDITION_BUSY: "پنگوئنت الان تو سفره.",
  NOT_BACK_YET: "هنوز برنگشته. یه کم صبر کن.",
  NO_EXPEDITION: "پنگوئنت خونه‌ست؛ سفری در کار نیست.",
  CHEST_OPENED: "صندوق امروز رو قبلاً باز کردی. فردا یکی دیگه منتظرته.",
  RAID_COOLDOWN: "نیروهات هنوز خسته‌ن. یه کم صبر کن بعد دوباره دستبرد بزن.",
  TARGET_SHIELDED: "این مخفیگاه فعلاً در امانه. بعداً سر بزن.",
  INVALID_TARGET: "به این مخفیگاه نمی‌شه دستبرد زد.",
  // expansion and godfather
  MAX_HIDEOUTS: "بیشتر از این مخفیگاه نمی‌تونی داشته باشی.",
  DISTRICT_TAKEN: "تو این محله از قبل مخفیگاه داری.",
  NOT_GODFATHER: "این لطف فقط مال پدرخونده‌هاست، یعنی محله‌ای که دیشب برده.",
  NOT_READY: "هنوز وقتش نرسیده.",
};

export function errorText(code: string, fallback?: string): string {
  return errors[code] ?? fallback ?? errors.UNKNOWN;
}

// ---------- Fight replay ----------

const moveName: Record<string, string> = {
  QUICK_ATTACK: "ضربه‌ی سریع",
  HEAVY_ATTACK: "ضربه‌ی سنگین",
  ATTACK: "حمله",
  BLOCK: "دفاع",
  DEFEND: "دفاع",
  DODGE: "جاخالی",
  COUNTER: "ضدحمله",
  SPECIAL: "حرکت ویژه",
  IDLE: "منتظر",
  DAMAGE: "آسیب",
  HEAL: "جون گرفت",
  EFFECT: "اثر",
  ROUND: "دور",
  END: "تموم شد",
  STUN: "گیج شد",
  BLEED: "زخمی شد",
  FREEZE: "یخ زد",
  SHIELD: "سپر",
  RAGE: "عصبانی شد",
  CARD: "کارت",
  EDGE: "دستش بالاست",
  FINISHER: "ضربه‌ی آخر",
  PARRY: "دفع",
  PERK: "مهارت",
  JUDGES: "داورها",
  WIN: "برد",
  LOSS: "باخت",
  DRAW: "مساوی",
};

const stanceName: Record<string, string> = {
  AGGRESSIVE: "حمله‌ای",
  BALANCED: "متعادل",
  DEFENSIVE: "دفاعی",
};

/** The fight engine labels events in English; this turns them into short Persian lines. */
export function fightLabel(label: string | undefined, type: string): string {
  if (!label) return moveName[type] ?? type;
  const fixed: Record<string, string> = {
    "item effect": "اثر وسیله",
    "fight start": "شروع دعوا",
    "rage +30% power": "عصبانی شد: ۳۰٪ زور بیشتر",
    stunned: "گیج شده",
    blocked: "دفاع کرد",
    "block parry": "دفاع و ضربه",
    dodged: "جاخالی داد",
    counter: "ضدحمله",
    strike: "ضربه",
    "guard shield": "سپر گرفت",
    "froze opponent": "حریف رو یخ زد",
    "applied bleed": "حریف رو زخمی کرد",
    "stunned opponent": "حریف رو گیج کرد",
    "upper hand": "دستش بالاست",
    finisher: "ضربه‌ی آخر",
    "parried finisher": "ضربه‌ی آخر رو دفع کرد",
    parry: "دفع کرد و جواب داد",
    "finisher hit": "ضربه‌ی آخر خورد",
    "second wind": "نفس تازه گرفت",
    "rage +15% damage": "عصبانی شد: ۱۵٪ ضربه‌ی محکم‌تر",
    "judges decision": "داورها تصمیم گرفتن",
  };
  if (fixed[label]) return fixed[label];
  if (moveName[label]) return moveName[label];
  let m = label.match(/^round (\d+)$/);
  if (m) return `دور ${num(Number(m[1]))}`;
  m = label.match(/^bleed (\d+)$/);
  if (m) return `خونریزی ${num(Number(m[1]))}`;
  m = label.match(/^card (\w+)$/);
  if (m) return `کارت ${cardName[m[1]] ?? m[1]}`;
  m = label.match(/^perk (\w+)$/);
  if (m) return perkName[m[1]] ?? m[1];
  m = label.match(/^stance (\w+)$/);
  if (m) return `حالت ${stanceName[m[1]] ?? m[1]}`;
  m = label.match(/^synergy (\w+)$/);
  if (m) return m[1] === "FROST" ? "ست یخی جور شد" : `ست ${m[1]}`;
  return label;
}

/** Leagues, lowest to highest. */
export const leagueName: Record<string, string> = {
  STREET: "خیابون",
  ALLEY: "کوچه",
  DISTRICT: "محله",
  CITY: "شهر",
  GODFATHER: "پدرخوانده",
};

/** Season badge names (league keys plus TOP10). */
export function badgeName(badge: string): string {
  return badge === "TOP10" ? "ده نفر اول شهر" : leagueName[badge] ?? badge;
}

/** Practice dummies. */
export const dummyName: Record<string, string> = {
  heavy: "آدمک سنگین",
  fast: "آدمک فرز",
  clever: "آدمک زرنگ",
  balanced: "آدمک معمولی",
};

/** Fight plan cards. */
export const cardName: Record<string, string> = {
  RUSH: "یورش",
  GUARD: "گارد",
  FEINT: "فریب",
};

/** Finisher triggers. */
export const finisherName: Record<string, string> = {
  OPPONENT_HP_BELOW_30: "وقتی جون حریف زیر ۳۰٪ شد",
  SELF_HP_BELOW_40: "وقتی جون خودم زیر ۴۰٪ شد",
  EXCHANGE_6: "دور ششم",
};

/** Fight perks. */
export const perkName: Record<string, string> = {
  ICE_BLADE: "تیغ یخی",
  DEEP_CUT: "زخم عمیق",
  WALL: "دیوار",
  SECOND_WIND: "نفس تازه",
  FIRST_STRIKE: "دست پیش",
  THICK_SKIN: "پوست کلفت",
  HUNTER: "شکارچی",
  COOL_HEAD: "خونسرد",
  RAGE: "خشم",
};

/** Fight explanations and tips from the engine, in Persian. */
export function fightNote(text: string): string {
  const fixed: Record<string, string> = {
    "Your speed advantage granted first strike every round": "چون سریع‌تر بودی، هر دور اول تو زدی.",
    "Opponent's speed advantage granted them first strike every round": "حریف سریع‌تر بود و هر دور اول اون زد.",
    "Even speed: initiative came down to chance": "سرعت‌تون یکی بود، پس شانس تعیین کرد کی اول بزنه.",
    "Opponent's counter build punished your attacks": "حریف آماده‌ی ضدحمله بود و حمله‌هات رو بی‌جواب نذاشت.",
    "Your counter build punished their attacks": "آماده‌ی ضدحمله بودی و حمله‌هاش رو بی‌جواب نذاشتی.",
    "Neither penguin could break the other within 30 rounds": "تو ۳۰ دور هیچ‌کدوم نتونستین اون یکی رو بزنین زمین.",
    "More Power or a crit-focused Tactics build would have broken the stalemate":
      "یه کم زور بیشتر یا زرنگی بیشتر، این مساوی رو به برد تبدیل می‌کرد.",
    "Neither plan out-read the other": "هیچ‌کدوم نقشه‌ی اون یکی رو نخوند.",
    "Your finisher landed": "ضربه‌ی آخرت نشست.",
    "Your finisher was parried": "ضربه‌ی آخرت رو دفع کرد.",
    "Your finisher never fired": "ضربه‌ی آخرت اصلاً وقت نشد بزنی.",
    "Their finisher landed": "ضربه‌ی آخر حریف بهت خورد.",
    "Nobody went down: the judges decided": "هیچ‌کس زمین نخورد و داورها برنده رو گفتن.",
    "Pick a finisher trigger that fires earlier": "ضربه‌ی آخرت رو بذار زودتر بزنی.",
    "They struck first most rounds: a little more speed helps": "حریف بیشتر وقتا اول زد. یه کم سرعت بیشتر کمکت می‌کنه.",
    "You won but took heavy damage: more guard makes wins safer":
      "بردی ولی حسابی کتک خوردی. دفاع بیشتر بردهات رو راحت‌تر می‌کنه.",
    "You won but took heavy damage: more Guard would make wins safer":
      "بردی ولی حسابی کتک خوردی. دفاع بیشتر بردهات رو راحت‌تر می‌کنه.",
  };
  if (fixed[text]) return fixed[text];
  let m = text.match(/^Your cards beat theirs in (\d) of 3 phases$/);
  if (m) return `کارت‌هات تو ${num(Number(m[1]))} تا از ۳ مرحله کارت‌های حریف رو بردن.`;
  m = text.match(/^Their cards beat yours in (\d) of 3 phases$/);
  if (m) return `کارت‌های حریف تو ${num(Number(m[1]))} تا از ۳ مرحله کارت‌هات رو بردن.`;
  m = text.match(/^Phase (\d): (\w+) would have beaten their (\w+)$/);
  if (m)
    return `مرحله‌ی ${num(Number(m[1]))}: حریف ${cardName[m[3]] ?? m[3]} زد، ${cardName[m[2]] ?? m[2]} می‌بردش.`;
  m = text.match(/^You landed (\d+) critical hits$/);
  if (m) return `${num(Number(m[1]))} تا ضربه‌ی محکم زدی.`;
  m = text.match(/^Opponent landed (\d+) critical hits$/);
  if (m) return `حریف ${num(Number(m[1]))} تا ضربه‌ی محکم زد.`;
  m = text.match(/^Raise Guard above (\d+) to survive their burst$/);
  if (m) return `دفاعت رو ببر بالای ${num(Number(m[1]))} تا زیر ضربه‌هاش دووم بیاری.`;
  m = text.match(/^Raise Power above (\d+) to break through their defense$/);
  if (m) return `زورت رو ببر بالای ${num(Number(m[1]))} تا دفاعش رو بشکنی.`;
  return text;
}

// ---------- Input ----------

/** Persian or Arabic digits typed by the player -> Latin digits the code can parse. */
export function latinDigits(s: string): string {
  return s
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

/** Keeps only digits from what the player typed, Persian digits included. */
export function digitsOnly(s: string): string {
  return latinDigits(s).replace(/\D/g, "");
}

// ---------- Wallet history ----------

/** Ledger reasons from the API (ledger_transactions.reason). Unknown ones show a plain fallback. */
const ledgerReasons: Record<string, string> = {
  activation_mint: "سکه‌ی شروع بازی",
  dev_fund: "سکه‌ی آزمایشی",
  fight_stake: "سکه‌ی دعوای امشب",
  fight_stake_refund: "سکه‌ی دعوا برگشت",
  fight_settlement: "نتیجه‌ی دعوا",
  market_purchase: "خرید از فروشگاه",
  referral_reward: "جایزه‌ی دعوت دوست",
  task_reward: "جایزه‌ی کار روزانه",
  turf_stake: "سکه‌ی جنگ محله‌ها",
  turf_refund: "سکه‌ی جنگ محله‌ها برگشت",
  turf_payout: "برد جنگ محله‌ها",
  turf_house_cut: "سهم بازی از جنگ محله‌ها",
  admin_grant: "هدیه از طرف بازی",
  deposit: "واریز",
  withdrawal: "برداشت",
  withdrawal_release: "برداشت لغو شد، سکه برگشت",
};

export function ledgerReason(reason: string): string {
  return ledgerReasons[reason] ?? "تراکنش";
}

// ---------- Publish UI (/play) ----------

/** Words for the new game shell under /play. */
export const playText = {
  nav: { safehouse: "مخفیگاه", city: "شهر", market: "بازار", battle: "دعوا", more: "بیشتر" },
  navLabel: "منوی بازی",
  level: (n: number) => `سطح ${num(n)}`,
  xpLeft: (xp: number, need: number) => `${num(xp)} از ${num(need)} امتیاز تا سطح بعد`,
  testMoney: "تستی",
  testMoneyNote: "سکه‌ها فعلاً تستی‌اند و پول واقعی نیستن.",
  unread: (n: number) => (n > 0 ? `اعلان‌ها، ${num(n)} تا نخونده` : "اعلان‌ها"),
  offline: "اینترنت قطعه. عددهایی که می‌بینی شاید قدیمی باشن.",
  signedOut: "اول باید وارد بازی بشی.",
  signIn: "ورود به بازی",
  loadFailed: "اطلاعاتت نیومد. یه بار دیگه امتحان کن.",
  retry: "دوباره",
  resources: "دارایی‌ها",
  fish: "ماهی",
  knowhow: "فوت‌وفن",
  coins: "سکه",
  vouchers: "ژتون",
  moreTitle: "بیشتر",
  moreIntro: "هر چیزی که تو منوی پایین جا نشد، اینجاست.",
  classicUi: "نسخه‌ی قبلی بازی",
  classicUiNote: "همون صفحه‌های قبلی، برای وقتی که چیزی رو اینجا پیدا نکردی.",
};

/** The More page: groups of secondary screens. Keep hrefs under /play. */
export const playMore: { title: string; items: { key: string; href: string; name: string; about: string }[] }[] = [
  {
    title: "کار و بار",
    items: [
      { key: "research", href: "/play/research", name: "تحقیق", about: "ترفندهای تازه یاد بگیر." },
      { key: "crew", href: "/play/crew", name: "نیروها", about: "نیرو بگیر و بهشون کار بده." },
      { key: "operations", href: "/play/raids", name: "عملیات", about: "دستبرد بزن، جنس بیار." },
      { key: "intelligence", href: "/play/raids?tab=intel", name: "خبرچین‌ها", about: "قبل از دستبرد، خبر بیار." },
      { key: "hideouts", href: "/play/hideouts", name: "مخفیگاه‌های دیگه", about: "پاتوق تو محله‌های دیگه؛ تا چهار تا." },
      { key: "hall", href: "/play/hall", name: "تالار افتخار", about: "قهرمان‌های هر فصل و رکوردهای شهر." },
      { key: "expeditions", href: "/play/expeditions", name: "سفر پنگوئن", about: "پنگوئنت رو بفرست سفر و دست پر برگرده." },
      { key: "chest", href: "/play/chest", name: "صندوق روزانه", about: "هر روز یه صندوق مجانی. ببین شانست چی میاره." },
      { key: "gangs", href: "/play/gangs", name: "باندهای خیابونی", about: "۳۰ تا باند بی‌صاحب. بزنشون، جنس بیار، برو بعدی." },
      { key: "boss", href: "/play/boss", name: "رئیس محله", about: "هر هفته یه غول میاد. با هم‌محله‌ای‌ها بزنیدش." },
    ],
  },
  {
    title: "رفیق‌ها",
    items: [
      { key: "social", href: "/play/messages", name: "پیام‌ها و گپ محله", about: "با بقیه حرف بزن، با محله نقشه بکش." },
      { key: "friends", href: "/play/friends", name: "رفیق‌ها و دشمن‌ها", about: "رفیق‌هات، و کسایی که حسابی باهاشون درگیری." },
      { key: "invite", href: "/play/invite", name: "دعوت رفیق", about: "رفیقت رو بیار؛ هر چی جلوتر بره، تو هم جایزه می‌گیری." },
      { key: "style", href: "/play/style", name: "ظاهر من", about: "قاب عکس و رنگ اسمت. فقط قشنگیه، تو دعوا اثری نداره." },
      { key: "pass", href: "/play/pass", name: "پاس فصل", about: "بازی کن، امتیاز جمع کن، پله به پله جایزه بگیر." },
      { key: "vip", href: "/play/vip", name: "ویژه", about: "قاب و رنگ اسم ویژه، تند کردن ارزون‌تر. تو دعوا اثری نداره." },
      { key: "events", href: "/play/events", name: "رویدادها", about: "آخر هفته‌ها ماهی بیشتر، امتیاز رویداد و قاب مخصوص." },
      { key: "jobs", href: "/play/jobs", name: "کار خلاف", about: "با انرژی کار کن، ماهی و جنس بگیر، داستان شهر رو جلو ببر." },
      { key: "bounties", href: "/play/bounties", name: "جایزه روی سر", about: "رو سر رقیبت ماهی بذار، یا سر بقیه رو شکار کن." },
      { key: "family", href: "/play/family", name: "باند", about: "با چند تا رئیس دیگه هم‌دست شو، به هم کمک کنین." },
      { key: "notifications", href: "/play/notifications", name: "خبرها", about: "هر اتفاقی که برات افتاده." },
    ],
  },
  {
    title: "پیشرفت",
    items: [
      { key: "missions", href: "/play/missions", name: "کارهای امروز", about: "سر زدن روزانه، قدم‌های عمو یخی، مأموریت‌ها." },
      { key: "achievements", href: "/play/achievements", name: "مدال‌ها", about: "کارهای بزرگ و جایزه‌هاشون." },
      { key: "season", href: "/play/season", name: "فصل و لیگ", about: "رتبه‌ت تو این فصل و جایزه‌ی آخرش." },
      { key: "leaderboard", href: "/play/leaderboard", name: "بهترین‌ها", about: "ببین کی بالای جدوله." },
      { key: "penguin", href: "/play/penguin", name: "پنگوئن من", about: "لباس و وسایل پنگوئنت." },
    ],
  },
  {
    title: "حساب",
    items: [
      { key: "profile", href: "/play/profile", name: "پروفایل و تنظیمات", about: "مدال‌ها، رتبه و تنظیمات." },
      { key: "wallet", href: "/play/wallet", name: "موجودی", about: "سکه‌ها و تاریخچه‌ی خرج و دخل." },
    ],
  },
];

/** Safehouse screens under /play (handoff pages 02-04). */
/** Friends («رفیق») and blood rivals («دشمن خونی»). */
export const friendsText = {
  title: "رفیق‌ها",
  sub: "رفیق‌هات و کسایی که زیاد باهاشون دعوا داشتی.",
  tabs: { friends: "رفیق‌ها", rivals: "دشمن‌های خونی" },
  add: "اسم کاربری یه نفر رو بنویس",
  addBtn: "رفیقش شو",
  added: (n: string) => `حالا با ${n} رفیقی`,
  removed: (n: string) => `${n} از رفیق‌هات رفت`,
  none: "هنوز رفیقی نداری. اسم یکی رو بنویس یا از جدول بهترین‌ها پیداش کن.",
  noRivals: "هنوز با کسی چند بار دعوا نداشتی. بعد از چند شب، اینجا پر می‌شه.",
  rivalsNote: "کسایی که تو ۶۰ شب اخیر دست‌کم دو بار شب باهاشون دعوا کردی.",
  mutual: "رفیق دوطرفه",
  activeToday: "امروز اومده",
  followers: (n: number) => `${num(n)} نفر رفیقت شدن`,
  h2h: (w: number, l: number, d: number) => `${num(w)} برد • ${num(l)} باخت${d ? ` • ${num(d)} مساوی` : ""}`,
  lastNight: (iso: string) => `آخرین دعوا: ${iso}`,
  message: "پیام",
  profile: "پروفایل",
  follow: "رفیقش شو",
  unfollow: "دیگه رفیق نیستیم",
  level: (n: number) => `سطح ${num(n)}`,
  league: (l: string, d: number) => `${leagueName[l] ?? l}${d ? ` ${num(d)}` : ""}`,
  points: (n: number) => `${num(n)} امتیاز فصل`,
  playerTitle: "پروفایل بازیکن",
  vsYou: "دعواهای شب با تو",
  nightTitle: "کارنامه‌ی شب",
  nightRecord: (w: number, f: number) => `${num(w)} برد از ${num(f)} دعوای شب`,
  followsYou: "رفیقته",
  you: "این خودتی!",
  family: (name: string, tag: string) => `باند ${name} [${tag}]`,
  noFamily: "تو باندی نیست",
  failed: "نشد. دوباره امتحان کن.",
};

export const jobsText = {
  title: "کار خلاف",
  sub: "با انرژی کار کن. هر کار رو ۵ بار درست انجام بدی، استادش می‌شی.",
  energy: "انرژی",
  energyFull: "پره",
  nextEnergy: (t: string) => `یکی دیگه تا ${t}`,
  heat: "داغی",
  heatNote: (bust: number) =>
    bust > 0 ? `پلیس دنبالته. هر کار ${num(bust)}٪ احتمال داره بگیرنت. صبر کن داغیت بخوابه.` : "فعلاً پلیس کاری باهات نداره.",
  heatHelp: "هر کار و هر دستبرد داغیت رو بالا می‌بره. هر نیم ساعت یه کم می‌خوابه. دیده‌بان‌ها کمک می‌کنن.",
  jailTitle: "افتادی زندان!",
  jailLeft: (t: string) => `${t} دیگه آزاد می‌شی. تا اون موقع نه کار خلاف، نه دستبرد. دعوای شب سر جاشه.`,
  bailMe: (fish: number) => `وثیقه بده (${num(fish)} ماهی)`,
  bailed: (fish: number) => `${num(fish)} ماهی وثیقه دادی و آزاد شد`,
  mates: "هم‌باندی‌های زندانی",
  bailMate: (fish: number) => `آزادش کن (${num(fish)} ماهی)`,
  chapter: (n: number) => `فصل ${num(n)}`,
  lockedLevel: (l: number) => `از سطح ${num(l)}`,
  lockedPrev: "اول فصل قبلی رو تموم کن",
  chapterReward: (fish: number) => `جایزه‌ی آخر فصل: ${num(fish)} ماهی`,
  done: "تمومش کردی",
  cost: (e: number) => `${num(e)} انرژی`,
  chance: (p: number) => `${num(p)}٪ شانس`,
  reward: (min: number, max: number) => `${num(min)} تا ${num(max)} ماهی`,
  progress: (w: number, m: number) => `${num(Math.min(w, m))}/${num(m)}`,
  mastered: "استادشی",
  go: "برو",
  success: (what: string) => `کار درست انجام شد! ${what}`,
  fail: "این بار نشد. دست خالی برگشتی.",
  busted: "پلیس گرفتت! افتادی زندان.",
  masteredToast: "این کار رو دیگه استادی!",
  chapterToast: (n: number) => `فصل ${num(n)} تموم شد!`,
  chanceHelp: "شانس به دار و دسته‌ت بستگی داره. قلدر و دیده‌بان بیشتر، شانس بیشتر.",
  failed: "نشد. دوباره امتحان کن.",
  chapters: {
    1: { title: "کوچه‌های بندر", intro: "عمو یخی: «هر رئیسی از بندر شروع کرده. اول جعبه‌ها، بعد باج، بعد خود رئیس بندر.»", outro: "بندر حالا اسمت رو بلده. ولی شهر بزرگ‌تر از این حرفاست." },
    2: { title: "بازار شب", intro: "عمو یخی: «بازار شب پر از پوله و پر از چشم. حواست به جیبت باشه، و به جیب بقیه.»", outro: "بازاری‌ها حالا قبل از تو سر خم می‌کنن." },
    3: { title: "انبار یخ", intro: "عمو یخی: «یخ این شهر از یه انبار رد می‌شه. هر کی انبار رو داشته باشه، شهر رو خنک نگه می‌داره.»", outro: "انبار یخ مال توئه. حالا وقت مرواریده." },
    4: { title: "کازینوی مروارید", intro: "عمو یخی: «تو کازینو همیشه خونه می‌بره. مگه این‌که خونه مال تو باشه.»", outro: "کازینو بسته نمی‌شه، فقط صاحبش عوض شد." },
    5: { title: "شهرداری", intro: "عمو یخی: «آخرین در، در شهرداریه. پشتش امضاهایی هست که با ماهی می‌خری.»", outro: "شهردار حالا تلفنت رو جواب می‌ده. پدرخوانده‌ی واقعی تویی." },
  } as Record<number, { title: string; intro: string; outro: string }>,
  jobs: {
    fish_crates: { name: "جعبه‌های ماهی", about: "چند تا جعبه از اسکله غیبشون بزن." },
    dock_toll: { name: "باج اسکله", about: "از قایق‌هایی که پهلو می‌گیرن عوارض بگیر." },
    smuggle_ice: { name: "یخ قاچاق", about: "یه بار یخ رو بی‌سر و صدا رد کن." },
    harbor_boss: { name: "رئیس بندر", about: "با رئیس بندر یه قرار بذار که نتونه رد کنه." },
    pickpocket: { name: "جیب‌بری", about: "تو شلوغی بازار، چند تا کیف پول." },
    fake_pearls: { name: "مروارید بدلی", about: "مروارید بدلی رو جای اصلی جا بزن." },
    protection: { name: "حق حساب", about: "مغازه‌دارها برای امنیت پول می‌دن، به تو." },
    card_game: { name: "پاسور شبانه", about: "یه میز پاسور که برنده‌ش از قبل معلومه." },
    night_shift: { name: "شیفت شب", about: "با نگهبان شب انبار رفیق شو." },
    cold_cash: { name: "پول سرد", about: "پول‌ها رو لای قالب‌های یخ جابه‌جا کن." },
    crate_swap: { name: "جابه‌جایی جعبه", about: "جعبه‌های قاچاق رو جای یخ جا بزن." },
    warehouse_heist: { name: "دستبرد به انبار", about: "یه شب، کل انبار." },
    loaded_dice: { name: "تاس سنگین", about: "تاس‌هایی که همیشه شیش میارن." },
    vip_table: { name: "میز ویژه", about: "پولدارها رو سر میز خودت بنشون." },
    vault_codes: { name: "رمز گاوصندوق", about: "رمز گاوصندوق کازینو رو پیدا کن." },
    casino_night: { name: "شب کازینو", about: "یه شب که کازینو برای تو کار می‌کنه." },
    permits: { name: "مجوز ساخت", about: "مجوزها رو زودتر از بقیه بگیر." },
    council_vote: { name: "رأی شورا", about: "چند تا رأی رو با ماهی عوض کن." },
    police_files: { name: "پرونده‌های پلیس", about: "چند تا پرونده گم بشن، کسی ناراحت نمی‌شه." },
    mayor_deal: { name: "معامله با شهردار", about: "یه دست دادن که شهر رو عوض می‌کنه." },
  } as Record<string, { name: string; about: string }>,
};

export const eventText = {
  title: "رویدادها",
  sub: "تا وقتی رویداد هست، یه کار خاص ماهی بیشتری می‌ده و امتیاز رویداد می‌گیری.",
  none: "فعلاً رویدادی نیست. آخر هفته سر بزن.",
  kinds: {
    street_fish: { what: "دعوای کوچه", how: "برد ۳ امتیاز، مساوی ۲، باخت ۱", href: "/play/street" },
    job_fish: { what: "کار خلاف", how: "هر انرژی که خرج کار موفق کنی، ۱ امتیاز", href: "/play/jobs" },
    heist_loot: { what: "سرقت باندی", how: "سرقت موفق ۱۰ امتیاز، ناموفق ۳", href: "/play/family?tab=heist" },
    bounty_hunt: { what: "شکار جایزه", how: "برد ۳ امتیاز، گرفتن جایزه ۵ تای دیگه", href: "/play/bounties" },
  } as Record<string, { what: string; how: string; href: string }>,
  boost: (what: string, mult: number) =>
    mult % 100 === 0 ? `${what}: ${num(mult / 100)} برابر ماهی` : `${what}: ${num(mult - 100)}٪ ماهی بیشتر`,
  state: { UPCOMING: "به زودی", RUNNING: "در جریان", ENDED: "تموم شد" } as Record<string, string>,
  startsIn: (t: string) => `${t} دیگه شروع می‌شه`,
  endsIn: (t: string) => `${t} دیگه تموم می‌شه`,
  points: (p: number, goal: number) => `${num(p)} امتیاز (هدف: ${num(goal)})`,
  rank: (r: number, n: number) => `نفر ${num(r)} از ${num(n)}`,
  rewards: (goalFish: number, topN: number, topFish: number) =>
    `به هدف برسی: قاب رویداد و ${num(goalFish)} ماهی. ${num(topN)} نفر اول: ${num(topFish)} ماهی بیشتر و اسم سرخ.`,
  go: "برو",
  claim: "جایزه‌م رو بده",
  claimed: "گرفتی",
  claimedToast: (fish: number) => `${num(fish)} ماهی و قاب رویداد گرفتی`,
  top: "بهترین‌ها",
  failed: "نشد. دوباره امتحان کن.",
};

export const passText = {
  title: "پاس فصل",
  sub: "هر کاری تو بازی بکنی امتیاز پاس می‌ده. هر ۱۰۰ امتیاز یه پله، هر پله یه جایزه.",
  progress: (points: number, tier: number, max: number) => `${num(points)} امتیاز • پله‌ی ${num(tier)} از ${num(max)}`,
  today: (p: number, cap: number) => `امروز: ${num(p)} از ${num(cap)} امتیاز`,
  ends: (date: string) => `فصل ${date} تموم می‌شه`,
  claim: "جایزه‌هام رو بده",
  claimed: (fish: number, looks: number) =>
    [fish > 0 ? `${num(fish)} ماهی` : "", looks > 0 ? `${num(looks)} ظاهر تازه` : ""].filter(Boolean).join(" و ") + " گرفتی",
  free: "رایگان",
  gold: "طلایی",
  goldAbout: (price: number) =>
    `پاس طلایی ${num(price)} سکه‌ست، یه بار برای کل فصل. فقط قاب و رنگ اسم قشنگ می‌ده؛ ماهی، جنس و زور اضافه نمی‌ده.`,
  buyCoins: (price: number) => `با ${num(price)} سکه`,
  buyVouchers: (price: number) => `با ${num(price)} ژتون`,
  bought: "پاس طلایی مال تو شد",
  haveGold: "پاس طلایی داری",
  fish: (n: number) => `${num(n)} ماهی`,
  goods: { fish: "ماهی", ice: "یخ", pearls: "مروارید", contraband: "قاچاق" } as Record<string, string>,
  earnTitle: "امتیاز از کجا میاد؟",
  night: (n: number) => `هر دعوای شبانه: ${num(n)} امتیاز`,
  earn: {
    street_fought: "دعوای کوچه",
    job_done: "کار خلاف",
    raided: "دستبرد",
    scouted: "خبرچینی",
    build_started: "شروع ساختن",
    researched: "تحقیق",
    traded: "معامله",
    mission_claimed: "جایزه‌ی مأموریت",
    streak_claimed: "جایزه‌ی سر زدن روزانه",
    family_helped: "کمک به باند",
    bounty_placed: "گذاشتن جایزه روی سر",
    shared: "نشون دادن کارت نتیجه",
    tutorial_done: "تموم کردن آموزش",
    mentor_claimed: "کار عمو یخی",
  } as Record<string, string>,
  locked: "هنوز نرسیدی",
  got: "گرفتی",
  ready: "آماده",
  failed: "نشد. دوباره امتحان کن.",
};

export const vipText = {
  title: "ویژه",
  sub: "اشتراک ماهانه با سکه. فقط ظاهر و راحتی؛ تو دعوا هیچ اثری نداره.",
  perks: (pct: number) => [
    "قاب عکس ویژه و اسم سکه‌ای، تا وقتی ویژه‌ای",
    `تند کردن ساخت ${num(100 - pct)}٪ ارزون‌تر`,
  ],
  never: "چیزهایی که ویژه نمی‌ده: صف ساخت دوم، انرژی، زور تو دعوا. اینجا پول برنده نمی‌کنه.",
  price: (price: number, days: number) => `${num(price)} سکه برای ${num(days)} روز`,
  active: (until: string) => `ویژه‌ای تا ${until}`,
  inactive: "الان ویژه نیستی",
  buyCoins: "با سکه بخر",
  buyVouchers: "با ژتون بخر",
  extend: "تمدیدش کن",
  bought: "ویژه شدی! برو قاب و رنگ اسمت رو از «ظاهر من» بپوش",
  style: "برو به ظاهر من",
  failed: "نشد. دوباره امتحان کن.",
};

export const speedupText = {
  title: "زودتر تمومش کن",
  about: (price: number) => `با ${num(price)} سکه همین الان تموم می‌شه. فقط وقت می‌خری؛ تو دعوا اثری نداره.`,
  vip: "قیمت ویژه",
  coins: "با سکه",
  vouchers: "با ژتون",
  done: "ساختمون تموم شد",
  failed: "نشد. دوباره امتحان کن.",
};

export const heistText = {
  intro: "رئیس یا معاون یه سرقت می‌چینه، هر کی یه نقش می‌گیره. وقتی همه‌ی جاها پر شد، شروع می‌شه و چند ساعت بعد نتیجه معلومه. غنیمت بین همه نصف می‌شه.",
  pick: "کدوم سرقت؟",
  plan: "بچینش",
  planOnlyOfficer: "فقط رئیس یا معاون می‌تونه سرقت بچینه.",
  kinds: {
    bank_truck: { name: "ماشین پول بانک", about: "یه ماشین پول، یه پیچ خلوت." },
    pearl_vault: { name: "گاوصندوق مروارید", about: "گاوصندوقی که توش مروارید جا نمی‌شه." },
    arms_depot: { name: "انبار اسلحه", about: "انبار ارتش، شب جمعه." },
  } as Record<string, { name: string; about: string }>,
  roles: { DRIVER: "راننده", MUSCLE: "قلدر", LOOKOUT: "دیده‌بان" } as Record<string, string>,
  roleHelp: { DRIVER: "دونده‌هات حساب می‌شن", MUSCLE: "قلدرهات حساب می‌شن", LOOKOUT: "دیده‌بان‌هات حساب می‌شن" } as Record<string, string>,
  seats: (taken: number, all: number) => `${num(taken)}/${num(all)}`,
  hours: (h: number) => `${num(h)} ساعت`,
  loot: (fish: number) => `${num(fish)} ماهی`,
  chance: (p: number) => `${num(p)}٪ شانس`,
  myPower: (p: number) => `زور تو: ${num(p)}`,
  take: "این رو می‌گیرم",
  leave: "جام رو ول می‌کنم",
  start: "شروع کن",
  cancel: "بی‌خیال",
  planning: "داره چیده می‌شه",
  running: (t: string) => `در جریانه؛ ${t} دیگه معلوم می‌شه`,
  won: (fish: number) => `سرقت جواب داد! به هر نفر ${num(fish)} ماهی رسید`,
  lost: "سرقت لو رفت. دست خالی برگشتین و داغ‌تر شدین.",
  nextAt: (t: string) => `سرقت بعدی از ${t}`,
  empty: "خالی",
  planned: "سرقت چیده شد. حالا بقیه نقش بگیرن.",
  joined: "نقشت رو گرفتی",
  started: (p: number) => `سرقت شروع شد. ${num(p)}٪ شانس داریم!`,
  failed: "نشد. دوباره امتحان کن.",
};

export const shareText = {
  share: "نشونش بده",
  shareMe: "کارت من رو بفرست",
  copied: "لینک کپی شد. بفرستش برای رفیقات",
  failed: "نشد لینک بسازیم. دوباره امتحان کن.",
  shareTitle: "پنگو؛ رئیس شهر یخی کیه؟",
  // public card page
  night: { WIN: "دیشب برد!", LOSS: "دیشب باخت، ولی کم نیاورد", DRAW: "دیشب مساوی کرد" } as Record<string, string>,
  street: { WIN: "تو کوچه برد!", LOSS: "تو کوچه باخت", DRAW: "تو کوچه مساوی کرد" } as Record<string, string>,
  vs: (n: string) => `در برابر ${n}`,
  bounty: (fish: number) => `جایزه‌ی سر رو برد: ${num(fish)} ماهی`,
  record: (w: number, f: number) => `${num(w)} برد از ${num(f)} دعوای شب`,
  join: "تو هم بیا تو بازی",
  joinNote: (name: string) => `با لینک ${name} بیای، هر دوتون جایزه می‌گیرین.`,
  about: "پنگو یه بازی مافیایی با پنگوئن‌هاست. شب‌ها با نقشه دعوا می‌کنی، روزها مخفیگاهت رو می‌سازی.",
  notFound: "این کارت پیدا نشد.",
};

export const inviteText = {
  title: "دعوت رفیق",
  sub: "رفیقت با لینک تو بیاد و سطح ۵ بشه، حساب می‌شه.",
  code: "کد دعوت تو",
  copy: "کپی لینک",
  share: "فرستادن",
  copied: "لینک دعوت کپی شد",
  ladder: "نردبان دعوت",
  tier: (n: number) => (n === 1 ? "اولین رفیق" : `${num(n)} رفیق`),
  tierReward: (fish: number) => `${num(fish)} ماهی`,
  reached: "رسیدی",
  claimed: "گرفتی",
  active: (n: number) => `${num(n)} رفیق فعال`,
  perFriend: (l5: number, f5: number, l10: number, f10: number) =>
    `هر رفیق: سطح ${num(l5)} شد ${num(f5)} ماهی، سطح ${num(l10)} شد ${num(f10)} ماهی دیگه.`,
  claim: (fish: number) => (fish > 0 ? `${num(fish)} ماهی جایزه رو بگیر` : "جایزه‌ت رو بگیر"),
  claimedToast: (fish: number) => `${num(fish)} ماهی گرفتی`,
  friends: "کسایی که دعوت کردی",
  none: "هنوز کسی با لینک تو نیومده.",
  level: (n: number) => `سطح ${num(n)}`,
  isActive: "فعال",
  linked: "حساب نمی‌شه (یه نفرین)",
  notYet: (n: number) => `سطح ${num(n)} که بشه حساب می‌شه`,
  failed: "نشد. دوباره امتحان کن.",
};

export const styleText = {
  title: "ظاهر من",
  sub: "فقط قشنگیه. تو دعوا هیچ اثری نداره.",
  frames: "قاب عکس",
  colors: "رنگ اسم",
  none: "هیچی",
  wear: "بپوش",
  wearing: "تنته",
  saved: "ظاهرت عوض شد",
  locked: { invite: "با دعوت رفیق باز می‌شه", season: "با پاس فصل باز می‌شه", pass: "با پاس طلایی باز می‌شه", event: "با رویدادها باز می‌شه", vip: "تا وقتی ویژه‌ای، مال توئه", chest: "شاید از صندوق روزانه دربیاد", expedition: "شاید تو سفر قطب شمال پیداش کنی", champion: "مال نفر اول هر فصله" } as Record<string, string>,
  names: {
    frame_ice: "قاب یخی",
    frame_gold: "قاب طلایی",
    frame_godfather: "قاب پدرخوانده",
    frame_season: "قاب فصل",
    frame_event: "قاب رویداد",
    frame_vip: "قاب ویژه",
    frame_pass: "قاب پاس",
    frame_pass_gold: "قاب پاس طلایی",
    frame_chest: "قاب صندوق",
    frame_explorer: "قاب جهانگرد",
    frame_champion: "قاب قهرمان",
    color_ice: "آبی یخی",
    color_gold: "طلایی",
    color_rose: "سرخ",
    color_vip: "سکه‌ای",
    color_pass: "بنفش پاس",
    color_pass_gold: "طلای پاس",
    color_mint: "سبز نعنایی",
  } as Record<string, string>,
  failed: "نشد. دوباره امتحان کن.",
};

export const bountyText = {
  title: "جایزه روی سر",
  sub: "رو سر رقیبت ماهی بذار. هر کی شکستش بده، ماهی‌ها مال اونه.",
  tabs: { board: "شکار", place: "جایزه بذار", mine: "جایزه‌های من" },
  onMe: (n: number) => `رو سر خودت ${num(n)} ماهی جایزه گذاشتن. نقشه‌ت رو محکم کن!`,
  rulesHunt: (cut: number, claims: number) =>
    `با نقشه‌ی ذخیره‌شده‌ات با نقشه‌ی اون دعوا می‌کنی و یه بلیت کوچه خرج می‌شه. اگه ببری، همه‌ی جایزه‌های سرش مال تو (${num(cut)}٪ کم می‌شه). روزی ${num(claims)} جایزه، هر نفر روزی یه بار.`,
  rulesPlace: (min: number, max: number, hours: number, perDay: number) =>
    `فقط رو سر کسی که شب باهات دعوا کرده یا به مخفیگاهت دستبرد زده. از ${num(min)} تا ${num(max)} ماهی، روزی ${num(perDay)} تا. اگه تا ${num(hours)} ساعت کسی شکارش نکنه، ماهی‌هات برمی‌گرده.`,
  ticketsLeft: (n: number) => `${num(n)} بلیت کوچه برات مونده`,
  claimsLeft: (n: number) => `امروز ${num(n)} جایزه‌ی دیگه می‌تونی بگیری`,
  placeLeft: (n: number) => `امروز ${num(n)} جایزه‌ی دیگه می‌تونی بذاری`,
  fish: (n: number) => `${num(n)} ماهی`,
  count: (n: number) => (n > 1 ? `${num(n)} نفر جایزه گذاشتن` : "یه نفر جایزه گذاشته"),
  hunt: "شکار",
  tried: "امروز رفتی",
  tooWeak: "خیلی ضعیفه",
  noBoard: "فعلاً رو سر کسی جایزه نیست. یه سر دیگه بزن.",
  noTargets: "هنوز کسی شب باهات دعوا نکرده یا به مخفیگاهت دستبرد نزده. بعد از اولین دعوای شب، اینجا پر می‌شه.",
  noMine: "هنوز رو سر کسی جایزه نذاشتی.",
  amount: "چند ماهی؟",
  place: "بذار",
  alreadyOpen: "جایزه‌ت رو سرشه",
  placed: (n: string, fish: number) => `${num(fish)} ماهی رو سر ${n} گذاشتی`,
  won: (fish: number) => `شکارش کردی! ${num(fish)} ماهی جایزه گیرت اومد`,
  wonNoBounty: "بردی، ولی یکی زودتر جایزه رو برده بود",
  lost: "این بار اون برد. فردا دوباره امتحان کن",
  draw: "مساوی شد. جایزه هنوز رو سرشه",
  vs: (n: string, level: number) => `در برابر ${n} (سطح ${num(level)})`,
  street: (fish: number, xp: number) => `${num(fish)} ماهی و ${num(xp)} امتیاز دعوای کوچه هم گرفتی`,
  status: { OPEN: "هنوز رو سرشه", CLAIMED: "شکار شد", EXPIRED: "ماهی‌هات برگشت" } as Record<string, string>,
  hunter: (n: string) => `${n} شکارش کرد`,
  endsIn: (h: number) => (h > 0 ? `${num(h)} ساعت دیگه تموم می‌شه` : "کمتر از یه ساعت مونده"),
  onHead: (n: number) => `${num(n)} ماهی جایزه رو سرشه`,
  putBounty: "جایزه بذار",
  failed: "نشد. دوباره امتحان کن.",
};

/** Player-made families. On screen they are «باند», because «خانواده» is one player's own family. */
export const familyText = {
  title: "باند",
  sub: "چند تا رئیس از یه محله که هوای هم رو دارن.",
  whyTitle: "باند به چه دردی می‌خوره؟",
  why: [
    "گپ خصوصی با هم‌باندی‌ها",
    "وقتی چیزی می‌سازی، بقیه کمکت می‌کنن زودتر تموم شه",
    "هر کمکی که بکنی، ماهی می‌گیری",
    "جدول بهترین باندهای هفته",
  ],
  listTitle: "باندهای محله‌ت",
  search: "دنبال اسم یا نشان بگرد",
  empty: "هنوز تو محله‌ت باندی نیست. اولیش رو تو بساز!",
  members: (n: number, max: number) => `${num(n)} از ${num(max)} نفر`,
  week: (n: number) => `${num(n)} امتیاز این هفته`,
  open: "هر کی بخواد میاد",
  closed: "با اجازه",
  join: "بیا تو",
  ask: "درخواست بده",
  asked: "درخواستت رفت",
  cancel: "پس بگیر",
  joined: "خوش اومدی به باند!",
  requested: "درخواستت رفت. رئیس باید قبول کنه.",
  createTitle: "باند خودت رو بساز",
  createLocked: (lvl: number) => `از سطح ${num(lvl)} می‌تونی باند بسازی. تا اون موقع به یه باند بپیوند.`,
  name: "اسم باند",
  tag: "نشان (۲ تا ۴ حرف)",
  motto: "شعار (اختیاری)",
  openLabel: "هر کی خواست بیاد تو، بدون اجازه",
  create: "بساز",
  created: "باندت ساخته شد!",
  tabs: { members: "اعضا", chat: "گپ", help: "کمک", heist: "سرقت", turf: "محله", requests: "درخواست‌ها", top: "بهترین‌ها" },
  role: { BOSS: "رئیس", UNDERBOSS: "معاون", RECRUITER: "عضوگیر", DIPLOMAT: "سفیر", MEMBER: "عضو" } as Record<string, string>,
  roleAbout: {
    UNDERBOSS: "همه‌کاره، جز عوض کردن نقش‌ها",
    RECRUITER: "درخواست‌های عضویت رو جواب می‌ده",
    DIPLOMAT: "با باندهای دیگه پیمان می‌بنده",
    MEMBER: "بدون کار خاص",
  } as Record<string, string>,
  setRole: "نقشش رو عوض کن",
  roleFull: "این نقش پره",
  rank: (n: number) => `رتبه‌ی ${num(n)} این هفته`,
  you: "خودت",
  levelOf: (n: number) => `سطح ${num(n)}`,
  makeBoss: "رئیسش کن",
  makeUnder: "معاونش کن",
  makeMember: "عضو ساده",
  kick: "بیرونش کن",
  kickConfirm: (n: string) => `مطمئنی ${n} رو از باند بیرون کنی؟`,
  leave: "از باند برو",
  leaveConfirm: "مطمئنی می‌خوای از باند بری؟",
  bossLeave: "قبل از رفتن، یکی دیگه رو رئیس کن.",
  left: "از باند اومدی بیرون.",
  settings: "تنظیمات باند",
  save: "ذخیره",
  saved: "ذخیره شد",
  noRequests: "کسی منتظر نیست.",
  accept: "قبول",
  decline: "نه",
  askHelp: "از باند کمک بخواه برای ساختم",
  askHelpNote: "هر کمک ۳٪ از زمان ساخت رو کم می‌کنه (دست‌کم یه دقیقه).",
  askedHelp: "به باند گفتی؛ کمک‌ها تو راهه.",
  noBuild: "الان چیزی نمی‌سازی.",
  helpList: "کمک‌های باند",
  noHelp: "فعلاً کسی کمک نخواسته.",
  helpOne: "کمک کن",
  helped: "کمک کردی",
  helps: (n: number, max: number) => `${num(n)} از ${num(max)} کمک`,
  helpBuilding: (who: string, b: string, l: number) => `${who}: ${b} سطح ${num(l)}`,
  helpDone: (sec: number, fish: number) =>
    fish > 0 ? `${duration(sec)} زودتر تموم می‌شه. ${num(fish)} ماهی هم گرفتی!` : `${duration(sec)} زودتر تموم می‌شه.`,
  helpsToday: (n: number, max: number, fish: number) =>
    n < max ? `امروز ${num(n)} بار کمک کردی. تا ${num(max)} کمک، هر کدوم ${num(fish)} ماهی.` : `امروز ${num(n)} بار کمک کردی. جایزه‌ی امروز تموم شد، ولی کمک‌کردن هنوز ثواب داره!`,
  chatEmpty: "هنوز کسی چیزی نگفته. یه سلام بده.",
  chatPlaceholder: "به هم‌باندی‌ها بگو…",
  topTitle: "بهترین باندهای هفته",
  scoreNote: "امتیاز هفته: برد شبانه ۳، مساوی ۱، برد کوچه ۱، دستبرد موفق ۲، هر کمک ۱.",
  failed: "نشد. دوباره امتحان کن.",
  blocksTitle: "بلوک‌های محله",
  blocksNote: (fish: number) =>
    `محله شش تا بلوک داره. هر دوشنبه سه باند برتر هفته‌ی قبل محله بلوک‌ها رو می‌گیرن (۳، ۲ و ۱ بلوک). هر عضو باندی که بلوک داره، روزی ${num(fish)} ماهی برای هر بلوک می‌گیره.`,
  block: (n: number) => `بلوک ${num(n)}`,
  emptyBlock: "صاحب نداره",
  held: (n: number) => `باندت این هفته ${num(n)} بلوک داره`,
  noneHeld: "این هفته بلوکی نداری. این هفته امتیاز جمع کنید تا دوشنبه‌ی بعد بلوک بگیرید.",
  claim: (fish: number) => `${num(fish)} ماهی امروزت رو بگیر`,
  claimed: "سهم امروزت رو گرفتی. فردا دوباره بیا.",
  gotFish: (fish: number) => `${num(fish)} ماهی رفت تو مخفیگاهت`,
  changes: (s: string) => `بلوک‌ها ${s} دیگه دوباره پخش می‌شن`,
  pactsTitle: "پیمان‌ها",
  pactsNote: "باندهایی که با هم پیمان دارن، به هم دستبرد نمی‌زنن و جاسوس نمی‌فرستن. هر باند حداکثر ۳ پیمان.",
  noPacts: "هنوز با هیچ باندی پیمان ندارید.",
  pactActive: "پیمان داریم",
  pactWaitingThem: "منتظر جواب اوناییم",
  pactWaitingUs: "منتظر جواب شماست",
  pactAccept: "قبول",
  pactDecline: "نه",
  pactCancel: "پس بگیر",
  pactEnd: "پیمان رو بشکن",
  pactEndConfirm: "مطمئنی؟ اونا خبردار می‌شن.",
  pactAsk: "پیمان پیشنهاد بده",
  pactAsked: "پیشنهاد رفت",
  pactFind: "با کی پیمان ببندیم؟",
  pactOnlyOfficers: "فقط رئیس، معاون و سفیر می‌تونن پیمان ببندن.",
};

/** First-time tutorial fight with the mentor. */
export const tutorialText = {
  title: "اولین دعوا با عمو یخی",
  sub: "هیچی سرش شرط نیست؛ فقط یاد می‌گیری.",
  hello: "سلام رئیس کوچولو! قبل از اینکه شب بری وسط دعوای واقعی، یه دست با من بزن.",
  rule: "هر دعوا سه تیکه‌ست: شروع، وسط و آخر. برای هر تیکه یه کارت انتخاب می‌کنی.",
  triangle: "یورش فریب رو می‌بره، فریب گارد رو، گارد یورش رو. مثل سنگ، کاغذ، قیچی.",
  secret: "یه رازی بهت می‌گم: نقشه‌ی من اینه",
  yourTurn: "حالا تو برای هر تیکه کارتی رو بذار که کارت منو می‌بره.",
  phase: ["شروع", "وسط", "آخر"],
  nonno: "عمو یخی",
  you: "تو",
  go: "بزن بریم!",
  pickAll: "برای هر سه تیکه یه کارت انتخاب کن.",
  fighting: "دارید دعوا می‌کنید…",
  win: "آفرین! منو بردی!",
  winLine: "دیدی؟ وقتی بدونی حریف چی کار می‌کنه، کارت درست رو می‌ذاری. شب‌ها نقشه‌ی دعواهای قبلی حریفت رو می‌بینی.",
  lose: "این دفعه من بردم!",
  loseLine: (won: number) =>
    won === 0
      ? "هیچ تیکه‌ای رو نبردی. یه نگاه به نقشه‌ی من بنداز و کارت‌ها رو عوض کن."
      : `فقط ${num(won)} تیکه رو بردی. کارت‌ها رو یه بار دیگه با نقشه‌ی من مقایسه کن.`,
  again: "یه بار دیگه",
  gift: (fish: number, xp: number) => `هدیه‌ی عمو یخی: ${num(fish)} ماهی و ${num(xp)} امتیاز`,
  next: "حالا چی؟",
  nextStreet: "برو دعوای کوچه",
  nextHome: "برو مخفیگاهت",
  doneAlready: "این آموزش رو قبلاً تموم کردی. هر وقت خواستی دوباره تمرین کن.",
  failed: "دعوا شروع نشد. دوباره امتحان کن.",
};

/** "What now?" list (GET /todo), by key. */
export const todoText: Record<string, (n: number) => string> = {
  tutorial: () => "عمو یخی منتظرته؛ اولین دعوات رو باهاش بکن",
  plan_fight: () => "حریف امشبت معلوم شد؛ نقشه‌ت رو بچین",
  streak: () => "جایزه‌ی امروزت رو بگیر",
  mentor: () => "کار عمو یخی تموم شد؛ جایزه‌ش رو بگیر",
  missions: (n) => `${num(n)} تا مأموریت آماده‌ی جایزه‌ست`,
  season: () => "جایزه‌ی آخر فصلت منتظرته",
  godfather: () => "پدرخوانده یه لطف بهت بدهکاره",
  revenge: (n) => (n > 1 ? `${num(n)} نفر ازت حساب‌کشی می‌خوان` : "یکی ازت حساب‌کشی می‌خواد"),
  build: () => "بنّاها بیکارن؛ یه چیزی بساز",
  research: () => "پول یه تحقیق تازه رو داری",
  crew_idle: (n) => `${num(n)} نفر از دار و دسته‌ت بیکارن`,
  street: (n) => `${num(n)} بلیت دعوای کوچه برات مونده`,
  family_help: (n) => `${num(n)} نفر از باندت کمک خواستن`,
  bounty_board: (n) => `${num(n)} تا جایزه روی سر آدما گذاشتن`,
  invite: () => "رفیق‌هایی که دعوت کردی جایزه‌ت رو آماده کردن",
  jobs: () => "انرژیت پره؛ برو یه کار خلاف بکن",
  heist: () => "باندت داره سرقت می‌چینه؛ یه جا برای خودت بگیر",
  event: () => "یه رویداد در جریانه؛ ماهی بیشتر بگیر",
  event_claim: () => "رویداد تموم شد؛ جایزه‌ت رو بگیر",
  pass: (n) => (n > 1 ? `${num(n)} پله از پاس فصل آماده‌ی جایزه‌ست` : "یه پله از پاس فصل آماده‌ی جایزه‌ست"),
  bail: (n) => (n > 1 ? `${num(n)} نفر از باندت افتادن زندان` : "یکی از باندت افتاده زندان؛ وثیقه‌ش رو بده"),
  gang: (n) => `باند خیابونی شماره‌ی ${num(n)} منتظرته`,
  boss: (n) => `${num(n)} ضربه‌ی امروز به رئیس محله مونده`,
  chest: () => "صندوق مجانی امروزت هنوز بسته‌ست",
  blocks: (n) => `${num(n)} ماهی سهم بلوک‌های امروزت رو بگیر`,
  expedition_back: () => "پنگوئنت از سفر برگشته؛ سوغاتی‌ش رو بگیر",
  expedition_idle: () => "پنگوئنت بیکاره؛ بفرستش سفر",
};

export const todoTitle = "الان چی کار کنم؟";

export const safehouseText = {
  yards: "حیاط‌ها",
  frontYard: "حیاط جلو",
  backYard: "حیاط پشت",
  title: "مخفیگاه من",
  hqLevel: (n: number) => `ساختمان اصلی سطح ${num(n)}`,
  tasks: "کارهای امروز",
  tasksCount: (done: number, all: number) => `${num(done)}/${num(all)}`,
  building: "در حال ساخت",
  idle: "بنّاها بیکارن",
  idleHint: "یه زمین رو بزن و یه چیزی بساز.",
  emptyLot: "زمین خالی",
  emptyLotLabel: (n: number) => `زمین ${num(n)}، خالی`,
  lotLabel: (name: string, level: number) => `${name}، سطح ${num(level)}`,
  lockedLot: "فعلاً چیزی نمی‌شه ساخت",
  pickTitle: "اینجا چی بسازیم؟",
  pickNote: "از هر ساختمون فقط یکی می‌تونی داشته باشی.",
  allBuilt: "همه‌ی ساختمون‌ها رو ساختی!",
  build: "بساز",
  details: "جزئیات",
  close: "بستن",
  levelOf: (n: number, max?: number) => (max ? `سطح ${num(n)} از ${num(max)}` : `سطح ${num(n)}`),
  started: (name: string) => `بنّاها رفتن سراغ ${name}`,
  doneAt: (clock: string) => `ساعت ${clock} تموم می‌شه، اون موقع یه سر بزن`,
  startFailed: "ساختن شروع نشد. دوباره امتحان کن.",
  loadFailed: "مخفیگاهت نیومد. یه بار دیگه امتحان کن.",
  research: "تحقیق",
  needs: "لازم داره",
  back: "برگشت به مخفیگاه",
  whatItDoes: "چی بهت می‌ده",
  nextAdds: (n: number) => `سطح ${num(n)} اضافه می‌کنه`,
  noNumber: "اثرش عدد ثابتی نیست؛ متن بالا رو ببین.",
  costOf: (n: number) => `خرج سطح ${num(n)}`,
  prereqs: "پیش‌نیازها",
  maxed: "به آخرین سطح رسیده",
  hqCap: (n: number) => `هیچ ساختمونی از ساختمان اصلی بالاتر نمی‌ره. اول ساختمان اصلی رو برسون سطح ${num(n)}.`,
  goHq: "برو سراغ ساختمان اصلی",
  needTech: (name: string) => `اول باید ترفند «${name}» رو یاد بگیری.`,
  goResearch: "برو تحقیق",
  queueBusy: "بنّاها سر یه ساختمون دیگه‌ن. هر بار فقط یه کار.",
  seeQueue: "ببین چی داره ساخته می‌شه",
  short: "یه کم جنس کم داری. صبر کن تا انبار پر بشه.",
  upgradingNow: "داره ساخته می‌شه",
  emptyHere: "این زمین خالیه.",
  queueTitle: "صف ساخت",
  queueRule: "هر مخفیگاه هر بار فقط یه ساختمون می‌سازه. کار که تموم شد، خودش ثبت می‌شه.",
  startedAt: "شروع",
  endsAt: "تموم می‌شه",
  left: "مونده",
  done: "تموم شد! داریم ثبتش می‌کنیم…",
  idleCta: "برو یه چیزی بساز",
  paid: "خرجی که دادی",
};

/** Labels for HideoutOption.gain keys. */
export function gainText(key: string, value: number): string {
  if (key === "storage") return `${signed(value)} جای انبار برای هر جنس`;
  if (key === "crewCap") return `${signed(value)} جای نیرو`;
  if (key === "morale") return `${signed(value)}٪ روحیه`;
  if (key === "knowhow") return `${signed(value)} فوت‌وفن در ساعت`;
  const good = goodName[key as GoodKey];
  return `${signed(value)} ${good ?? key} در ساعت`;
}

/** City screens under /play (handoff pages 05, 06, 13). */
export const cityText = {
  title: "شهر",
  subtitle: "شهر یخی پنگوئن‌ها",
  mapLabel: "نقشه‌ی شهر",
  yourHome: "خونه‌ی تو",
  holdsCity: "شهر دستشه",
  noHolder: "هنوز شهر دست هیچ محله‌ای نیست",
  holder: (d: string) => `شهر دست ${d}ه`,
  racket: (g: string) => `کارش ${g}ه`,
  families: "خانواده‌ها",
  tonight: "امشب می‌جنگن",
  nightsWon: "شب‌های برده",
  lastScore: "درصد برد دیشب",
  moveHere: "خانواده‌م رو بیار اینجا",
  moveWhen: (when: string) => `از ${when} دوباره می‌تونی اسباب‌کشی کنی`,
  moveTitle: (d: string) => `بریم ${d}؟`,
  moveBody: (d: string, g: string) =>
    `از جنگ بعدی، خانواده‌ت برای ${d} می‌جنگه و به جای جنس الانت ${g} درمیاره. هفته‌ای فقط یه بار می‌شه اسباب‌کشی کرد.`,
  moveYes: "آره، بریم",
  moveNo: "نه، همین‌جا می‌مونم",
  moving: "داریم اسباب‌کشی می‌کنیم…",
  moved: (d: string) => `خانواده‌ت رفت ${d}`,
  moveFailed: "اسباب‌کشی نشد. دوباره امتحان کن.",
  teamNote: "هر محله یه تیمه: همه‌ی خانواده‌هاش با هم می‌جنگن.",
  warTitle: "جنگ محله‌ها، امشب",
  warLeft: "مونده",
  warStake: (fight: string, turf: string) => `امشب ${fight} سکه برای دعوای خودت و ${turf} سکه برای محله‌ت وسطه.`,
  getReady: "برای امشب آماده شو",
  liveTable: "جدول زنده و حساب‌کشی‌ها",
  workshop: "کارگاه محله",
  workshopLine: (lvl: string, pct: string) => `سطح ${lvl} · ${pct}٪ جنس بیشتر برای همه`,
  godfather: "پدرخوانده",
  chat: "گپ محله",
  loadFailed: "نقشه‌ی شهر نیومد. یه بار دیگه امتحان کن.",
};

export const workshopText = {
  title: "کارگاه محله",
  about: "همه‌ی خانواده‌های محله با هم ماهی می‌ریزن. هر سطح، جنس محله رو برای همه ۵٪ بیشتر می‌کنه.",
  level: (n: number, max: number) => `سطح ${num(n)} از ${num(max)}`,
  bonusNow: (p: number) => `الان: ${num(p)}٪ بیشتر`,
  bonusNext: (p: number) => `سطح بعد: ${num(p)}٪`,
  progress: (a: string, b: string) => `${a} از ${b} ماهی`,
  mine: (a: string) => `سهم تو: ${a} ماهی`,
  give: "ماهی بده",
  onlyFish: "فقط ماهی قبول می‌کنه.",
  notEnough: "این‌قدر ماهی نداری",
  thanks: (a: string) => `${a} ماهی دادی به کارگاه. دمت گرم!`,
  levelUp: (n: number) => `کارگاه محله رسید به سطح ${num(n)}!`,
  levelUpNote: (p: number, g: string) => `حالا همه‌ی خانواده‌های اینجا ${num(p)}٪ ${g} بیشتر درمیارن.`,
  failed: "ماهی نرسید. دوباره امتحان کن.",
  maxed: "کارگاه به آخرین سطح رسیده. دمتون گرم!",
  top: "ده تا رفیق که بیشتر از همه کمک کردن",
  noTop: "هنوز کسی ماهی نداده. اولیش تو باش!",
  showAll: "همه رو ببین",
  showLess: "کمترش کن",
};

export const godfatherText = {
  title: "پدرخوانده",
  noControl: "هنوز هیچ محله‌ای شهر رو نگرفته. اولین جنگ محله‌ها که تموم بشه، پدرخوانده معلوم می‌شه.",
  holds: (d: string) => `از دیشب شهر دست ${d}ه`,
  eligible: "تو هم برای این محله جنگیدی. یه لطف ازش بخواه، فقط یکی.",
  forbidden: "فقط خانواده‌هایی که دیشب برای محله‌ی برنده جنگیدن، از پدرخوانده لطف می‌گیرن.",
  forbiddenHint: "امشب با محله‌ت بجنگ؛ اگه ببرید، نوبت تو هم می‌شه.",
  claimed: "لطفی که گرفتی",
  pick: "همینو می‌خوام",
  thanks: "پدرخوانده رفیقاش رو یادش نمی‌ره",
  failed: "نشد بگیری. دوباره امتحان کن.",
  until: "این فرصت تا جنگ بعدی سر جاشه",
};

/** Goods market and storage under /play (handoff pages 08-10). */
export const marketText = {
  title: "بازار جنس",
  sub: "با خانواده‌های دیگه جنس بخر و بفروش. پولش فقط ماهیه.",
  tabs: { buy: "خرید", sell: "فروش", mine: "آگهی‌های من", storage: "انبار" },
  goodsFilter: "کدوم جنس؟",
  seller: "فروشنده",
  left: (n: string) => `${n} تا مونده`,
  perUnit: "هر دونه",
  buy: "بخر",
  noOffers: (g: string) => `فعلاً کسی ${g} نمی‌فروشه. بعداً سر بزن یا خودت بفروش.`,
  buyTitle: (g: string) => `خرید ${g}`,
  howMany: "چندتا؟",
  total: "روی هم",
  yourFish: "ماهی‌ای که داری",
  notEnoughFish: "این‌قدر ماهی نداری",
  confirmBuy: (n: string) => `${n} تا بخر`,
  bought: (n: string, g: string) => `${n} تا ${g} خریدی`,
  quoteChanged: "این آگهی عوض شد یا تموم شد. لیست تازه رو ببین.",
  failed: "یه مشکلی پیش اومد. دوباره امتحان کن.",
  sellTitle: (g: string) => `فروش ${g}`,
  youHave: (n: string) => `تو انبارت ${n} تا داری`,
  qty: "تعداد",
  price: "قیمت هر دونه (ماهی)",
  fee: (p: number) => `${num(p)}٪ از ماهیِ هر فروش می‌سوزه`,
  youGet: "اگه همه‌ش فروش بره، می‌گیری",
  listIt: "بذار برای فروش",
  listed: (n: string, g: string) => `${n} تا ${g} گذاشتی برای فروش`,
  goodsLeave: "جنس همین الان از انبارت برداشته می‌شه و تا فروش بره یا آگهی رو برداری، کنار می‌مونه.",
  badQty: "تعداد باید بیشتر از صفر و تا جایی باشه که داری.",
  badPrice: (max: number) => `قیمت باید بین ۱ و ${num(max)} ماهی باشه.`,
  maxOffers: (n: number) => `حداکثر ${num(n)} آگهی باز می‌تونی داشته باشی. اول یکی رو بردار.`,
  openCount: (n: number, max: number) => `${num(n)} از ${num(max)} آگهی باز`,
  noMine: "آگهی بازی نداری.",
  sold: (a: string, b: string) => `${a} از ${b} فروش رفته`,
  cancel: "بردار",
  cancelTitle: "آگهی رو برداریم؟",
  cancelBody: "هرچی هنوز فروش نرفته برمی‌گرده به انبارت.",
  cancelYes: "آره، بردار",
  keep: "نه، بمونه",
  cancelled: "آگهی برداشته شد و جنس برگشت انبار",
  storageCap: (n: string) => `هر جنس تا ${n} تا جا داره`,
  perHour: (n: string) => `ساعتی ${n}`,
  noProduction: "تولید نداره",
  full: "پره! دیگه جا نداره",
  nearFull: "داره پر می‌شه",
  empty: "خالیه",
  storageNote: "انبار مخفی هر سطح ۳٬۰۰۰ تا و سردخونه هر سطح ۵٬۰۰۰ تا به جای هر جنس اضافه می‌کنه.",
  growStorage: "انبار بزرگ‌تر بساز",
  nightMarket: "بازار شب: لباس و وسایل",
};

/** Research under /play (handoff page 07). */
export const researchText = {
  title: "تحقیق",
  sub: "با فوت‌وفن، ترفند تازه یاد بگیر. هر ترفند یه بار یاد گرفته می‌شه و برای همیشه می‌مونه.",
  have: "فوت‌وفنی که داری",
  perHour: (n: string) => `ساعتی ${n}`,
  noIncome: "اتاق حساب‌وکتاب بساز تا فوت‌وفن بیاد.",
  learn: "یاد بگیر",
  learned: "یاد گرفتی",
  short: (n: string) => `${n} فوت‌وفن کم داری`,
  waitFor: (d: string) => `حدود ${d} دیگه جمع می‌شه`,
  needs: (list: string) => `اول اینا: ${list}`,
  done: (name: string) => `«${name}» رو یاد گرفتی!`,
  failed: "یاد گرفتن نشد. دوباره امتحان کن.",
  noFight: "ترفندها فقط برای مخفیگاه و کار و بارن؛ توی دعوا اثری ندارن.",
};

/** Crew under /play (handoff page 11). */
export const crewText = {
  strength: "زور نیروها",
  attack: "حمله",
  defense: "دفاع",
  carry: "جنس‌کشی",
  strengthNote: "حمله برای دستبرد و باندهای خیابونیه، دفاع جلوی دزدها رو می‌گیره، جنس‌کشی یعنی بعد از برد چقدر جنس برمی‌گردونی.",
  unitStats: (a: string, d: string, c: string) => `هر نفر: حمله ${a} • دفاع ${d} • جنس‌کشی ${c}`,
  needsBuilding: (b: string) => `اول ${b} بساز.`,
  capOf: (n: string, b: string) => `${b} الان جا برای ${n} نفر داره.`,
  title: "نیروها",
  sub: "پنگوئن بگیر و بهشون کار بده. هرچی روحیه بالاتر، کار بیشتر.",
  housing: (n: string, cap: string) => `${n} از ${cap} جا پره`,
  idle: (n: string) => `${n} تا بیکار`,
  morale: "روحیه",
  moraleLow: "روحیه پایینه! کافه مخفی بساز یا ساختمان اصلی رو ببر بالا. شلوغی هم روحیه رو میاره پایین.",
  moraleHint: "کافه مخفی، ساختمان اصلی و کارگاه محله روحیه رو می‌برن بالا؛ شلوغی میارتش پایین.",
  hire: "استخدام",
  hireHow: "چندتا؟",
  hireCost: (each: string, total: string) => `هر کدوم ${each} ماهی · روی هم ${total} ماهی`,
  hireBtn: "استخدام کن",
  hired: (n: string) => `${n} تا پنگوئن اومدن سر کار`,
  full: "جا نداری. ساختمان اصلی رو ببر بالا تا جا بیشتر بشه.",
  noFish: "ماهی کافی نداری",
  dismiss: (n: string) => `${n} تا بیکار رو بفرست خونه`,
  dismissed: "بیکارها رفتن خونه‌شون",
  jobs: "کارها",
  each: (n: string, what: string) => `هر کدوم ساعتی ${n} ${what}`,
  muscle: "دستبرد می‌زنن و از مخفیگاه دفاع می‌کنن",
  lookouts: "خبر میارن و جاسوس‌های رقیب رو می‌گیرن",
  nowMakes: "الان ساعتی درمیاد",
  unsaved: "هنوز ذخیره نشده",
  reset: "برگرد",
  save: "ذخیره کن",
  saved: "کارها ذخیره شد",
  overAssigned: "بیشتر از نیروهات کار دادی.",
  failed: "یه مشکلی پیش اومد. دوباره امتحان کن.",
  noCrew: "هنوز نیرویی نداری. چندتا استخدام کن.",
};

/** Operations (raids) and intelligence (scouting) under /play (handoff pages 14-15). */
export const opsText = {
  title: "عملیات",
  sub: "از مخفیگاه رقیب‌ها جنس بدزد. سکه هیچ‌وقت دزدیده نمی‌شه.",
  tabs: { raid: "دستبرد", intel: "خبرچین‌ها" },
  attack: "زور حمله",
  defense: "زور دفاع",
  muscle: (n: string) => `${n} تا قلدر`,
  lookouts: (n: string) => `${n} تا دیده‌بان`,
  protectedEach: (n: string) => `از هر جنس ${n} تا قایمه و دزدیده نمی‌شه`,
  nextRaid: (d: string) => `دستبرد بعدی: ${d} دیگه`,
  shielded: (d: string) => `تا ${d} دیگه کسی بهت دستبرد نمی‌زنه`,
  tooSmall: (n: string) => `اول ساختمان اصلی رو برسون به سطح ${n}`,
  tooSmallNote: "خانواده‌های تازه‌کار نه دستبرد می‌زنن، نه کسی بهشون دستبرد می‌زنه.",
  noTargets: "فعلاً هدفی نیست. رقیب‌هایی که هم‌اندازه‌ی تو هستن اینجا پیدا می‌شن.",
  targetLine: (owner: string, d: string, hq: string) => `${owner} · ${d} · ساختمان اصلی سطح ${hq}`,
  noMuscle: "قلدر نداری. از صفحه‌ی نیروها چندتا رو بذار قلدر.",
  toCrew: "برو نیروها",
  raid: "دستبرد بزن",
  scout: "خبرچین بفرست",
  scoutCost: (n: string) => `${n} ماهی`,
  raidWon: (name: string) => `دستبرد به ${name} جواب داد!`,
  raidLost: (name: string) => `دستبرد به ${name} نگرفت`,
  raidNote: (loot: string, lost: string) => `${loot} · ${lost} تا قلدر از دست دادی`,
  scoutOk: (name: string) => `خبرچینت از ${name} برگشت`,
  scoutCaught: (name: string) => `خبرچینت تو ${name} گیر افتاد`,
  failed: "نشد. دوباره امتحان کن.",
  history: "دستبردهای اخیر",
  noHistory: "هنوز دستبردی نبوده.",
  youRaided: (o: string) => `تو به ${o} زدی`,
  raidedYou: (o: string) => `${o} به تو زد`,
  won: "بردی",
  lost: "باختی",
  nothing: "هیچی",
  intelIntro: "خبرچین می‌ره ببینه رقیب چی داره. ممکنه گیر بیفته؛ اون‌وقت خبری نمیاد و طرف هم می‌فهمه.",
  noReport: "هنوز خبری نداری. برای یکی از رقیب‌ها خبرچین بفرست.",
  reportOf: (name: string) => `خبر از ${name}`,
  caught: "گیر افتاد، خبری نیومد",
  stale: "این خبر قدیمیه؛ شاید اوضاع عوض شده باشه",
  inStore: "تو انبارش",
  unknown: "معلوم نیست",
  defensePower: "زور دفاع",
  shieldUntil: (d: string) => `تا ${d} در امانه`,
  missionPick: "چه کاری ازش می‌خوای؟",
  missions: { scout: "سرک ساده", deep: "سرک کامل", sabotage: "خرابکاری" } as Record<string, string>,
  missionAbout: {
    scout: "می‌بینه چی تو انبارشه و چند تا نیرو داره.",
    deep: "همه‌ی ساختمون‌ها و تحقیق‌هاش رو هم می‌بینه. سخت‌تره.",
    sabotage: "دفاعش رو یه ساعت ضعیف می‌کنه. طرف فوری خبردار می‌شه. از همه سخت‌تر.",
  } as Record<string, string>,
  missionNeeds: (fish: string, lookouts: string) => `${fish} ماهی · دست‌کم ${lookouts} دیده‌بان`,
  needsRadio: "اتاق بی‌سیم می‌خواد",
  missionGo: (name: string) => `بفرست: ${name}`,
  sabotageOk: (name: string) => `خرابکاری تو ${name} جواب داد. یه ساعت دفاعش ضعیف‌تره`,
  buildings: "ساختمون‌هاش",
  research: "تحقیق‌هاش",
  noResearch: "هنوز هیچ تحقیقی نکرده",
  sabotagedUntil: (d: string) => `دفاعش تا ${d} دیگه ضعیف‌تره`,
  units: "نیروهای جنگی",
};

/** Hideout names: the server's default English name reads as «مخفیگاه». */
export function hideoutName(name: string): string {
  return !name || name === "Safehouse" ? "مخفیگاه" : name;
}

/** Second safehouse under /play (handoff page 12). */
export const branchText = {
  title: "مخفیگاه‌هات",
  sub: (n: number, max: number) => `${num(n)} از ${num(max)} · تیمت تو جنگ محله‌ها همیشه محله‌ی خونه‌ته`,
  home: "خونه",
  active: "الان اینجایی",
  goThere: "برو اونجا",
  went: (n: string) => `رفتی ${n}`,
  hqLine: (n: number) => `ساختمان اصلی سطح ${num(n)}`,
  send: "فرستادن جنس",
  sendFrom: (n: string) => `از ${n}`,
  sendTo: (n: string) => `بفرست به ${n}`,
  sendNote: (have: string, pct: number, arrive: string) => `${have} تا داری. ${num(pct)}٪ تو راه از دست می‌ره، پس ${arrive} تا می‌رسه.`,
  sent: (n: string) => `فرستادی به ${n}`,
  newTitle: "یه مخفیگاه دوم بزن",
  newAbout: "تو یه محله‌ی دیگه شعبه بزن تا جنس اونجا رو هم داشته باشی. ساختمون‌ها و نیروهای هر مخفیگاه جدان.",
  needs: "چی لازمه",
  needHq: (n: number) => `ساختمان اصلی خونه سطح ${num(n)}`,
  needTech: (name: string) => `ترفند «${name}»`,
  needCost: "خرجش (از مخفیگاهی که الان توشی)",
  pickDistrict: "کدوم محله؟",
  taken: "اینجا مخفیگاه داری",
  nameLabel: "اسمش (اگه خواستی)",
  found: "بزن بریم",
  confirmTitle: (d: string) => `تو ${d} مخفیگاه بزنیم؟`,
  confirmBody: "خرجش همین الان برداشته می‌شه و نمی‌شه پسش گرفت.",
  yes: "آره، بزن",
  no: "نه هنوز",
  founded: "مخفیگاه تازه‌ت آماده‌ست!",
  full: "به بیشترین تعداد مخفیگاه رسیدی.",
  failed: "یه مشکلی پیش اومد. دوباره امتحان کن.",
  toResearch: "برو تحقیق",
};

/** Battle hub under /play (handoff page 18; the plan is cards, not stances). */
export const battleText = {
  title: "دعوا",
  sub: "هر شب ساعت ۰۰:۰۰ پنگوئنت با نقشه‌ای که چیدی می‌جنگه.",
  steps: { PREP: "آماده شو", PLANNING: "حریف معلوم شد", LOCKED: "قفل شد", FIGHTING: "دعوا", SETTLED: "نتیجه" },
  stepTimes: { PREP: "", PLANNING: "۲۲:۰۰", LOCKED: "۲۳:۵۵", FIGHTING: "۰۰:۰۰", SETTLED: "" },
  left: { PREP: "تا معلوم شدن حریف", PLANNING: "تا قفل شدن نقشه", LOCKED: "تا شروع دعوا", FIGHTING: "", SETTLED: "تا دعوای بعدی" },
  stake: "سکه‌ی امشب",
  eligible: "امشب هستی. سکه ساعت ۲۳:۵۵ کنار گذاشته می‌شه.",
  notEligible: "برای دعوای امشب، تا ۲۳:۵۵ باید این‌قدر سکه داشته باشی.",
  yourPlan: "نقشه‌ی امشبت",
  planSaved: "ذخیره شده",
  planDraft: "هنوز ذخیره نکردی؛ اگه نکنی، نقشه‌ی پیش‌فرض بازی می‌شه.",
  finisher: "ضربه‌ی آخر",
  editPlan: "نقشه رو بچین",
  seeOpponent: "حریفت رو ببین و نقشه بچین",
  lockedNote: "نقشه قفل شد. امشب دیگه چیزی عوض نمی‌شه.",
  fighting: "دعواهای امشب داره انجام می‌شه. یه کم بعد از نصفه‌شب نتیجه‌ها میاد.",
  intel: "خبر از حریف",
  band: "حدود قدرتش",
  form: "دعواهای اخیرش",
  lastResult: "آخرین نتیجه",
  watch: "فیلم دعوا رو ببین",
  noFight: "امشب دعوایی برات ثبت نشد.",
  more: "بقیه‌ی دعواها",
  street: "دعوای کوچه",
  streetAbout: "تمرین با سایه‌ی بقیه، بی‌سکه",
  season: "لیگ و فصل",
  seasonAbout: "رتبه و جایزه‌ی آخر فصل",
  war: "جنگ محله‌ها",
  warAbout: "جدول زنده و حساب‌کشی",
  missions: "مأموریت‌ها",
  missionsAbout: "کار روزانه و هفتگی",
  penguin: "پنگوئن من",
  penguinAbout: "ظاهر و وسایل",
  practice: "سکه‌ها تستی‌ان؛ این نسخه پول واقعی جابه‌جا نمی‌کنه.",
  loadFailed: "اطلاعات دعوا نیومد. یه بار دیگه امتحان کن.",
  noArena: "هنوز دعوایی برنامه‌ریزی نشده. ساعت دوازده شب شروع می‌شه.",
};

/** /play/battle/plan: tonight's fight plan (4 stats, 3 cards, finisher, perks, practice). */
export const planText = {
  title: "نقشه‌ی دعوا",
  sub: "پنگوئنت رو برای امشب آماده کن",
  back: "برگرد به دعوا",
  fair: (budget: number) => `همه دقیقاً ${num(budget)} امتیاز دارن. وسیله‌ها فقط ظاهرن و تو دعوا اثری ندارن.`,
  pointsAll: "همه‌ی امتیازها خرج شد",
  pointsLeft: (n: number) => `${num(n)} امتیاز مونده`,
  pointsOver: (n: number) => `${num(n)} امتیاز زیادی`,
  statHint: {
    power: "ضربه‌هات محکم‌تر می‌شن",
    guard: "جون بیشتر و ضربه‌ی کمتر می‌خوری",
    speed: "زودتر می‌زنی و راحت‌تر جاخالی می‌دی",
    tactics: "کمتر خطا می‌ری و بهتر دفع می‌کنی",
  } as Record<string, string>,
  less: (s: string) => `${s} کمتر`,
  more: (s: string) => `${s} بیشتر`,
  gear: "ظاهر پنگوئن",
  gearNote: "فقط ظاهره، تو دعوا اثری نداره",
  gearEmpty: "خالی",
  gearEdit: "عوض کردن ظاهر",
  slot: { HEAD: "کلاه", BODY: "لباس", GADGET: "وسیله", TACTIC: "نشان" } as Record<string, string>,
  cards: "کارت هر مرحله",
  triangle: "یورش فریب رو می‌بره، فریب گارد رو، گارد یورش رو.",
  phases: ["دور ۱ تا ۴", "دور ۵ تا ۸", "دور ۹ به بعد"],
  phaseName: ["شروع", "وسط", "آخر"],
  cardHint: {
    RUSH: "محکم می‌زنی ولی راحت‌تر ضربه می‌خوری",
    GUARD: "کمتر ضربه می‌خوری و گاهی جواب می‌دی",
    FEINT: "از دفاع حریف رد می‌شی",
  } as Record<string, string>,
  finisher: "ضربه‌ی آخر",
  finisherSub: "دو برابر می‌زنه، یه بار تو هر دعوا",
  finisherNote: "اگه حریف همون لحظه گارد گرفته باشه، ممکنه دفعش کنه.",
  perks: "مهارت‌ها",
  perksCount: (n: number, of: number) => `${num(n)} از ${num(of)}`,
  perksFull: (n: number) => `فعلاً فقط ${num(n)} تا مهارت می‌تونی برداری. با بالا رفتن سطح بیشتر می‌شه.`,
  perksRule: "سطح ۳ دو تا و سطح ۶ سه تا مهارت می‌تونی برداری.",
  perkHint: {
    ICE_BLADE: "گاهی حریف رو یخ می‌زنه و کُندش می‌کنه",
    DEEP_CUT: "گاهی حریف رو زخمی می‌کنه و چند دور جون از دست می‌ده",
    WALL: "اولین ضربه‌ای که می‌خوری کمتر درد داره",
    SECOND_WIND: "وقتی جونت کم شد، یه بار یه کم جون می‌گیری",
    FIRST_STRIKE: "تو مرحله‌ی اول همیشه اول می‌زنی",
    THICK_SKIN: "ضربه‌های محکم حریف کمتر اذیتت می‌کنن",
    HUNTER: "وقتی جون حریف از تو کمتره، ضربه‌ی محکم بیشتر می‌زنی",
    COOL_HEAD: "تو مرحله‌ی آخر کمتر خطا می‌ری",
    RAGE: "وقتی جونت کم شد، محکم‌تر می‌زنی",
  } as Record<string, string>,
  practice: "تمرین با آدمک",
  practiceTag: "فقط تمرین",
  practiceSub: "همین نقشه رو (حتی قبل از ذخیره) صد بار جلوی یه آدمک امتحان کن. سکه‌ای جابه‌جا نمی‌شه.",
  practiceNeedsPoints: "اول همه‌ی امتیازها رو خرج کن.",
  practiceResult: (dummy: string, runs: number, wins: number) => `جلوی ${dummy} از ${num(runs)} دعوا ${num(wins)} تا رو بردی.`,
  practiceLeft: (n: number) => `${num(n)} تمرین دیگه برای امروز`,
  practiceDone: "تمرین‌های امروزت تموم شد.",
  locked: "نقشه‌ی امشب قفل شده. بعد از دعوا دوباره می‌تونی عوضش کنی.",
  saved: "ذخیره شده",
  unsaved: "هنوز ذخیره نشده",
  notSaved: "هنوز ذخیره نکردی. اگه نکنی، امشب نقشه‌ی پیش‌فرض بازی می‌شه.",
  incomplete: "اول همه‌ی امتیازها رو خرج کن",
  save: "آماده‌ی دعوا",
  saving: "دارم ذخیره می‌کنم…",
  undo: "برگرد",
  savedToast: "نقشه‌ات ذخیره شد. امشب با همین می‌ری تو دعوا.",
  failed: "یه مشکلی پیش اومد. دوباره امتحان کن.",
};

/** /play/battle/result/[id]: the replay and what the night gave. */
export const resultText = {
  title: "فیلم دعوا",
  sub: (date: string) => `دعوای شب • ${date}`,
  back: "برگرد به دعوا",
  you: "تو",
  vs: "در برابر",
  ghost: "حریف تمرینی",
  district: (name: string) => `محله‌ی ${name}`,
  level: (n: number) => `سطح ${num(n)}`,
  verdict: { WIN: "بردی!", LOSS: "باختی", DRAW: "مساوی شد" } as Record<string, string>,
  verdictSub: {
    WIN: "نقشه‌ات جواب داد. همین‌طور ادامه بده.",
    LOSS: "این بار نشد. پایین‌تر ببین چی رو عوض کنی.",
    DRAW: "هیچ‌کدوم کم نیاوردین.",
  } as Record<string, string>,
  gains: "چی گرفتی",
  coins: "سکه",
  testTag: "تستی",
  xp: "تجربه",
  rating: "امتیاز رتبه",
  replay: "فیلم دعوا",
  noReplay: "فیلمی از این دعوا نمونده، ولی نتیجه سر جاشه.",
  why: "چرا این‌جوری شد؟",
  tip: "یه نکته برای دفعه‌ی بعد",
  editPlan: "نقشه‌ی امشب رو بچین",
  verify: "این نتیجه رو خودت چک کن",
  rules: (v: string) => `نسخه‌ی قوانین ${v}`,
  notFound: "این دعوا پیدا نشد",
  notFoundSub: "فیلمی از این دعوا نداریم. شاید لینکش اشتباهه.",
  notYours: "این دعوا مال تو نیست",
  notSettled: "این دعوا هنوز تموم نشده. یه کم بعد از نصفه‌شب سر بزن.",
};

/** /play/war: tonight's district war, live and settled (handoff 20). */
export const warText = {
  title: "جنگ محله‌ها",
  sub: { none: "هنوز هیچ جنگی نشده", live: "جنگ در جریانه، هر چند ثانیه تازه می‌شه", done: "جنگ دیشب تموم شد" },
  back: "برگرد به دعوا",
  took: (name: string) => `${name} شهر رو گرفت!`,
  tied: "امشب مساوی شد!",
  tiedSub: "دو محله دقیقاً هم‌امتیاز شدن.",
  liveNow: "جنگ هنوز تموم نشده",
  liveSub: (fought: number, all: number) => `${num(fought)} از ${num(all)} دعوا انجام شده`,
  noneYet: "امشب هنوز کسی برای محله‌اش دعوا نکرده.",
  noneSub: "دعواهای امشب ساعت ۰۰:۰۰ شروع می‌شه.",
  single: "فقط یه محله امشب دعواکن داشت.",
  table: "جدول محله‌ها",
  points: (n: number) => `${num(n)} امتیاز`,
  record: (w: number, d: number, l: number) => `${num(w)} برد، ${num(d)} مساوی، ${num(l)} باخت`,
  fought: (f: number, all: number) => `${num(f)} از ${num(all)} دعوا شده`,
  front: (n: number) => `${num(n)} نفر خط مقدم، نتیجه‌شون دو برابر حساب می‌شه`,
  mine: "محله‌ی تو",
  yourResult: "سهم تو",
  outcome: { WON: "محله‌ات برد", LOST: "محله‌ات باخت", REFUNDED: "سکه‌ات برگشت" } as Record<string, string>,
  testTag: "تستی",
  coins: "سکه",
  weekly: (name: string, nights: number) => `این هفته شهر دست ${name}ه. ${num(nights)} شب از ۷ شب آخر رو برده.`,
  rules: "هر برد ۱ امتیاز، هر مساوی ۰٫۶ و هر باخت ۰٫۳ امتیاز داره. پنج دعواکن قوی هر محله خط مقدم‌ان و امتیازشون دو برابره. محله‌ی برنده سکه‌ها رو به همین نسبت بین دعواکن‌هاش پخش می‌کنه.",
  practice: "سکه‌ها تستی‌ان؛ این نسخه پول واقعی جابه‌جا نمی‌کنه.",
  rivals: "حساب‌کشی‌ها",
  rivalsEmpty: "اگه یه شب باختی، از صفحه‌ی نتیجه می‌تونی از حریفت بخوای دوباره باهات دعوا کنه.",
  rivalIn: (who: string) => `${who} ازت حساب‌کشی می‌خواد`,
  rivalOut: (who: string) => `از ${who} حساب‌کشی خواستی`,
  rivalStatus: { PENDING: "منتظر جواب", ACCEPTED: "قبول شد، شب بعد", DECLINED: "قبول نکرد", USED: "دعوا شد", EXPIRED: "تموم شد" } as Record<string, string>,
  accept: "قبوله",
  decline: "نه",
  city: "نقشه‌ی شهر",
};

/** /play/penguin: looks and gear (handoff 16). Gear is cosmetic only. */
export const penguinText = {
  title: "پنگوئن من",
  sub: "ظاهرش رو انتخاب کن. وسیله‌ها فقط ظاهرن و تو دعوا اثری ندارن.",
  back: "برگرد به دعوا",
  locked: "وسایل برای دعوای امشب قفل شده. بعد از دعوا دوباره عوضشون کن.",
  empty: "خالی",
  slotAria: (slot: string, item: string) => `${slot}: ${item}. عوض کردن`,
  stats: "امتیازهای دعوا",
  statsNote: "این‌ها رو تو نقشه‌ی دعوا می‌چینی. برای همه برابره.",
  editPlan: "نقشه‌ی دعوا",
  level: (n: number) => `سطح ${num(n)}`,
  xp: (have: number, need: number) => `${num(have)} از ${num(need)} تجربه`,
  pickTitle: (slot: string) => `انتخاب ${slot}`,
  pickSub: "فقط ظاهر پنگوئنت عوض می‌شه.",
  wearing: "الان تنشه",
  wear: "بپوش",
  takeOff: "درش بیار",
  none: (slot: string) => `هنوز ${slot} نداری.`,
  shop: "برو بازار شب",
  wore: "پوشیدش",
  tookOff: "درش آورد",
  lockedToast: "وسایل برای دعوای امشب قفل شده",
  failed: "عوض نشد. دوباره امتحان کن.",
  owned: (n: number) => `${num(n)} تا داری`,
};

/** /play/night-market: cosmetic gear for coins or vouchers (handoff 17). */
export const nightMarketText = {
  title: "بازار شب",
  sub: "هر شب ساعت ۰۰:۰۰ جنس‌ها عوض می‌شه",
  back: "برگرد به بازار",
  refresh: (left: string) => `جنس تازه تا ${left} دیگه`,
  refreshNow: "داره جنس تازه میاد…",
  cosmetic: "همه‌ی وسیله‌ها فقط ظاهرن و تو دعوا اثری ندارن.",
  test: "سکه‌ها تستی‌ان؛ این نسخه پول واقعی جابه‌جا نمی‌کنه.",
  testTag: "تستی",
  all: "همه",
  allRarity: "همه‌ی کمیابی‌ها",
  filterSlot: "نوع وسیله",
  filterRarity: "کمیابی",
  owned: "داریش",
  empty: "امروز این‌جور جنسی نداریم.",
  emptyAll: "فروشگاه امروز خالیه. نصفه‌شب جنس تازه میاد.",
  clear: "همه رو نشون بده",
  price: "قیمت",
  balance: "موجودیت",
  after: "بعد از خرید",
  short: "موجودیت کافی نیست.",
  wallet: "کیف پول",
  buy: "بخرش",
  buying: "دارم می‌خرم…",
  ownedNote: "اینو از قبل داری. از صفحه‌ی پنگوئن بپوشش.",
  toPenguin: "برو به پنگوئن من",
  bought: (name: string) => `${name} مال تو شد!`,
  boughtSub: "از صفحه‌ی پنگوئن بپوشش.",
  failed: "خرید انجام نشد. دوباره امتحان کن.",
  coins: "سکه",
  vouchers: "ژتون",
};

/** /play/missions: daily streak, the mentor's ten steps, daily and weekly missions (handoff 21-22). */
export const tasksText = {
  title: "کارهای امروز",
  sub: "هر روز سر بزن، کار کن، جایزه بگیر. جایزه‌ها ماهی و تجربه‌ست، هیچ‌وقت سکه.",
  back: "برگرد به مخفیگاه",
  streak: "سر زدن روزانه",
  streakSub: (n: number, best: number) => `${num(n)} روز پشت سر هم • بهترین: ${num(best)}`,
  broken: "یه روز جا موند و دوباره از روز اول شروع می‌شه.",
  freezes: (n: number, max: number) =>
    `یخ‌زن روزشمار: ${num(n)} از ${num(max)}. اگه یه روز نیای، یکیش خرج می‌شه و روزشمارت نمی‌پره. آخر هر هفته‌ی کامل یکی دیگه می‌گیری.`,
  freezeUsed: (n: number) => `${num(n)} روز نیومدی، ولی یخ‌زن روزشمارت رو نگه داشت. امروز بگیر تا ادامه پیدا کنه.`,
  day: (n: number) => `روز ${num(n)}`,
  today: "امروز",
  claimToday: (fish: number, xp: number) => `جایزه‌ی امروز رو بگیر: ${num(fish)} ماهی و ${num(xp)} تجربه`,
  claimed: "جایزه‌ی امروز رو گرفتی. فردا برگرد!",
  claiming: "دارم می‌گیرم…",
  streakToast: (fish: number, xp: number) => `${num(fish)} ماهی و ${num(xp)} تجربه گرفتی`,
  fish: (n: number) => `${num(n)} ماهی`,
  xp: (n: number) => `${num(n)} تجربه`,
  mentor: "قدم‌های اول با عمو یخی",
  mentorStep: (n: number, all: number) => `مرحله‌ی ${num(n)} از ${num(all)}`,
  mentorDone: "همه‌ی ده قدم رو رفتی. عمو یخی بهت افتخار می‌کنه!",
  mentorClaim: "جایزه‌م رو بده",
  mentorGo: "بریم",
  mentorToast: (fish: number, xp: number) => `آفرین! ${num(fish)} ماهی و ${num(xp)} تجربه گرفتی.`,
  reward: (fish: number, xp: number) => `${num(fish)} ماهی • ${num(xp)} تجربه`,
  later: "بعداً باز می‌شه",
  daily: "مأموریت‌های امروز",
  weekly: "مأموریت‌های این هفته",
  resets: (left: string) => `${left} دیگه عوض می‌شه`,
  chest: "صندوق هفته",
  chestOpen: "صندوق رو باز کن",
  chestDone: "صندوق این هفته رو باز کردی. هفته‌ی بعد یکی دیگه!",
  claim: "بگیر",
  go: "برو",
  done: "گرفتی",
  missionToast: (fish: number, xp: number) => `آفرین! ${num(fish)} ماهی و ${num(xp)} تجربه`,
  failed: "نشد جایزه رو بگیری. دوباره امتحان کن.",
};

/** /play/messages and /play/notifications (handoffs 23-24). */
export const socialText = {
  messages: "پیام‌ها",
  messagesSub: "با بقیه حرف بزن، با هم‌محله‌ای‌ها نقشه بکش.",
  back: "برگرد",
  inbox: "پیام‌ها",
  family: "گپ محله",
  alerts: "خبرها",
  alertsSub: "هر اتفاقی که برات افتاده، با لینک به همون‌جا.",
  newOnes: "تازه",
  earlier: "قبلی‌ها",
  unreadMessages: (n: number) => `${num(n)} پیام نخونده`,
  toMessages: "برو به پیام‌ها",
  emptyAlerts: "فعلاً خبری نیست",
  emptyAlertsSub: "هر وقت ساختمونی تموم بشه، دعوا کنی یا محله‌ها بجنگن، این‌جا خبرش میاد.",
  block: "بلاک کن",
  unblock: "از بلاک درش بیار",
  blockedNote: (who: string) => `${who} رو بلاک کردی. نه پیامش بهت می‌رسه، نه پیام تو بهش.`,
  blockedToast: (who: string) => `${who} بلاک شد`,
  unblockedToast: (who: string) => `${who} از بلاک دراومد`,
  emptyThread: "هنوز پیامی نیست",
  emptyThreadSub: (who: string) => `یه چیزی به ${who} بگو.`,
  to: (who: string) => `پیام به ${who}…`,
  sendFailed: "پیامت نرفت. دوباره بفرست.",
  failed: "نشد. دوباره امتحان کن.",
};

/** /play/achievements (handoff 25). The server awards them by itself; rewards are fish and XP. */
export const medalsText = {
  title: "مدال‌ها",
  sub: "کارهای بزرگ مدال دارن. خود بازی وقتی انجامش بدی بهت می‌ده.",
  back: "برگرد به پروفایل",
  count: (got: number, all: number) => `${num(got)} از ${num(all)} مدال`,
  earnedTotal: (fish: number, xp: number) => `تا حالا ${num(fish)} ماهی و ${num(xp)} تجربه از مدال‌ها گرفتی`,
  earned: "گرفتی",
  locked: "هنوز نگرفتی",
  on: (date: string) => `گرفته شده: ${date}`,
  how: "چطوری بگیرمش؟",
  all: "همه",
  got: "گرفته‌ها",
  todo: "مونده‌ها",
  empty: "این‌جا مدالی نیست.",
  progress: (have: number, need: number) => `${num(have)} از ${num(need)}`,
  close: "خیلی نزدیکی!",
};

/** /play/profile (handoff 27): rank, XP, quick links and device settings. */
export const profileText = {
  title: "پروفایل",
  back: "برگرد",
  level: (n: number) => `سطح ${num(n)}`,
  xpTo: (have: number, need: number, next: number) => `${num(have)} از ${num(need)} تجربه تا سطح ${num(next)}`,
  nextRank: (name: string, lvl: number) => `درجه‌ی بعد: ${name} در سطح ${num(lvl)}`,
  topRank: "به بالاترین درجه رسیدی!",
  ranks: "درجه‌ها",
  streak: "روز پشت سر هم",
  best: "بهترین رکورد",
  medals: "مدال",
  links: { achievements: "مدال‌ها", leaderboard: "بهترین‌ها", penguin: "پنگوئن من", wallet: "موجودی", missions: "کارهای امروز" },
  settings: "تنظیمات",
  language: "زبان",
  languageValue: "فارسی",
  languageNote: "فعلاً بازی فقط فارسیه.",
  motion: "حرکت کمتر",
  motionNote: "انیمیشن‌ها و لرزش‌ها خاموش می‌شن. فقط روی همین دستگاه.",
  sound: "صدا",
  soundNote: "صدای کوتاه موقع جایزه، دعوا و باز کردن صندوق. فقط روی همین دستگاه.",
  haptics: "لرزش گوشی",
  hapticsNote: "گوشی موقع اتفاق‌های مهم یه لرزش کوچیک می‌کنه.",
  saved: "ذخیره شد",
  offline: "اینترنتت قطعه. تنظیمات این صفحه روی همین دستگاه ذخیره می‌شه.",
  logout: "خروج از حساب",
  loggingOut: "دارم خارج می‌شم…",
  logoutFailed: "نشد خارج بشی. دوباره امتحان کن.",
  joined: (date: string) => `عضو از ${date}`,
};

/** /play/leaderboard (handoff 26). Ranks come from the server. */
export const boardText = {
  title: "بهترین‌ها",
  sub: "کی بالای جدول شهره؟",
  back: "برگرد",
  periods: { global: "کل", weekly: "این هفته", streak: "برد پشت سر هم" } as Record<string, string>,
  periodNote: {
    global: "بر اساس امتیاز رتبه‌ی دعواهای شبانه",
    weekly: "فقط دعواهای این هفته",
    streak: "بیشترین برد پشت سر هم الان",
  } as Record<string, string>,
  you: "خودت",
  yourPlace: "جای تو",
  notRanked: "هنوز تو این جدول نیستی. یه شب دعوا کن تا اسمت بیاد.",
  outside: "بیرون از این صفحه‌ای؛ جای دقیقت این‌جاست:",
  level: (n: number) => `سطح ${num(n)}`,
  record: (w: number, l: number, d: number) => `${num(w)} برد • ${num(l)} باخت • ${num(d)} مساوی`,
  winRate: (n: number) => `${num(n)}٪ برد`,
  streak: (n: number) => `${num(n)} برد پشت سر هم`,
  rating: "امتیاز",
  tie: "هم‌امتیاز",
  more: "بیشتر نشون بده",
  empty: "هنوز کسی تو این جدول نیست.",
  emptySub: "اولین دعواهای شبانه که تموم بشه، جدول پر می‌شه.",
  watch: "فیلم آخرین دعوات",
  moreBoards: "جدول‌های دیگه",
  boards: {
    raiders: "دزدهای هفته",
    builders: "سازنده‌ها",
    gangs: "باندشکن‌ها",
    boss: "زننده‌های رئیس",
    donors: "دست‌ودل‌بازها",
    families: "باندهای هفته",
  } as Record<string, string>,
  boardNote: {
    raiders: "کی این هفته بیشتر از همه با موفقیت دستبرد زده",
    builders: "جمع سطح همه‌ی ساختمون‌ها، تو همه‌ی مخفیگاه‌ها",
    gangs: "چند تا از باندهای خیابونی رو شکست داده",
    boss: "چقدر به رئیس محله‌ی این هفته ضربه زده",
    donors: "چقدر ماهی برای کار محله داده",
    families: "جمع بردهای شبانه‌ی اعضای باند تو این هفته",
  } as Record<string, string>,
  unit: {
    raiders: "دستبرد",
    builders: "سطح",
    gangs: "باند",
    boss: "ضربه",
    donors: "ماهی",
    families: "برد",
  } as Record<string, string>,
  resets: (s: string) => `از نو شروع می‌شه: ${s}`,
  notOnBoard: "هنوز تو این جدول نیستی.",
  noFamily: "هنوز تو هیچ باندی نیستی.",
};

/** Vacation mode card on /play/profile. */
export const vacationText = {
  title: "مرخصی",
  points: [
    "مخفیگاه‌هات تا آخر مرخصی در امانن و کسی بهشون دستبرد نمی‌زنه.",
    "تو دعوای شبانه نیستی و سکه‌ای کنار گذاشته نمی‌شه.",
    "روزشمارت نمی‌پره.",
    "خودت هم تا وقتی مرخصی هستی دستبرد نمی‌زنی و جاسوس نمی‌فرستی.",
  ],
  howLong: "چند روز؟",
  days: (n: number) => `${num(n)} روز`,
  start: "می‌خوام برم مرخصی",
  confirm: (n: number) => `باشه، ${num(n)} روز برو مرخصی`,
  started: "رفتی مرخصی. خوش بگذره!",
  on: (left: string) => `مرخصی هستی؛ ${left} دیگه تموم می‌شه.`,
  end: "زودتر برمی‌گردم",
  ended: "خوش برگشتی!",
  wait: (left: string) => `مرخصی بعدی ${left} دیگه آزاد می‌شه.`,
  note: (d: string) => `بعد از هر مرخصی باید ${d} روز صبر کنی تا دوباره بری.`,
  failed: "نشد. دوباره امتحان کن.",
};

/** /play/expeditions: the penguin's timed trips. */
export const expeditionText = {
  title: "سفر پنگوئن",
  sub: "پنگوئنت رو بفرست یه جای دور. وقتی برگرده، دستش پره.",
  dests: {
    harbor: { name: "بندر", about: "یه سر کوتاه به بندر، لای تورهای ماهیگیرها." },
    ice_market: { name: "بازار یخ", about: "بازار شلوغ پایین شهر؛ هم ماهی میاره هم جنس محله." },
    old_mine: { name: "معدن قدیمی", about: "تونل‌های تاریک زیر شهر. جنس کمیاب اونجا پیدا می‌شه." },
    north_pole: { name: "قطب شمال", about: "سفر دور و دراز. دست خالی برنمی‌گرده؛ شاید یه قاب کمیاب هم پیدا کنه." },
  } as Record<string, { name: string; about: string }>,
  stories: [
    "تو راه یه فک پیر رو از دست دزدها نجات داد و اونم یه کیسه بهش داد.",
    "یه شب تو یه کافه‌ی دنج موند و با یه ملوان پیر دوست شد.",
    "یه صندوق قدیمی زیر برف پیدا کرد. کسی هم دنبالش نبود!",
    "با یه مرغ دریایی سر یه ماهی دعوا کرد و برد.",
  ],
  time: (min: number) => (min < 60 ? `${num(min)} دقیقه` : `${num(min / 60)} ساعت`),
  gets: (fish: number) => `حدود ${num(fish)} ماهی`,
  getsRacket: (n: number) => `+ حدود ${num(n)} جنس محله`,
  getsRare: (n: number) => `+ حدود ${num(n)} جنس کمیاب`,
  getsXp: (n: number) => `${num(n)} تجربه`,
  rareFind: "شاید یه قاب کمیاب",
  locked: (lvl: number) => `از سطح ${num(lvl)}`,
  go: "بفرستش",
  away: (dest: string) => `پنگوئنت رفته ${dest}`,
  backIn: (left: string) => `${left} دیگه برمی‌گرده`,
  back: (dest: string) => `پنگوئنت از ${dest} برگشت!`,
  claim: "سوغاتی‌ش رو بگیر",
  got: "سوغاتی رفت تو مخفیگاهت",
  found: (name: string) => `یه چیز کمیاب هم پیدا کرد: ${name}`,
  history: "سفرهای قبلی",
  pick: "کجا بفرستیمش؟",
  note: "سفر کوتاه برای وقتی که زود برمی‌گردی؛ سفر بلند برای شب‌ها. هر بار فقط یه سفر.",
  failed: "نشد. دوباره امتحان کن.",
};

/** Titles from the hall of fame, next to names in chat and on profiles. */
export const titleText = {
  short: { champion: "قهرمان", podium: "سکو" } as Record<string, string>,
  long: (kind: string, season: number) => (kind === "champion" ? `🏆 قهرمان فصل ${num(season)}` : `🥉 سکوی فصل ${num(season)}`),
};

/** /play/hall: hall of fame. */
export const hallText = {
  title: "تالار افتخار",
  sub: "اسم‌هایی که شهر یادش نمی‌ره.",
  seasons: "قهرمان‌های فصل‌ها",
  season: (n: number) => `فصل ${num(n)}`,
  points: (n: number) => `${num(n)} امتیاز`,
  noSeasons: "هنوز هیچ فصلی تموم نشده. شاید اولین قهرمان تو باشی!",
  titles: "بیشترین قهرمانی",
  titlesUnit: "بار",
  bestStreaks: "طولانی‌ترین روزشمار",
  streakUnit: "روز",
  raidKings: "شاهان دستبرد",
  raidUnit: "دستبرد",
  bossSlayers: "غول‌کش‌ها",
  bossUnit: "ضربه",
  empty: "هنوز کسی نیست.",
  champNote: "نفر اول هر فصل قاب قهرمان می‌گیره و کنار اسمش تو گپ «قهرمان» می‌خوره. نفر دوم و سوم «سکو» می‌گیرن.",
};

/** /play/chest: the free daily chest. */
export const chestText = {
  title: "صندوق روزانه",
  sub: "هر روز یه صندوق مجانی. سکه توش نیست، ولی خیلی چیزای خوب هست.",
  open: "بازش کن",
  opening: "داره باز می‌شه…",
  opened: "صندوق امروز رو باز کردی",
  next: (s: string) => `صندوق بعدی ${s} دیگه`,
  inside: "تو صندوق امروز:",
  xp: (n: number) => `${num(n)} تجربه`,
  rarity: { common: "معمولی", good: "خوب", rare: "کمیاب", legend: "افسانه‌ای" } as Record<string, string>,
  cosmetic: (name: string) => `یه ظاهر تازه: ${name}`,
  wear: "برو بپوشش",
  odds: "شانس‌ها: معمولی ۵۵٪، خوب ۳۰٪، کمیاب ۱۲٪، افسانه‌ای ۳٪. هر چی سطحت بالاتر، صندوق پرتر.",
  failed: "نشد. دوباره امتحان کن.",
};

/** /play/wallet (handoff 28): read-only balances and activity. */
export const walletText = {
  title: "موجودی",
  sub: "هرچی داری و هرچی جابه‌جا شده.",
  back: "برگرد",
  test: "این نسخه‌ی آزمایشیه: سکه‌ها تستی‌ان و پول واقعی جابه‌جا نمی‌شه.",
  testTag: "تستی",
  fish: "ماهی",
  fishNote: "پول خیابون؛ با ساختمون‌ها و کار و بار درمیاد.",
  coins: "سکه",
  coinsNote: "برای دعوای شبانه و بازار شب.",
  reserved: (n: number) => `${num(n)} سکه کنار گذاشته شده (دعوای امشب یا برداشت در راه)`,
  vouchers: "ژتون",
  vouchersNote: "فقط برای خرید تو بازی؛ برداشت نمی‌شه.",
  activity: "تاریخچه",
  activitySub: "همه‌ی جابه‌جایی‌های سکه و ژتون، تازه‌ترین بالا.",
  all: "همه",
  coinsOnly: "سکه",
  vouchersOnly: "ژتون",
  empty: "هنوز تراکنشی نداری.",
  unavailable: "موجودی الان در دسترس نیست. یه کم بعد دوباره سر بزن.",
};

/** /welcome (handoff 01): the publish landing and sign-in. */
export const welcomeText = {
  brand: "پنگو",
  tagline: "بساز، معامله کن، بجنگ. شهر یخ‌زده مال کیه؟",
  premise: [
    "رئیس یه خانواده‌ی تازه‌کاری. یه مخفیگاه داری و ۵۰۰ ماهی برای شروع.",
    "ساختمون بساز، نیرو بگیر، جنس بفروش و تو محله‌ت اسم دربکن.",
    "هر شب ساعت ۰۰:۰۰ پنگوئنت با نقشه‌ای که چیدی می‌جنگه و محله‌ها سر شهر دعوا می‌کنن.",
  ],
  districts: "محله‌های شهر",
  placed: "بازی خودش تو خلوت‌ترین محله جات می‌ده.",
  test: "این نسخه‌ی آزمایشیه: سکه‌ها تستی‌ان و پول واقعی جابه‌جا نمی‌شه.",
  formTitle: "ورود یا ساختن حساب",
  formSub: "اسم تازه بزنی، برات حساب ساخته می‌شه. اسمی که داری، می‌ری تو همون حساب.",
  username: "اسم کاربری",
  password: "رمز",
  usernameHint: "۳ تا ۲۴ حرف",
  passwordHint: "دست‌کم ۱۰ حرف",
  go: "ادامه",
  going: "دارم وارد می‌شم…",
  welcome: "خوش اومدی!",
  signedIn: (name: string) => `خوش برگشتی ${name}!`,
  continue: "برو تو بازی",
  needsActivation: "حسابت ساخته شد. یه قدم مونده تا فعال بشه.",
  activate: "فعال‌سازی حساب",
  noServer: "به سرور نرسیدیم. اینترنتت رو چک کن.",
  classic: "نسخه‌ی قبلی",
};

/** Outside notifications: Telegram, Bale and browser push (on /play/notifications). */
export const notifyText = {
  title: "خبرم کن",
  sub: "وقتی تو بازی نیستی، خبرهای مهم رو روی گوشیت بگیر: ساختت تموم شد، بهت دستبرد زدن، حریف امشبت معلوم شد.",
  channels: { telegram: "تلگرام", bale: "بله" } as Record<string, string>,
  connect: "وصل کن",
  disconnect: "قطع کن",
  connected: "وصله",
  openBot: (name: string) => `برو به ربات ${name} و دکمه‌ی «شروع» رو بزن.`,
  waiting: "منتظرم تو ربات «شروع» رو بزنی…",
  check: "زدم، ببین وصل شد؟",
  notYet: "هنوز وصل نشده. تو ربات دکمه‌ی «شروع» رو زدی؟",
  linkedToast: (ch: string) => `${ch} وصل شد`,
  unlinkedToast: (ch: string) => `${ch} قطع شد`,
  push: "اعلان همین مرورگر",
  pushOn: "روشن کن",
  pushOff: "خاموش کن",
  pushOnNow: "روی این دستگاه روشنه",
  pushDenied: "مرورگرت اجازه‌ی اعلان نداده. از تنظیمات مرورگر اجازه بده.",
  pushUnsupported: "این مرورگر اعلان نمی‌گیره. تلگرام یا بله رو امتحان کن.",
  pushOnToast: "اعلان روشن شد",
  pushOffToast: "اعلان خاموش شد",
  quiet: "شب‌ها ساکت باش",
  quietNote: "از ۲۳:۳۰ تا ۸ صبح پیامی نمی‌فرستیم، جز یادآوری قفل نبرد و دستبرد.",
  muted: "فعلاً هیچی نفرست",
  none: "فعلاً هیچ راهی برای خبر دادن روشن نیست.",
  failed: "نشد. دوباره امتحان کن.",
};

/** /play/gangs: the 30 street gangs every player climbs alone. */
export const gangsText = {
  title: "باندهای خیابونی",
  sub: "۳۰ تا باند بی‌صاحب تو کوچه‌پس‌کوچه‌ها. هر کدوم رو بزنی، جنس‌هاش مال تو می‌شه و نوبت بعدی می‌رسه. به هیچ آدم واقعی دست نمی‌زنی.",
  gang: (n: number) => `باند شماره‌ی ${num(n)}`,
  of: (n: number, all: number) => `${num(n)} از ${num(all)}`,
  names: ["بچه‌محل‌های شر", "دار و دسته‌ی کوچه‌ی بن‌بست", "قاچاقچی‌های اسکله", "باند کلاه‌قرمزها", "یخ‌دزدها", "برادرهای سیبیلو"],
  yourAttack: "حمله‌ی تو",
  theirDefense: "دفاع اونا",
  chance: (p: number) => `شانس برد: حدود ${num(Math.round(p * 100))}٪`,
  loot: "اگه ببری",
  lootNote: (pct: number) => (pct > 0 ? `سمساری‌ت ${num(pct)}٪ بیشترش می‌کنه. جنس‌کشی نیروهات سقفشه.` : "جنس‌کشی نیروهات سقفشه."),
  losses: (w: number, l: number) => `هر دعوا یه کم نیرو می‌گیره: اگه ببری حدود ${num(w)}٪، اگه ببازی حدود ${num(l)}٪ (وکیل و درمونگاه کمش می‌کنن).`,
  attack: "حمله کن",
  resting: (t: string) => `نیروهات دارن نفس می‌گیرن. ${t} دیگه آماده‌ان.`,
  noFighters: "اول به چند تا از نیروها کار دعوایی بده (قلدر، تیرانداز، …).",
  toCrew: "برو به نیروها",
  won: (loot: string) => `بردی! ${loot} گرفتی. باند بعدی باز شد.`,
  lost: "این بار نشد. نیروهات رو بیشتر کن و دوباره بیا.",
  lostCrew: (n: number) => `${num(n)} نفر از نیروهات زخمی شدن و رفتن.`,
  cleared: "همه‌ی باندهای خیابونی رو زدی! تو حالا صاحب کوچه‌هایی.",
  record: (w: number, f: number) => `${num(w)} برد از ${num(f)} دعوا`,
  failed: "نشد. دوباره امتحان کن.",
};

/** /play/boss: the weekly district boss. */
export const bossText = {
  title: "رئیس محله",
  sub: "هر هفته یه غول به محله‌ت حمله می‌کنه. همه‌ی هم‌محله‌ای‌ها با هم می‌زننش. وقتی بیفته، همه به اندازه‌ی ضربه‌شون جایزه می‌گیرن.",
  names: {
    walrus_king: "شاه شیرماهی",
    seal_twins: "دوقلوهای فک",
    orca_don: "دون نهنگ قاتل",
    polar_bear: "خرس قطبی",
  } as Record<string, string>,
  hp: "جون",
  endsIn: (t: string) => `${t} تا آخر هفته وقت دارین`,
  hit: "بزن!",
  hitsLeft: (n: number, all: number) => `امروز ${num(n)} از ${num(all)} ضربه‌ت مونده`,
  noHits: "ضربه‌های امروزت تموم شد. فردا دوباره بیا.",
  hitNote: (fish: number) => `هر ضربه ${num(fish)} ماهی هم بهت می‌ده. زورش از حمله‌ی نیروهاته.`,
  yourAttack: (n: number, pct: number) => (pct > 0 ? `حمله‌ی تو: ${num(n)} (+${num(pct)}٪ با اتاق بی‌سیم)` : `حمله‌ی تو: ${num(n)}`),
  pot: (n: number) => `جایزه‌ی کل: ${num(n)} ماهی، بین همه به اندازه‌ی ضربه‌شون. سه نفر اول ۵۰ تجربه هم می‌گیرن.`,
  damage: (n: number) => `${num(n)} ضربه زدی!`,
  killed: "رئیس افتاد! جایزه‌ها پخش شد.",
  defeated: "رئیس این هفته زمین خورده. هفته‌ی بعد یکی دیگه میاد.",
  board: "بیشترین ضربه‌ها",
  you: "تو",
  yourDamage: (n: number) => `ضربه‌ی تو تا حالا: ${num(n)}`,
  reward: (n: number) => `${num(n)} ماهی`,
  empty: "هنوز کسی نزده. اولیش تو باش!",
  failed: "نشد. دوباره امتحان کن.",
};
