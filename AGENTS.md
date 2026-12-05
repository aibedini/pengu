## Game guide — READ FIRST FOR ANY UI OR GAMEPLAY WORK

`docs/AI_GAME_GUIDE.md` explains the whole game for AI agents: world, every system and formula, every endpoint, the UI kit, the page pattern, screen specs and the mistakes to avoid. Read it before designing or building any screen, and update it in the same PR when a rule or number changes.

The player UI is **Persian (right-to-left)** in a warm, spoken, everyday voice that a child and a grandparent both understand and that never reads like a translation. Section 13 of the guide holds the voice rules, the glossary and the RTL rules; game words and all server text go through `apps/web/src/lib/fa.ts`.

## Project constitution — REQUIRED BEFORE CODE CHANGES

Before creating or modifying any React, TypeScript, Go, database, API, admin, economy, or fight-engine code, read `docs/PROJECT_RULES.md` completely. Its rules are mandatory. If a request conflicts with them, stop and report the conflict instead of bypassing a rule.

## Codebase Knowledge Graph (codebase-memory-mcp) — REQUIRED FOR ALL AGENTS

This repository uses the current codebase-memory-mcp knowledge graph. These rules apply to Codex, Claude, Gemini, Kimi, Qwen, DeepSeek, OpenCode, Cline, Copilot, and every other coding agent working in this repository.

Rules:
- At session start or after compaction, use `list_projects` or `index_status` to select the graph for the current checkout. Do not hard-code a machine-specific project name or path.
- For code discovery, architecture, call paths, impact analysis, and codebase questions, query the graph before broad file reads or grep sweeps.
- Preferred order: `search_graph`, `trace_path`, `get_code_snippet`, `check_index_coverage`, `query_graph`, `search_code`, then `get_architecture` for broad summaries.
- Use `get_code_snippet` for exact symbols. Use filesystem search/read only for non-code files, literal/error/config searches, graph coverage gaps, or when graph results are insufficient.
- Before negative or exhaustive claims, run `check_index_coverage` for every relevant path/scope and inspect any skipped, stale, pending, or uncovered ranges directly.
- If MCP tools are unavailable, run `codebase-memory-mcp cli list_projects`, then pass the selected project explicitly, for example `codebase-memory-mcp cli search_graph --project <project> --name-pattern ".*Handler.*"`.
- After edits, run `detect_changes` for blast-radius analysis. Let auto-watch refresh the local index; refresh the persisted artifact before publishing changes that materially alter the graph.
- `.codebase-memory/graph.db.zst` and `.codebase-memory/artifact.json` are shared bootstrap artifacts: keep them versioned and never hand-edit them.
- Use `manage_adr` for architectural decisions that should survive sessions.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else. Otherwise codebase-memory-mcp remains the primary code-discovery system.

Rules:
- For explicit `/graphify` requests, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts.
- Dirty graphify-out/ files are expected after hooks or incremental updates; dirty graph files are not a reason to skip graphify. Only skip graphify if the task is about stale or incorrect graph output, or the user explicitly says not to use it.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
