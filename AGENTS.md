## Codebase Knowledge Graph (codebase-memory-mcp) — REQUIRED

This project is indexed by codebase-memory-mcp. **Always query the graph before reading files** — it is ~120x cheaper in tokens than file-by-file exploration.

Rules:
- The MCP server `codebase-memory-mcp` is configured in `~/.kimi-code/mcp.json`. Project name: `C-Users-Mahna-Pengu`.
- For any code question, start with `search_graph` / `trace_path` / `get_architecture` / `search_code` (MCP tools), NOT with Grep/Read sweeps.
- Use `get_code_snippet` to read a single function instead of whole files; only Read files when the graph cannot answer (unparsed files, config, prose).
- In sessions where the MCP tools are unavailable (e.g. subagents), fall back to CLI: `codebase-memory-mcp cli search_graph --project C-Users-Mahna-Pengu --name-pattern '...'`, `cli trace_path`, `cli get_architecture`, `cli search_code`.
- `detect_changes` after edits shows blast radius of uncommitted changes.
- The index auto-syncs via the background watcher; `.codebase-memory/graph.db.zst` is the committed team artifact that bootstraps fresh clones — keep it committed, never hand-edit.
- ADRs: use `manage_adr` to record architectural decisions so they persist across sessions.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

Rules:
- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- Dirty graphify-out/ files are expected after hooks or incremental updates; dirty graph files are not a reason to skip graphify. Only skip graphify if the task is about stale or incorrect graph output, or the user explicitly says not to use it.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
