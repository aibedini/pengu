package httpapi

import (
	"errors"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"pengu/internal/ledger"
	"pengu/internal/store"
)

// prepPointsCap is the daily prep-point ceiling (fixed for the MVP).
const prepPointsCap = 10

type taskRewardDTO struct {
	XP           int `json:"xp"`
	VoucherCoins int `json:"voucherCoins"`
	PrepPoints   int `json:"prepPoints"`
}

type taskStateDTO struct {
	Key         string        `json:"key"`
	Title       string        `json:"title"`
	Description string        `json:"description"`
	Reward      taskRewardDTO `json:"reward"`
	Completed   bool          `json:"completed"`
	Progress    int           `json:"progress"`
	Target      int           `json:"target"`
}

func toTaskStateDTO(ts store.TaskState) taskStateDTO {
	return taskStateDTO{
		Key:         ts.Task.Key,
		Title:       ts.Task.Title,
		Description: ts.Task.Description,
		Reward: taskRewardDTO{
			XP:           ts.Task.RewardXP,
			VoucherCoins: ts.Task.RewardVoucher,
			PrepPoints:   ts.Task.RewardPrepPoints,
		},
		Completed: ts.Completed,
		Progress:  ts.Progress,
		Target:    ts.Task.Target,
	}
}

// handleListTasks implements GET /api/v1/tasks.
func (s *Server) handleListTasks(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	day := s.gameToday()

	states, err := s.store.ListTaskStates(r.Context(), user.ID, day)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	prep, err := s.store.TodayPrepPoints(r.Context(), user.ID, day)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}

	tasks := make([]taskStateDTO, 0, len(states))
	for _, ts := range states {
		tasks = append(tasks, toTaskStateDTO(ts))
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"tasks":         tasks,
		"prepPoints":    prep,
		"prepPointsCap": prepPointsCap,
	})
}

// handleCompleteTask implements POST /api/v1/tasks/{taskKey}/complete.
func (s *Server) handleCompleteTask(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()

	if _, ok := requireIdempotencyKey(w, r); !ok {
		return
	}
	taskKey := chi.URLParam(r, "taskKey")

	task, err := s.store.GetDailyTask(ctx, taskKey)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, CodeNotFound, "unknown task")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}

	day := s.gameToday()
	dayStr := day.Format("2006-01-02")

	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	defer tx.Rollback(ctx) //nolint:errcheck // no-op after Commit

	res, err := s.store.RecordTaskProgress(ctx, tx, user.ID, task, day, prepPointsCap)
	if errors.Is(err, store.ErrTaskAlreadyCompleted) {
		writeError(w, http.StatusConflict, CodeTaskAlreadyCompleted, "task already completed today")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}

	if res.JustCompleted {
		if task.RewardXP > 0 {
			if err := s.store.AddXP(ctx, tx, user.ID, task.RewardXP); err != nil {
				writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
				return
			}
		}
		if task.RewardVoucher > 0 {
			acct, err := s.ledger.EnsureUserAccount(ctx, tx, user.ID, ledger.CurrencyVoucher)
			if err != nil {
				writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
				return
			}
			// Per (user, task, day) idempotency: rewards pay exactly once.
			if _, err := s.ledger.Post(ctx, tx, "task:"+user.ID+":"+task.Key+":"+dayStr, "task_reward",
				map[string]any{"taskKey": task.Key, "day": dayStr},
				[]ledger.Entry{
					{AccountID: acct, Amount: int64(task.RewardVoucher)},
					{AccountID: ledger.SystemSourceVoucherID, Amount: -int64(task.RewardVoucher)},
				},
			); err != nil {
				writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
				return
			}
		}
	}

	if err := tx.Commit(ctx); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}

	writeJSON(w, http.StatusOK, taskStateDTO{
		Key:         task.Key,
		Title:       task.Title,
		Description: task.Description,
		Reward: taskRewardDTO{
			XP:           task.RewardXP,
			VoucherCoins: task.RewardVoucher,
			PrepPoints:   task.RewardPrepPoints,
		},
		Completed: res.JustCompleted,
		Progress:  res.Progress,
		Target:    task.Target,
	})
}
