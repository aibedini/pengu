package integrity

// NightResult is one staked night fight from one fighter's side.
type NightResult struct {
	Night    string
	UserID   string
	Opponent string
	Result   string // WIN, LOSS, DRAW
}

// Flag kinds.
const (
	FlagRepeatLoss    = "REPEAT_LOSS_TO_SAME" // lost to the same fighter again and again
	FlagLossStreak    = "LOSS_STREAK"         // long run of staked losses
	FlagSharedIPFight = "SHARED_IP_FIGHT"     // fought someone who signs in from the same IP
)

// Thresholds for the tank-watch.
const (
	RepeatLossMin = 2 // losses to one opponent inside the window
	LossStreakMin = 6 // staked losses in a row
)

// Flag is a tank-watch signal for admin review.
type Flag struct {
	UserID  string
	OtherID string
	Kind    string
	Detail  map[string]any
}

// TankWatch looks at the last nights of staked fights (oldest first) and
// returns the signals raised by tonight's results. Only fighters who
// fought tonight are flagged, so a flag is raised once.
func TankWatch(tonight string, history []NightResult, sharedIP func(a, b string) bool) []Flag {
	var flags []Flag
	lossesTo := map[[2]string]int{}
	streak := map[string]int{}
	foughtTonight := map[string]NightResult{}
	for _, r := range history {
		if r.Result == "LOSS" {
			lossesTo[[2]string{r.UserID, r.Opponent}]++
			streak[r.UserID]++
		} else {
			streak[r.UserID] = 0
		}
		if r.Night == tonight {
			foughtTonight[r.UserID] = r
		}
	}
	for uid, r := range foughtTonight {
		if r.Result == "LOSS" {
			if n := lossesTo[[2]string{uid, r.Opponent}]; n >= RepeatLossMin {
				flags = append(flags, Flag{UserID: uid, OtherID: r.Opponent, Kind: FlagRepeatLoss, Detail: map[string]any{"losses": n}})
			}
			if n := streak[uid]; n >= LossStreakMin {
				flags = append(flags, Flag{UserID: uid, Kind: FlagLossStreak, Detail: map[string]any{"streak": n}})
			}
		}
		if sharedIP != nil && uid < r.Opponent && sharedIP(uid, r.Opponent) {
			flags = append(flags, Flag{UserID: uid, OtherID: r.Opponent, Kind: FlagSharedIPFight, Detail: map[string]any{"result": r.Result}})
		}
	}
	return flags
}
