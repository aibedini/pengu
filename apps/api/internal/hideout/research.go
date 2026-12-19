package hideout

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
)

// Knowhow is the research point a counting room produces. It is kept in the
// stock map next to goods (milli-units) but has no storage cap and is never a
// tradeable good.
const Knowhow = "knowhow"

// Research branches.
const (
	BranchStreets = "streets" // money and production
	BranchBrains  = "brains"  // know-how and paperwork
	BranchDocks   = "docks"   // storage and smuggling
	BranchMuscle  = "muscle"  // crew, fighting and spying
)

// Tech is one node of the research tree. Researching it is instant: the
// family pays know-how and the effect applies from that moment.
type Tech struct {
	Key         string
	Name        string
	Branch      string
	Cost        int64 // know-how, whole units
	Requires    []string
	Description string
	Effect      string

	FishPct    int // fish production bonus
	RacketPct  int // district-good production bonus
	KnowhowPct int // know-how production bonus
	StoragePct int // storage cap bonus
	CostCutPct int // construction cost reduction, every good
	AttackPct  int // crew attack bonus
	DefensePct int // crew defence bonus
	TimeCutPct int // construction time reduction
	Protected  int // extra raid-protected goods per kind
	Hideouts   int // more hideouts allowed
}

// Tech keys.
const (
	TechProtectionMoney  = "protection_money"
	TechProhibition      = "prohibition"
	TechLaborOrganizing  = "labor_organizing"
	TechCookedBooks      = "cooked_books"
	TechLedgers          = "ledgers"
	TechBribery          = "bribery"
	TechOffTheBooks      = "off_the_books"
	TechThinkTank        = "think_tank"
	TechLooseFloorboards = "loose_floorboards"
	TechNightBoats       = "night_boats"
	TechRefrigeration    = "refrigeration"
	TechBulkDeals        = "bulk_deals"
	TechFranchise        = "franchise"
	TechFence            = "fence"
	TechBlackMarket      = "black_market"
	TechPrintingPress    = "printing_press"
	TechMastermind       = "mastermind_plan"
	TechEmpire           = "empire"
	TechDynasty          = "dynasty"
	TechWatchPosts       = "watch_posts"
	TechDeepVaults       = "deep_vaults"
	TechCustomsContacts  = "customs_contacts"
	TechStreetTraining   = "street_training"
	TechGetawayCars      = "getaway_cars"
	TechGunsmith         = "gunsmith"
	TechFortify          = "fortify"
	TechWiretap          = "wiretap"
	TechStreetDoctor     = "street_doctor"
	TechLegalTeam        = "legal_team"
	TechIronDiscipline   = "iron_discipline"
)

// Techs is the research tree in display order (by branch, then depth).
var Techs = []Tech{
	{Key: TechProtectionMoney, Name: "Protection money", Branch: BranchStreets, Cost: 40,
		Description: "Every shop on the block pays a little, every week.", Effect: "+5% fish production.", FishPct: 5},
	{Key: TechProhibition, Name: "Prohibition", Branch: BranchStreets, Cost: 90, Requires: []string{TechProtectionMoney},
		Description: "The city bans the good stuff. The family sells it anyway.", Effect: "Unlocks the speakeasy."},
	{Key: TechLaborOrganizing, Name: "Labor organizing", Branch: BranchStreets, Cost: 150, Requires: []string{TechProtectionMoney},
		Description: "The workers get a union. The union gets a family.", Effect: "Unlocks the union hall."},
	{Key: TechCookedBooks, Name: "Cooked books", Branch: BranchStreets, Cost: 400, Requires: []string{TechProhibition, TechLaborOrganizing},
		Description: "Two sets of books: one for the taxman, one for the boss.", Effect: "+10% fish and district-good production.",
		FishPct: 10, RacketPct: 10},

	{Key: TechLedgers, Name: "Ledgers", Branch: BranchBrains, Cost: 30,
		Description: "Write it all down. Then hide the book.", Effect: "+10% know-how.", KnowhowPct: 10},
	{Key: TechBribery, Name: "Bribery", Branch: BranchBrains, Cost: 120, Requires: []string{TechLedgers},
		Description: "Learn which inspector takes cash and which takes fish.", Effect: "Unlocks the fixer's office."},
	{Key: TechOffTheBooks, Name: "Off the books", Branch: BranchBrains, Cost: 350, Requires: []string{TechBribery},
		Description: "Jobs that never happened, done by crews that don't exist.", Effect: "Unlocks the night crew."},
	{Key: TechFranchise, Name: "Franchise", Branch: BranchBrains, Cost: 500, Requires: []string{TechBribery},
		Description: "The family name opens doors in other districts.", Effect: "Allows a second hideout in another district."},
	{Key: TechThinkTank, Name: "Think tank", Branch: BranchBrains, Cost: 700, Requires: []string{TechOffTheBooks, TechCookedBooks},
		Description: "The smartest penguins in the city, on retainer.", Effect: "+20% know-how.", KnowhowPct: 20},

	{Key: TechLooseFloorboards, Name: "Loose floorboards", Branch: BranchDocks, Cost: 50,
		Description: "There is always room under the floor.", Effect: "+10% storage.", StoragePct: 10},
	{Key: TechNightBoats, Name: "Night boats", Branch: BranchDocks, Cost: 150, Requires: []string{TechLooseFloorboards},
		Description: "Engines off, lights off, cargo in.", Effect: "Unlocks the smuggler's dock."},
	{Key: TechRefrigeration, Name: "Refrigeration", Branch: BranchDocks, Cost: 300, Requires: []string{TechNightBoats},
		Description: "Fish keeps longer on ice. So does everything else.", Effect: "Unlocks cold storage."},
	{Key: TechBulkDeals, Name: "Bulk deals", Branch: BranchDocks, Cost: 500, Requires: []string{TechRefrigeration},
		Description: "Buy the whole truck, not the crate.", Effect: "-5% construction cost.", CostCutPct: 5},

	{Key: TechFence, Name: "Fence", Branch: BranchStreets, Cost: 250, Requires: []string{TechProtectionMoney},
		Description: "A friend who turns hot goods into cold fish.", Effect: "Unlocks the pawn shop."},
	{Key: TechBlackMarket, Name: "Black market", Branch: BranchStreets, Cost: 1200, Requires: []string{TechCookedBooks, TechFence},
		Description: "A whole market that does not exist on any map.", Effect: "+15% fish and district-good production.",
		FishPct: 15, RacketPct: 15},
	{Key: TechPrintingPress, Name: "Printing press", Branch: BranchBrains, Cost: 450, Requires: []string{TechLedgers},
		Description: "If you can print it, you can sell it.", Effect: "Unlocks the print shop."},
	{Key: TechEmpire, Name: "Empire", Branch: BranchBrains, Cost: 1500, Requires: []string{TechFranchise},
		Description: "One district is a family. Three is an empire.", Effect: "Allows a third hideout.", Hideouts: 1},
	{Key: TechMastermind, Name: "Mastermind plan", Branch: BranchBrains, Cost: 2000, Requires: []string{TechThinkTank},
		Description: "A plan so good it has a plan B, C and D.", Effect: "+25% know-how.", KnowhowPct: 25},
	{Key: TechDynasty, Name: "Dynasty", Branch: BranchBrains, Cost: 3000, Requires: []string{TechEmpire},
		Description: "The family name outlives everyone in it.", Effect: "Allows a fourth hideout.", Hideouts: 1},
	{Key: TechWatchPosts, Name: "Watch posts", Branch: BranchDocks, Cost: 120, Requires: []string{TechLooseFloorboards},
		Description: "A kid on every corner with a whistle.", Effect: "Unlocks the watchtower."},
	{Key: TechDeepVaults, Name: "Deep vaults", Branch: BranchDocks, Cost: 800, Requires: []string{TechBulkDeals},
		Description: "Dig down. Then dig some more.", Effect: "+20% storage and +500 raid-protected goods of each kind.",
		StoragePct: 20, Protected: 500},
	{Key: TechCustomsContacts, Name: "Customs contacts", Branch: BranchDocks, Cost: 1200, Requires: []string{TechDeepVaults},
		Description: "The harbour inspector is a cousin now.", Effect: "-10% construction time.", TimeCutPct: 10},

	{Key: TechStreetTraining, Name: "Street training", Branch: BranchMuscle, Cost: 60,
		Description: "Teach the crew to throw a proper punch.", Effect: "+10% attack. Unlocks the gym.", AttackPct: 10},
	{Key: TechGetawayCars, Name: "Getaway cars", Branch: BranchMuscle, Cost: 150, Requires: []string{TechStreetTraining},
		Description: "Nobody catches a penguin in a fast car.", Effect: "Unlocks the garage and drivers."},
	{Key: TechFortify, Name: "Fortify", Branch: BranchMuscle, Cost: 200, Requires: []string{TechStreetTraining},
		Description: "Sandbags, steel doors, a dog that never sleeps.", Effect: "+10% defence. Unlocks the bunker and bodyguards.", DefensePct: 10},
	{Key: TechGunsmith, Name: "Gunsmith", Branch: BranchMuscle, Cost: 250, Requires: []string{TechStreetTraining},
		Description: "An old penguin who can fix anything that shoots.", Effect: "Unlocks the armory and shooters."},
	{Key: TechWiretap, Name: "Wiretap", Branch: BranchMuscle, Cost: 300, Requires: []string{TechWatchPosts},
		Description: "Every phone in the district has a second listener.", Effect: "Unlocks the radio room."},
	{Key: TechStreetDoctor, Name: "Street doctor", Branch: BranchMuscle, Cost: 350, Requires: []string{TechFortify},
		Description: "Stitches with no questions.", Effect: "Unlocks the clinic."},
	{Key: TechLegalTeam, Name: "Legal team", Branch: BranchMuscle, Cost: 400, Requires: []string{TechGunsmith, TechBribery},
		Description: "Three lawyers, one judge's phone number.", Effect: "Unlocks the law office and lawyers."},
	{Key: TechIronDiscipline, Name: "Iron discipline", Branch: BranchMuscle, Cost: 900, Requires: []string{TechLegalTeam, TechStreetDoctor},
		Description: "Nobody runs. Nobody talks.", Effect: "+15% attack and +15% defence.", AttackPct: 15, DefensePct: 15},
}

// TechSpec returns the tech for key.
func TechSpec(key string) (Tech, bool) {
	for _, t := range Techs {
		if t.Key == key {
			return t, true
		}
	}
	return Tech{}, false
}

// techLevel is the Levels key that marks a researched tech (value 1).
func techLevel(key string) string { return "tech:" + key }

// Researched reports whether levels include tech key.
func Researched(levels Levels, key string) bool { return levels[techLevel(key)] > 0 }

// bonuses sums the effects of every researched tech.
func bonuses(levels Levels) Tech {
	var b Tech
	for _, t := range Techs {
		if Researched(levels, t.Key) {
			b.FishPct += t.FishPct
			b.RacketPct += t.RacketPct
			b.KnowhowPct += t.KnowhowPct
			b.StoragePct += t.StoragePct
			b.CostCutPct += t.CostCutPct
			b.AttackPct += t.AttackPct
			b.DefensePct += t.DefensePct
			b.TimeCutPct += t.TimeCutPct
			b.Protected += t.Protected
			b.Hideouts += t.Hideouts
		}
	}
	return b
}

// MissingTechs returns the prerequisites of t that are not researched yet.
func MissingTechs(t Tech, levels Levels) []string {
	var out []string
	for _, r := range t.Requires {
		if !Researched(levels, r) {
			out = append(out, r)
		}
	}
	return out
}

// Errors returned by Research.
var (
	ErrUnknownTech       = errors.New("hideout: unknown tech")
	ErrAlreadyResearched = errors.New("hideout: already researched")
	ErrTechLocked        = errors.New("hideout: research prerequisites not met")
	ErrNotEnoughKnowhow  = errors.New("hideout: not enough know-how")
)

func (s *Service) loadResearch(ctx context.Context, tx pgx.Tx, c *hideoutRow) error {
	rows, err := tx.Query(ctx, `SELECT tech FROM hideout_research WHERE hideout_id = $1`, c.id)
	if err != nil {
		return fmt.Errorf("hideout: load research: %w", err)
	}
	defer rows.Close()
	c.techs = nil
	for rows.Next() {
		var k string
		if err := rows.Scan(&k); err != nil {
			return err
		}
		c.techs = append(c.techs, k)
	}
	return rows.Err()
}

// Research spends know-how on a tech. Its effect applies from now on: goods
// are settled at the old rates first.
func (s *Service) Research(ctx context.Context, userID, key string) (View, error) {
	t, ok := TechSpec(key)
	if !ok {
		return View{}, ErrUnknownTech
	}
	now := s.now()
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return View{}, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	c, err := s.lockHideoutByUser(ctx, tx, userID, now)
	if err != nil {
		return View{}, err
	}
	if err := s.syncStock(ctx, tx, c, now); err != nil {
		return View{}, err
	}
	levels := c.levels()
	if Researched(levels, key) {
		return View{}, ErrAlreadyResearched
	}
	if len(MissingTechs(t, levels)) > 0 {
		return View{}, ErrTechLocked
	}
	cost := Cost{Knowhow: t.Cost}
	if !CanAfford(c.stock, cost) {
		return View{}, ErrNotEnoughKnowhow
	}
	c.stock = Pay(c.stock, cost)
	if _, err := tx.Exec(ctx,
		`INSERT INTO hideout_research (hideout_id, tech, researched_at) VALUES ($1, $2, $3)`, c.id, key, now); err != nil {
		return View{}, fmt.Errorf("hideout: research: %w", err)
	}
	if err := s.persistStock(ctx, tx, c); err != nil {
		return View{}, err
	}
	c.techs = append(c.techs, key)
	v, err := s.view(ctx, tx, c, now)
	if err != nil {
		return View{}, err
	}
	return v, tx.Commit(ctx)
}

// TechOption is one tech as this hideout sees it.
type TechOption struct {
	Tech       Tech
	Researched bool
	Missing    []string
}

func techOptions(levels Levels) []TechOption {
	out := make([]TechOption, 0, len(Techs))
	for _, t := range Techs {
		out = append(out, TechOption{Tech: t, Researched: Researched(levels, t.Key), Missing: MissingTechs(t, levels)})
	}
	return out
}
