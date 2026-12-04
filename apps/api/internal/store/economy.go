package store

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

// --- Deposits ---

// Deposit is a row of the deposits table.
type Deposit struct {
	ID           string
	UserID       string
	TxHash       string
	AmountUSDT   *float64
	Status       string
	RejectReason *string
	CreatedAt    time.Time
	CreditedAt   *time.Time
}

// GetDepositByTxHash fetches a deposit by its (unique) tx hash.
func (s *Store) GetDepositByTxHash(ctx context.Context, txHash string) (Deposit, error) {
	var d Deposit
	err := s.pool.QueryRow(ctx,
		`SELECT id, user_id, tx_hash, amount_usdt, status, reject_reason, created_at, credited_at
		 FROM deposits WHERE tx_hash = $1`,
		txHash,
	).Scan(&d.ID, &d.UserID, &d.TxHash, &d.AmountUSDT, &d.Status, &d.RejectReason, &d.CreatedAt, &d.CreditedAt)
	if err != nil {
		return Deposit{}, err
	}
	return d, nil
}

// CreateDepositCredited inserts an already-credited deposit (fake-money
// mode) inside the caller's transaction. A repeat with the same tx hash is
// a no-op (the unique constraint makes the operation idempotent).
func (s *Store) CreateDepositCredited(ctx context.Context, tx pgx.Tx, userID, txHash string, amountUSDT float64) error {
	if _, err := tx.Exec(ctx,
		`INSERT INTO deposits (user_id, tx_hash, amount_usdt, status, credited_at)
		 VALUES ($1, $2, $3, 'CREDITED', now())
		 ON CONFLICT (tx_hash) DO NOTHING`,
		userID, txHash, amountUSDT,
	); err != nil {
		return fmt.Errorf("store: insert deposit: %w", err)
	}
	return nil
}

// ListDeposits returns a user's deposits, newest first.
func (s *Store) ListDeposits(ctx context.Context, userID string) ([]Deposit, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT id, user_id, tx_hash, amount_usdt, status, reject_reason, created_at, credited_at
		 FROM deposits WHERE user_id = $1 ORDER BY created_at DESC`,
		userID,
	)
	if err != nil {
		return nil, fmt.Errorf("store: list deposits: %w", err)
	}
	defer rows.Close()

	out := []Deposit{}
	for rows.Next() {
		var d Deposit
		if err := rows.Scan(&d.ID, &d.UserID, &d.TxHash, &d.AmountUSDT, &d.Status, &d.RejectReason, &d.CreatedAt, &d.CreditedAt); err != nil {
			return nil, fmt.Errorf("store: scan deposit: %w", err)
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

// --- Market ---

// ListActiveItems returns the full active item catalog.
func (s *Store) ListActiveItems(ctx context.Context) ([]Item, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT `+itemColumns+` FROM items i WHERE i.active = true ORDER BY i.slot, i.name`,
	)
	if err != nil {
		return nil, fmt.Errorf("store: list items: %w", err)
	}
	defer rows.Close()

	out := []Item{}
	for rows.Next() {
		var it Item
		if err := rows.Scan(&it.ID, &it.Name, &it.Slot, &it.Rarity, &it.AssetURL,
			&it.BasePower, &it.BaseGuard, &it.BaseSpeed, &it.BaseTactics,
			&it.Effect, &it.PriceCash, &it.PriceVoucher, &it.Active); err != nil {
			return nil, fmt.Errorf("store: scan item: %w", err)
		}
		out = append(out, it)
	}
	return out, rows.Err()
}

// GetItem fetches a catalog item by id.
func (s *Store) GetItem(ctx context.Context, itemID string) (Item, error) {
	var it Item
	err := s.pool.QueryRow(ctx,
		`SELECT `+itemColumns+` FROM items i WHERE i.id = $1`,
		itemID,
	).Scan(&it.ID, &it.Name, &it.Slot, &it.Rarity, &it.AssetURL,
		&it.BasePower, &it.BaseGuard, &it.BaseSpeed, &it.BaseTactics,
		&it.Effect, &it.PriceCash, &it.PriceVoucher, &it.Active)
	if err != nil {
		return Item{}, err
	}
	return it, nil
}

// InventoryOwned reports whether the user already owns the catalog item.
func (s *Store) InventoryOwned(ctx context.Context, tx pgx.Tx, userID, itemID string) (bool, error) {
	var exists bool
	err := tx.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM inventory WHERE user_id = $1 AND item_id = $2)`,
		userID, itemID,
	).Scan(&exists)
	if err != nil {
		return false, fmt.Errorf("store: check ownership: %w", err)
	}
	return exists, nil
}

// InsertInventoryItem grants a catalog item to the user inside the
// caller's transaction and returns the inventory row id.
func (s *Store) InsertInventoryItem(ctx context.Context, tx pgx.Tx, userID, itemID string) (string, error) {
	var id string
	err := tx.QueryRow(ctx,
		`INSERT INTO inventory (user_id, item_id) VALUES ($1, $2)
		 ON CONFLICT (user_id, item_id) DO NOTHING
		 RETURNING id`,
		userID, itemID,
	).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		// Already owned (concurrent insert); return the existing row.
		if err := tx.QueryRow(ctx,
			`SELECT id FROM inventory WHERE user_id = $1 AND item_id = $2`,
			userID, itemID,
		).Scan(&id); err != nil {
			return "", fmt.Errorf("store: fetch inventory row: %w", err)
		}
		return id, nil
	}
	if err != nil {
		return "", fmt.Errorf("store: insert inventory: %w", err)
	}
	return id, nil
}

// --- Daily tasks ---

// DailyTask is a row of the daily_tasks catalog.
type DailyTask struct {
	Key              string
	Title            string
	Description      string
	RewardXP         int
	RewardVoucher    int
	RewardPrepPoints int
	Target           int
}

// TaskState pairs a catalog task with the user's progress for a given day.
type TaskState struct {
	Task      DailyTask
	Progress  int
	Completed bool
}

// ListTaskStates returns every catalog task with the user's progress for
// the given (game-timezone) day.
func (s *Store) ListTaskStates(ctx context.Context, userID string, day time.Time) ([]TaskState, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT t.key, t.title, t.description, t.reward_xp, t.reward_voucher, t.reward_prep_points, t.target,
		        COALESCE(p.progress, 0), p.completed_at IS NOT NULL
		 FROM daily_tasks t
		 LEFT JOIN daily_task_progress p
		   ON p.task_key = t.key AND p.user_id = $1 AND p.day = $2
		 ORDER BY t.key`,
		userID, day.Format("2006-01-02"),
	)
	if err != nil {
		return nil, fmt.Errorf("store: list tasks: %w", err)
	}
	defer rows.Close()

	out := []TaskState{}
	for rows.Next() {
		var ts TaskState
		if err := rows.Scan(&ts.Task.Key, &ts.Task.Title, &ts.Task.Description,
			&ts.Task.RewardXP, &ts.Task.RewardVoucher, &ts.Task.RewardPrepPoints, &ts.Task.Target,
			&ts.Progress, &ts.Completed); err != nil {
			return nil, fmt.Errorf("store: scan task state: %w", err)
		}
		out = append(out, ts)
	}
	return out, rows.Err()
}

// GetDailyTask fetches one catalog task (pgx.ErrNoRows when unknown).
func (s *Store) GetDailyTask(ctx context.Context, key string) (DailyTask, error) {
	var t DailyTask
	err := s.pool.QueryRow(ctx,
		`SELECT key, title, description, reward_xp, reward_voucher, reward_prep_points, target
		 FROM daily_tasks WHERE key = $1`,
		key,
	).Scan(&t.Key, &t.Title, &t.Description, &t.RewardXP, &t.RewardVoucher, &t.RewardPrepPoints, &t.Target)
	if err != nil {
		return DailyTask{}, err
	}
	return t, nil
}

// ErrTaskAlreadyCompleted is returned when a completed task is completed
// again on the same day.
var ErrTaskAlreadyCompleted = errors.New("store: task already completed today")

// TaskProgressResult describes the outcome of RecordTaskProgress.
type TaskProgressResult struct {
	Task          DailyTask
	Progress      int
	JustCompleted bool
}

// RecordTaskProgress atomically increments today's progress for a task.
// When the increment reaches the target it marks the row completed and
// credits the (capped) prep points. Returns ErrTaskAlreadyCompleted when
// the task was already completed today.
func (s *Store) RecordTaskProgress(ctx context.Context, tx pgx.Tx, userID string, task DailyTask, day time.Time, prepCap int) (TaskProgressResult, error) {
	dayStr := day.Format("2006-01-02")
	var progress int
	var completedAt *time.Time
	err := tx.QueryRow(ctx,
		`INSERT INTO daily_task_progress (user_id, task_key, day, progress)
		 VALUES ($1, $2, $3, 1)
		 ON CONFLICT (user_id, task_key, day) DO UPDATE
		 SET progress = daily_task_progress.progress + 1
		 WHERE daily_task_progress.completed_at IS NULL
		 RETURNING progress, completed_at`,
		userID, task.Key, dayStr,
	).Scan(&progress, &completedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return TaskProgressResult{}, ErrTaskAlreadyCompleted
	}
	if err != nil {
		return TaskProgressResult{}, fmt.Errorf("store: record task progress: %w", err)
	}

	res := TaskProgressResult{Task: task, Progress: progress}
	if completedAt != nil || progress < task.Target {
		return res, nil
	}

	// Reached the target: complete now and credit capped prep points.
	res.JustCompleted = true
	if task.RewardPrepPoints > 0 {
		var todayPrep int
		if err := tx.QueryRow(ctx,
			`SELECT COALESCE(SUM(prep_points_earned), 0)
			 FROM daily_task_progress WHERE user_id = $1 AND day = $2`,
			userID, dayStr,
		).Scan(&todayPrep); err != nil {
			return TaskProgressResult{}, fmt.Errorf("store: sum prep points: %w", err)
		}
		earned := task.RewardPrepPoints
		if remaining := prepCap - todayPrep; earned > remaining {
			earned = max(remaining, 0)
		}
		if _, err := tx.Exec(ctx,
			`UPDATE daily_task_progress
			 SET completed_at = now(), prep_points_earned = $4
			 WHERE user_id = $1 AND task_key = $2 AND day = $3`,
			userID, task.Key, dayStr, earned,
		); err != nil {
			return TaskProgressResult{}, fmt.Errorf("store: complete task: %w", err)
		}
	} else {
		if _, err := tx.Exec(ctx,
			`UPDATE daily_task_progress
			 SET completed_at = now()
			 WHERE user_id = $1 AND task_key = $2 AND day = $3`,
			userID, task.Key, dayStr,
		); err != nil {
			return TaskProgressResult{}, fmt.Errorf("store: complete task: %w", err)
		}
	}
	return res, nil
}

// AddXP credits XP to the player's stats inside the caller's transaction.
// Level follows XP: 1 + floor(sqrt(xp / 40)) (see progress.LevelForXP).
func (s *Store) AddXP(ctx context.Context, tx pgx.Tx, userID string, xp int) error {
	if _, err := tx.Exec(ctx,
		`UPDATE player_stats SET xp = xp + $2,
		        level = GREATEST(level, 1 + floor(sqrt((xp + $2) / 40.0))::int),
		        updated_at = now() WHERE user_id = $1`,
		userID, xp,
	); err != nil {
		return fmt.Errorf("store: add xp: %w", err)
	}
	return nil
}

// TodayPrepPoints returns the prep points the user earned on the given day.
func (s *Store) TodayPrepPoints(ctx context.Context, userID string, day time.Time) (int, error) {
	var n int
	err := s.pool.QueryRow(ctx,
		`SELECT COALESCE(SUM(prep_points_earned), 0)
		 FROM daily_task_progress WHERE user_id = $1 AND day = $2`,
		userID, day.Format("2006-01-02"),
	).Scan(&n)
	if err != nil {
		return 0, fmt.Errorf("store: today prep points: %w", err)
	}
	return n, nil
}
