-- Drop PENGU initial schema (reverse of 000001_init.up.sql).

DROP TABLE IF EXISTS audit_logs;
DROP TABLE IF EXISTS withdrawals;
DROP TABLE IF EXISTS ratings;
DROP TABLE IF EXISTS fight_events;
DROP TABLE IF EXISTS fight_players;
DROP TABLE IF EXISTS fights;
DROP TABLE IF EXISTS matchmaking_snapshots;
DROP TABLE IF EXISTS daily_task_progress;
DROP TABLE IF EXISTS daily_tasks;
DROP TABLE IF EXISTS player_stats;
DROP TABLE IF EXISTS loadout_locks;
DROP TABLE IF EXISTS loadouts;
DROP TABLE IF EXISTS inventory;
DROP TABLE IF EXISTS items;
DROP TRIGGER IF EXISTS ledger_entries_no_delete ON ledger_entries;
DROP TRIGGER IF EXISTS ledger_entries_no_update ON ledger_entries;
DROP FUNCTION IF EXISTS ledger_entries_append_only();
DROP TABLE IF EXISTS ledger_entries;
DROP TABLE IF EXISTS ledger_transactions;
DROP TABLE IF EXISTS ledger_accounts;
DROP TABLE IF EXISTS deposits;
DROP TABLE IF EXISTS wallets;
DROP TABLE IF EXISTS capacity_counters;
DROP TABLE IF EXISTS admissions;
DROP TABLE IF EXISTS admin_sessions;
DROP TABLE IF EXISTS sessions;
DROP TABLE IF EXISTS users;

DROP EXTENSION IF EXISTS citext;
DROP EXTENSION IF EXISTS pgcrypto;
