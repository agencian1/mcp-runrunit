# Changelog

All notable changes to the mcp-runrunit package will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [2.1.0] - 2026-12-14

### Added

- Code Review tools: `runrunit_prepare_code_review` and `runrunit_record_code_review`. The MCP reads task details, diff and changed files, and stores a local review record under `.runrunit/reviews/`. `findings` use severity `bloqueante`, `importante` or `sugestao`. The PR can only be opened when the review is `approved` and matches the current HEAD.
- `GitWorkspacePort` gains `headSha`, `diffAgainst` and `changedFilesAgainst`. Implementation in `git-workspace.ts` and in the in-memory test double.
- QA tools: `runrunit_qa_prepare`, `runrunit_qa_plan`, `runrunit_qa_record_step` and `runrunit_qa_publish`. QA downloads task image attachments, requires every checklist item to cite a `briefing` or `imagem` origin, records one step at a time and publishes the report and screenshots to a `qa/task_<n>` branch plus a PR comment.
- New document helpers: `listTaskDocuments` and `downloadDocument` in `src/application/documents.ts`, plus a binary fetch helper in `src/adapters/driven/api.ts`.
- New GitHub driven helpers: `commitFilesToBranch` and `createPullRequestComment`, extracted from `submitMultiFilePullRequest`.
- Skills `code-review-task` and `qa-visual-task` registered in `cursor-catalog.json`.
- ADR `docs/adr/003-code-review-e-qa.md` describing the two workflows.

### Changed

- `runrunit_create_pr_github` and `runrunit_check_pr` now require an approved code review for the current HEAD.
- `.runrunit/` is excluded from `commit-per-file` as a local workspace directory.

## [2.0.0] - 2026-09-29

### Changed

- **Breaking:** `runrunit_create_comment` and `runrunit_update_comment` no longer accept free-form `text`. Callers must send `escopo`, `como_foi_feito`, `arquivos_configuracoes`, `como_validar`, and `links`. The server assembles plain text in that order and rejects Markdown. `como_validar` needs at least two steps, one per line. Optional `url_antes` and `url_depois` are appended at the end of Links.
- Skill `comentar-task-runrunit`, README, agent context, and the GitHub PR follow-up describe those comment template sections.

### Added

- `buildTaskComment` validates the task comment template before the text is sent to Runrun.it.

## [1.9.0] - 2026-09-29

### Added

- MCP tools for the GitHub workflow, one per skill in `cursor-skills/platforms/github/`: `runrunit_commits_branches_prs`, `runrunit_create_task_branch`, `runrunit_format_commit_message`, `runrunit_commit_per_file`, `runrunit_check_pr`, and `runrunit_create_pr_github`.
- Plan-before-execute: branch, commit, and pull request tools return `awaiting_approval` and do not change git until `approved: true`.
- `GitWorkspacePort` with an in-memory test double and a `git`/`gh` adapter. Use cases do not call the next tool; the response `next_tool` tells the agent which single step follows.
- GitHub workflow skills in `cursor-catalog.json`: `commits-branches-prs`, `create-task-branch`, `format-commit-message`, `commit-per-file`, and `check-pr`.
- ADR `docs/adr/002-github-workflow-plan-tools.md`. README and `docs/CONTEXTO-AGENTE.md` document the tools, the approval gate, and the hexagonal layout.

### Changed

- Commit message hook now requires `[numero] - [tipo] - [descrição]` (`feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `perf`). `.husky/commit-msg` runs `cursor-skills/platforms/github/format-commit-message/validate-commit-msg.sh`.

### Fixed

- `npm test` on Windows Git Bash calls Vitest through a relative path. The `node_modules/.bin` shim was rewriting the drive letter to `D:\`, and Vitest then reported no test suites.

## [1.8.1] - 2026-07-09

### Added

- Git repository auto-detection for share tools: `owner`/`repo` (GitHub) and `workspace`/`repoSlug` (Bitbucket) plus default base branch are read from `git remote get-url origin` and `refs/remotes/origin/HEAD` in `project_root` (`src/application/git-repo-detect.ts`).
- Unit tests for remote URL parsing, live git detection, and env-vs-git config merge (`git-repo-detect.test.ts`, `share-config.test.ts`).

### Changed

- `readGithubShareConfig` and `readBitbucketShareConfig` accept optional `projectRoot`; env vars override detected values (priority: env > git > default `main`).
- `runrunit_share_cursor_agent`, `runrunit_share_cursor_skill`, and Bitbucket share tools pass resolved `project_root` into config resolution.
- README, `.env.example`, and MCP tool descriptions document optional `GITHUB_REPO_*`, `GITHUB_BASE_BRANCH`, `BITBUCKET_WORKSPACE`, `BITBUCKET_REPO_SLUG`, and `BITBUCKET_BASE_BRANCH` when sharing from a git checkout.

## [1.8.0] - 2026-07-09

### Added

- MCP tool `runrunit_get_task_description` to fetch a task’s rich-text description (requirements, acceptance criteria, links) after `runrunit_get_task`.
- MCP tool `runrunit_get_pr_template` to return PR title format and body from `.github/PULL_REQUEST_TEMPLATE.md`, with optional fields to pre-fill the template.
- MCP tools `runrunit_share_cursor_agent_bitbucket` and `runrunit_share_cursor_skill_bitbucket` to open Bitbucket pull requests for bundled agents/skills (credentials via MCP host env only; see `.env.example`).
- Task update field `link_da_branch_relatorio` mapped to custom field `custom_12` for branch links in task reports (`link_da_branch` remains on `custom_32`).
- Bundled `.github/PULL_REQUEST_TEMPLATE.md` in the npm package.
- Husky `commit-msg` hook and `validate-commit-message` helper enforcing commit format `task<ID>: description` (exempts merges, reverts, fixup/squash).

### Changed

- PR template resolution uses `.github/PULL_REQUEST_TEMPLATE.md` as the single source of truth.
- `runrunit_get_task` description clarifies that rich description lives on the separate `runrunit_get_task_description` endpoint.
- `AGENTS.md`, `setup-code-quality`, and `create-pr-github` skills document commit vs PR title conventions.

### Removed

- Cloudinary integration and `CLOUDINARY_*` environment variables from skills and documentation.

## [1.7.0] - 2026-06-09

### Added

- `cursor-catalog.json` as source of truth for bundled skills and agents (ids, nested repo paths, category tags).
- MCP tool `runrunit_list_cursor_catalog` to list and filter assets by `platform`, `technology`, and `utility`.
- Optional `categories` filter on `runrunit_install_cursor_skills` and `runrunit_install_cursor_agents`.

### Changed

- Skills and agents in the repo use nested folders under `cursor-skills/` and `cursor-agents/` (catalog paths); install destination in Cursor remains flat.
- Share tools resolve nested paths from the catalog for GitHub PRs.
- Discovery is recursive (orphan assets without catalog entries still installable with warnings).

## [1.6.3] - 2026-06-05

### Changed

- `runrunit_share_cursor_skill` now opens a PR with the full `cursor-skills/{skill_name}/` folder (all nested files in one commit via Git Data API), not only `SKILL.md`. Response `path` is now the folder (`cursor-skills/{name}/`); new fields `file_count` and `paths`.

## [1.6.2] - 2026-04-09

### Fixed

- Sentry stdio bundle: mark `@sentry/node` as an esbuild external so OpenTelemetry is not inlined into `dist/index.js`, avoiding production startup failures from dynamic `require` inside the ESM bundle.

## [1.6.1] - 2026-04-09

### Fixed

- Sentry HTTP server: load tracing instrumentation before Express so performance transactions appear reliably; configurable traces sampling via `SENTRY_TRACES_SAMPLE_RATE` (see `.env.example`).

## [1.6.0] - 2026-04-09

### Added

- Sentry error monitoring integration for stdio and HTTP entrypoints with centralized observability module (`init`, contextual capture, and graceful flush on fatal paths).
- Operational rollout guide `docs/SENTRY-ROLLOUT.md` with staging validation checklist, minimum alerts, and gradual production enablement steps.

### Changed

- Tool execution error handling now sends contextual Sentry tags (`tool_name`, `runtime_mode`, `error_kind`) with sanitized metadata.
- Environment documentation updated with `SENTRY_*` variables in `.env.example` and README.

## [1.5.0] - 2026-04-08

### Added

- MCP tools `runrunit_share_cursor_agent` and `runrunit_share_cursor_skill` to open GitHub pull requests that add or update bundled Cursor agents/skills in the repo (GitHub credentials via MCP host env only; see `.env.example`).
- Vitest test suite and unit tests for share-cursor GitHub and path logic.
- Packaged Cursor skill `react-best-practices` (rules bundle for TSX quality review).

### Changed

- README, `AGENTS.md`, and `install-cursor-team-skills` skill to distinguish local install tools from share-via-PR tools.

## [1.4.0] - 2026-04-08

### Added

- Packaged directory `cursor-agents/` and MCP tool `runrunit_install_cursor_agents` to copy agent markdown files to `~/.cursor/agents` (global) or `<project_root>/.cursor/agents`, with optional `dry_run`, `agent_names`, `source_dir`, and `target` / `project_root`. Basenames are preserved (flat layout).

## [1.3.1] - 2026-04-08

- Move repository for organization Github.

## [1.3.0] - 2026-04-07

### Added

- MCP tool `runrunit_install_cursor_skills` to copy skills from the package `cursor-skills/` to `~/.cursor/skills` (global) or `<project_root>/.cursor/skills`, with optional `dry_run`, `skill_names`, `source_dir`, and `target`/`project_root`.
- Packaged skill `install-cursor-team-skills` pointing agents to that tool instead of manual shell copies.

## [1.2.2] - 2026-03-16

### Update

- Update readme for use this MCP and list tools with descriptions

## [1.2.0] - 2026-03-12

### Added

- Discord application helpers to resolve default guild and get or create a per-client text channel.
- Task application helpers for creating tasks, listing subtasks, starting assignments, listing board stages, and moving tasks between stages.

## [1.1.2] - 2026-03-12

### Fixed

- Release workflow: explicit `.npmrc` in package directory so npm publish authenticates correctly (fixes ENEEDAUTH).
- Release workflow: Node 24 LTS, `id-token: write` for provenance.

### Changed

- Release workflow: separate step for `npm pkg fix`; publish with `--provenance --access public`.

## [1.1.1] - 2026-03-11

### Fixed

- Remove unnecessary whitespace in `updateTask` (tasks application layer).
- package.json: normalize `repository.url` to `git+https://...` and bin path for npm publish.

### Changed

- Release workflow: add NPM_TOKEN check and `npm pkg fix` before publish; document secret requirement.
- Release workflow: trigger on changes to `.github/workflows/release-mcp-runrunit.yml` in addition to `mcp-runrunit/**`.
- Deploy skill: document that publish runs on merge to main (version/changelog only).

## [1.1.0] - 2025-03-10

### Added

- Tool `runrunit_project_detect_platform` to detect platform and dev command from task tags (e.g. node, react, python).
- Tool `runrunit_list_projects` with optional filters (client_id, project_group_id, is_closed, is_active, page, limit).
- Tools `runrunit_list_task_filters`, `runrunit_list_board_stages`, `runrunit_create_workflow`, `runrunit_assignment_play` for workflow and board stages.
- Support for `link_da_branch` in task updates (custom field "Link da branch").
- Cursor skills: comentar-task-runrunit, code-reviewer; docs for evidências + PR flow.
- Optional Cloudinary env vars (CLOUDINARY\_\*) for image upload in skills.
- Documentation: Fluxos-Tasks-MCP-Runrunit.md, Workflow-Config-Exemplo.md, .env.example.

### Changed

- Rules: project detect platform, link_da_branch usage, and flow for commenting with evidence + PR link.
- README: npx usage, Cloudinary config, Cursor skills section, publish/registry instructions.

## [1.0.1] - 2025-03-01

### Added

- Initial MCP server for Runrun.it API (Tasks, Comments, Projects).
