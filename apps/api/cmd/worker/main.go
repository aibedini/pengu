// Command worker runs the PENGU night worker: it watches game-local time
// and drives the night cycle — 23:55 loadout lock + stake escrow, 00:00
// matchmake/simulate/settle. All night steps are exactly-once, so ticks
// can safely retry within their windows. It also prunes expired sessions.
package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"os/signal"
	"syscall"
	"time"

	"pengu/internal/config"
	"pengu/internal/hideout"
	"pengu/internal/ledger"
	"pengu/internal/night"
	"pengu/internal/notify"
	"pengu/internal/store"
)

const tickInterval = 15 * time.Second

func main() {
	log.SetFlags(log.LstdFlags | log.Lmicroseconds)
	runNight := flag.String("run-night", "", "lock and resolve one fight night (YYYY-MM-DD), then exit")
	flag.Parse()

	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("config: %v", err)
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	st, err := store.New(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("store: %v", err)
	}
	defer st.Close()

	svc := night.New(cfg, st, ledger.New(st.Pool()))
	loc, err := time.LoadLocation(cfg.GameTimezone)
	if err != nil {
		log.Fatalf("timezone: %v", err)
	}
	if *runNight != "" {
		nightDate, err := time.ParseInLocation("2006-01-02", *runNight, loc)
		if err != nil {
			log.Fatalf("run-night: expected YYYY-MM-DD: %v", err)
		}
		locked, skipped, err := svc.LockPhase(ctx, nightDate)
		if err != nil {
			log.Fatalf("run-night: lock phase: %v", err)
		}
		log.Printf("run-night: %s locked=%d skipped=%d", *runNight, locked, skipped)
		if _, _, err := svc.PairNight(ctx, nightDate); err != nil {
			log.Fatalf("run-night: pairing: %v", err)
		}
		if _, err := svc.FreezeBuilds(ctx, nightDate); err != nil {
			log.Fatalf("run-night: freeze builds: %v", err)
		}
		if err := svc.RunNight(ctx, nightDate); err != nil {
			log.Fatalf("run-night: resolve: %v", err)
		}
		log.Printf("run-night: %s complete", *runNight)
		return
	}
	lockH, lockM := parseHHMMOr(cfg.LoadoutLockTime, 23, 55)
	fightH, fightM := parseHHMMOr(cfg.FightTime, 0, 0)
	pairH, pairM := parseHHMMOr(cfg.PairingTime, lockH, lockM)
	if pairH*60+pairM > lockH*60+lockM {
		pairH, pairM = lockH, lockM // pairing can't come after the build lock
	}

	log.Printf("pengu worker started (env=%s, tick=%s, pairing=%02d:%02d, lock=%02d:%02d, fight=%02d:%02d, tz=%s)",
		cfg.AppEnv, tickInterval, pairH, pairM, lockH, lockM, fightH, fightM, cfg.GameTimezone)

	hs := hideout.New(st.Pool())
	go runHideoutEvents(ctx, hs)

	ns := notify.New(st.Pool(), cfg)
	ns.PollBots(ctx)
	go runNotify(ctx, ns, hs, loc, lockH, lockM)

	ticker := time.NewTicker(tickInterval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			log.Printf("worker shutting down")
			return
		case t := <-ticker.C:
			tick(ctx, svc, st, t, loc, schedule{pairH, pairM, lockH, lockM, fightH, fightM})
		}
	}
}

// schedule is the night timetable in game time.
type schedule struct{ pairH, pairM, lockH, lockM, fightH, fightM int }

func tick(ctx context.Context, svc *night.Service, st *store.Store, now time.Time, loc *time.Location, sc schedule) {
	local := now.In(loc)
	midnight := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, loc)
	pairAt := midnight.Add(time.Duration(sc.pairH)*time.Hour + time.Duration(sc.pairM)*time.Minute)
	lockAt := midnight.Add(time.Duration(sc.lockH)*time.Hour + time.Duration(sc.lockM)*time.Minute)
	fightAt := midnight.Add(time.Duration(sc.fightH)*time.Hour + time.Duration(sc.fightM)*time.Minute)

	// Planning window [pairingTime, 24:00): escrow stakes for tomorrow's
	// night (fight at 00:00) and fix every fighter's opponent. The fight
	// for night N happens at N 00:00; pairing is the evening before.
	if !local.Before(pairAt) {
		night := midnight.AddDate(0, 0, 1)
		nightStr := night.Format("2006-01-02")
		if run, err := st.GetNightRun(ctx, nightStr); err != nil || run.LockedAt == nil {
			locked, skipped, err := svc.LockPhase(ctx, night)
			if err != nil {
				log.Printf("worker: lock phase: %v", err)
			} else {
				log.Printf("worker: lock phase for %s: %d locked, %d skipped", nightStr, locked, skipped)
			}
		}
		if pairs, unmatched, err := svc.PairNight(ctx, night); err != nil {
			log.Printf("worker: pairing: %v", err)
		} else if pairs+unmatched > 0 {
			log.Printf("worker: paired %s: %d fights, %d unmatched", nightStr, pairs, unmatched)
		}
	}

	// Build lock [lockTime, 24:00): freeze every fighter's build.
	if !local.Before(lockAt) {
		night := midnight.AddDate(0, 0, 1)
		if run, err := st.GetNightRun(ctx, night.Format("2006-01-02")); err == nil && run.BuildsFrozenAt == nil {
			if n, err := svc.FreezeBuilds(ctx, night); err != nil {
				log.Printf("worker: freeze builds: %v", err)
			} else {
				log.Printf("worker: froze %d builds for %s", n, night.Format("2006-01-02"))
			}
		}
	}

	// Fight window [fightTime, lockTime): run tonight's night. RunNight is
	// exactly-once, so the window stays open until the next lock to catch
	// up after a worker restart, deploy or failed attempt instead of
	// silently skipping the night (and leaving stakes in escrow).
	fightEnd := pairAt
	if !fightEnd.After(fightAt) {
		fightEnd = fightAt.Add(time.Minute)
	}
	if !local.Before(fightAt) && local.Before(fightEnd) {
		night := midnight
		if run, err := st.GetNightRun(ctx, night.Format("2006-01-02")); err != nil || run.CompletedAt == nil {
			log.Printf("worker: running night %s", night.Format("2006-01-02"))
			if err := svc.RunNight(ctx, night); err != nil {
				log.Printf("worker: night run: %v", err)
			} else {
				log.Printf("worker: night %s complete", night.Format("2006-01-02"))
			}
		}
	}

	if n, err := st.DeleteExpiredSessions(ctx); err != nil {
		log.Printf("worker: prune sessions: %v", err)
	} else if n > 0 {
		log.Printf("worker: pruned %d expired sessions", n)
	}
}

func parseHHMMOr(s string, defH, defM int) (int, int) {
	var h, m int
	if _, err := fmt.Sscanf(s, "%d:%d", &h, &m); err != nil {
		return defH, defM
	}
	return h, m
}

// hideoutEventInterval bounds how late an unvisited hideout sees a finished
// build; a player who opens their hideout completes it immediately anyway.
const (
	hideoutEventInterval = 2 * time.Second
	hideoutEventBatch    = 500
)

// runHideoutEvents completes due constructions. Several worker replicas can
// run it at once: hideouts are claimed with FOR UPDATE SKIP LOCKED.
func runHideoutEvents(ctx context.Context, svc *hideout.Service) {
	t := time.NewTicker(hideoutEventInterval)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			for {
				n, err := svc.ProcessDue(ctx, hideoutEventBatch)
				if err != nil {
					log.Printf("worker: hideout events: %v", err)
					break
				}
				if n > 0 {
					log.Printf("worker: completed %d constructions", n)
				}
				if n < hideoutEventBatch {
					break
				}
			}
		}
	}
}

// runNotify sends new notifications out every few seconds and runs the
// reminder checks once a minute.
func runNotify(ctx context.Context, ns *notify.Service, hs *hideout.Service, loc *time.Location, lockH, lockM int) {
	t := time.NewTicker(5 * time.Second)
	defer t.Stop()
	var lastRemind time.Time
	storage := func(ctx context.Context, userID string) string {
		v, err := hs.Get(ctx, userID)
		if err != nil || v.Cap <= 0 {
			return ""
		}
		for _, g := range []string{hideout.Fish, v.Racket} {
			if v.Stock[g] >= v.Cap*1000 && v.PerHour[g] > 0 {
				return g
			}
		}
		return ""
	}
	for {
		select {
		case <-ctx.Done():
			return
		case now := <-t.C:
			ns.ExpeditionsBack(ctx)
			for {
				n, err := ns.Dispatch(ctx, 200)
				if err != nil {
					log.Printf("worker: notify dispatch: %v", err)
					break
				}
				if n < 200 {
					break
				}
			}
			if now.Sub(lastRemind) >= time.Minute {
				lastRemind = now
				local := now.In(loc)
				lockAt := time.Date(local.Year(), local.Month(), local.Day(), lockH, lockM, 0, 0, loc)
				if n := ns.Remind(ctx, now, lockAt, storage); n > 0 {
					log.Printf("worker: %d reminders", n)
				}
			}
		}
	}
}
