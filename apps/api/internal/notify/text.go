// Package notify sends in-game notifications outside the game: to a
// Telegram or Bale bot chat and as browser push. The game only writes rows
// to `notifications`; the worker picks the ones worth a buzz, words them in
// plain spoken Persian and sends them.
package notify

import (
	"fmt"
	"strconv"
)

// Message is one outside notification: a short title, a line of text and
// the app path it opens.
type Message struct {
	Title string
	Body  string
	Path  string
}

var buildingFa = map[string]string{
	"headquarters":  "ساختمون اصلی",
	"stash_house":   "انبار مخفی",
	"fish_market":   "ماهی‌فروشی",
	"racket":        "کارگاه",
	"speakeasy":     "کافه مخفی",
	"union_hall":    "پاتوق کارگرها",
	"fixer_office":  "دفتر پارتی",
	"smuggler_dock": "اسکله قاچاق",
	"night_crew":    "بنّاهای شب‌کار",
	"cold_storage":  "سردخونه",
	"counting_room": "اتاق حساب‌وکتاب",
	"armory":        "اسلحه‌خونه",
	"garage":        "گاراژ",
	"law_office":    "دفتر وکیل",
	"bunker":        "پناهگاه",
	"clinic":        "درمونگاه",
	"watchtower":    "برج دیده‌بانی",
	"pawn_shop":     "سمساری",
	"gym":           "باشگاه",
	"print_shop":    "چاپخونه",
	"radio_room":    "اتاق بی‌سیم",
}

var goodFa = map[string]string{
	"fish": "ماهی", "ice": "یخ", "pearls": "مروارید", "contraband": "قاچاق", "arms": "اسلحه",
}

func faDigits(s string) string {
	out := []rune{}
	for _, r := range s {
		if r >= '0' && r <= '9' {
			r = '۰' + (r - '0')
		}
		out = append(out, r)
	}
	return string(out)
}

func faNum(v any) string {
	switch n := v.(type) {
	case float64:
		return faDigits(strconv.FormatInt(int64(n), 10))
	case int:
		return faDigits(strconv.Itoa(n))
	case int64:
		return faDigits(strconv.FormatInt(n, 10))
	case string:
		return faDigits(n)
	}
	return ""
}

func str(p map[string]any, k string) string {
	if v, ok := p[k].(string); ok {
		return v
	}
	return ""
}

// Render words a notification for outside delivery. ok is false for kinds
// that are not worth a buzz on the phone.
func Render(kind string, p map[string]any) (Message, bool) {
	switch kind {
	case "build_complete":
		name := buildingFa[str(p, "building")]
		if name == "" {
			name = "ساختمونت"
		}
		return Message{"ساختت تموم شد 🏗️", fmt.Sprintf("%s به سطح %s رسید. بیا بعدی رو شروع کن.", name, faNum(p["level"])), "/play"}, true
	case "raided":
		if b, _ := p["lost"].(bool); b {
			return Message{"بهت دستبرد زدن! 🚨", fmt.Sprintf("%s از مخفیگاهت جنس برد. بیا جوابش رو بده.", str(p, "from")), "/play/raids"}, true
		}
		return Message{"دزدها دست خالی رفتن 💪", fmt.Sprintf("%s اومد دستبرد بزنه ولی بزن‌بهادرهات بیرونش کردن.", str(p, "from")), "/play/raids"}, true
	case "scout_caught":
		return Message{"یه جاسوس گرفتیم 👀", fmt.Sprintf("دیده‌بان‌هات یه جاسوس از طرف %s گرفتن.", str(p, "from")), "/play/raids"}, true
	case "sabotaged":
		return Message{"تو مخفیگاهت خرابکاری شد 🔧", fmt.Sprintf("آدمای %s دفاعت رو یه ساعت ضعیف کردن. حواست باشه، شاید بخوان دستبرد بزنن.", str(p, "from")), "/play/raids"}, true
	case "pact_request":
		return Message{"پیشنهاد پیمان 🤝", fmt.Sprintf("باند %s می‌خواد با باندتون پیمان ببنده.", str(p, "family")), "/play/family?tab=turf"}, true
	case "pact_accepted":
		return Message{"پیمان بسته شد 🤝", fmt.Sprintf("باند %s پیمان رو قبول کرد. دیگه به هم دستبرد نمی‌زنید.", str(p, "family")), "/play/family?tab=turf"}, true
	case "pact_ended":
		return Message{"پیمان شکست 💔", fmt.Sprintf("باند %s پیمانش رو با شما شکست.", str(p, "family")), "/play/family?tab=turf"}, true
	case "fight_result":
		switch str(p, "result") {
		case "WIN":
			return Message{"دیشب بردی! 🏆", "پنگوئنت دعوای دیشب رو برد. بیا فیلمش رو ببین.", "/play/battle"}, true
		case "LOSS":
			return Message{"دیشب باختی", "این بار نشد. بیا ببین کجا کم آوردی و نقشه‌ی امشب رو بچین.", "/play/battle"}, true
		}
		return Message{"دعوای دیشب مساوی شد", "بیا فیلمش رو ببین و برای امشب آماده شو.", "/play/battle"}, true
	case "turf_result":
		return Message{"جنگ محله‌ها تموم شد", "ببین دیشب کدوم محله شهر رو گرفت.", "/play/war"}, true
	case "opponent_ready":
		return Message{"حریف امشبت معلوم شد ⚔️", "بیا حریفت رو ببین و نقشه‌ت رو تا قبل از قفل بچین.", "/play/battle"}, true
	case "message":
		return Message{"پیام تازه ✉️", fmt.Sprintf("%s برات پیام فرستاد.", str(p, "from")), "/play/messages/" + str(p, "from")}, true
	case "trade_sold":
		return Message{"جنست فروش رفت 💰", fmt.Sprintf("%s از جنست خرید و %s ماهی گرفتی.", str(p, "buyer"), faNum(p["fish"])), "/play/trade"}, true
	case "family_help":
		return Message{"یه هم‌باندی کمکت کرد 🤝", fmt.Sprintf("%s ساختت رو جلو انداخت.", str(p, "from")), "/play"}, true
	case "family_jailed":
		return Message{"یه هم‌باندی افتاد زندان 🚔", fmt.Sprintf("%s گیر پلیس افتاد. می‌تونی وثیقه‌ش رو بدی.", str(p, "who")), "/play/jobs"}, true
	case "heist_planned":
		return Message{"باند داره نقشه می‌کشه 🗺️", "یه دستبرد باندی راه افتاده. بیا جات رو بگیر.", "/play/family"}, true
	case "heist_done":
		return Message{"دستبرد باندی تموم شد", "بیا ببین چی شد و سهمت چقدره.", "/play/family"}, true
	case "bounty_placed":
		return Message{"سرت جایزه گذاشتن 🎯", "یکی برای سرت جایزه گذاشته. حواست باشه!", "/play/bounties"}, true
	case "rivalry_request":
		return Message{"یکی ازت انتقام می‌خواد", fmt.Sprintf("%s می‌خواد دوباره باهات دعوا کنه.", str(p, "from")), "/play/friends"}, true
	case "admin_gift":
		return Message{"برات هدیه اومده 🎁", "یه هدیه از طرف بازی برات رسیده. بیا ببین.", "/play/notifications"}, true
	case "boss_spawned":
		return Message{"رئیس محله اومده 👹", "رئیس این هفته‌ی محله پیداش شد. با هم‌محله‌ای‌ها بزنیدش.", "/play/boss"}, true
	case "boss_defeated":
		return Message{"رئیس محله زمین خورد! 🎉", "جایزه‌ت آماده‌ست. بیا بگیرش.", "/play/boss"}, true
	case "expedition_back":
		return Message{"پنگوئنت برگشت 🧭", "از سفر برگشته و دست پر اومده. بیا سوغاتی‌ش رو بگیر.", "/play/expeditions"}, true
	case "lock_soon":
		return Message{"۱۰ دقیقه تا قفل نبرد ⏰", "اگه می‌خوای نقشه‌ت رو عوض کنی، الان وقتشه.", "/play/battle"}, true
	case "storage_full":
		g := goodFa[str(p, "good")]
		if g == "" {
			g = "جنس"
		}
		return Message{"انبارت پر شده 📦", fmt.Sprintf("دیگه %s جا نمی‌گیره و تولید وایستاده. بیا خرجش کن یا انبار رو بزرگ کن.", g), "/play"}, true
	case "energy_full":
		return Message{"انرژیت پره ⚡", "می‌تونی بری سراغ کار خلاف. انرژی پر هدر می‌ره.", "/play/jobs"}, true
	case "chest_ready":
		return Message{"صندوق امروزت آماده‌ست 🎁", "یه صندوق رایگان منتظرته. بیا بازش کن.", "/play/chest"}, true
	case "streak_risk":
		return Message{"روزشمارت داره می‌سوزه 🔥", "امروز هنوز سر نزدی. یه سر بزن تا روزشمارت نپره.", "/play"}, true
	}
	return Message{}, false
}

// Urgent kinds go out even in quiet hours.
func Urgent(kind string) bool {
	return kind == "lock_soon" || kind == "raided"
}
