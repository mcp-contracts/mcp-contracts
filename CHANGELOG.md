# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- **README points at github-action v0.8.1.** That Action release is built on core 0.10.1 and fixes its webhook delivery ([GHSA-q9j2-x3wh-6374](https://github.com/mcp-contracts/github-action/security/advisories/GHSA-q9j2-x3wh-6374)).

## [0.10.1] - 2026-12-06

A security release. It fixes six advisories found in a whole-repository audit. Upgrading is recommended for everyone who gates CI on `mcpdiff check` or runs `mcpdiff test`.

### Upgrading

Three behaviours change. None needs a different command line, but each can change a result you were used to:

- **`check` and `diff` may now exit 1 where they exited 0.** A `type` added to a parameter that had none, and breaking changes inside array `items` (for example a field of an array element becoming required), are now `breaking`. If a server of yours tightened an input on purpose, re-capture the baseline with `mcpdiff update`.
- **Reports can contain more warnings, and some have a new id.** A JSON Schema keyword the engine has no rule for is reported per keyword as `tool.<name>.<path>.<keyword>.unclassified`, also when the same tool has other changes. A parameter `description` or `default` that is added or removed is a warning. With `--fail-on warning` this can turn a passing check into a failing one. Scripts that match on `tool.<name>.unclassified` should match the new id too.
- **`mcpdiff test` skips boundary tests for tools that are not read-only.** Only tools the contract marks `readOnlyHint: true` are called; the others are reported as skipped. Pass `--include-unsafe-tools` (library: `includeUnsafeTools: true`) to call every tool, and only against a disposable server.

### Security

- **A classified change no longer hides an unclassified one** ([GHSA-5x78-mc7g-788v](https://github.com/mcp-contracts/mcp-contracts/security/advisories/GHSA-5x78-mc7g-788v), high). The "unclassified" warning only fired when a tool had no other change, so a new parameter description could ship behind a newly added optional parameter and be reported as `safe`. The check now runs per keyword in input and output schemas, and per argument for prompts. Boolean property schemas and a second change on an output field whose type changed are reported too (#176).
- **Changes inside array `items` are compared with every rule** ([GHSA-f77g-q6px-45mr](https://github.com/mcp-contracts/mcp-contracts/security/advisories/GHSA-f77g-q6px-45mr), medium). Only the item `type` and `enum` were compared, so a new required field inside an array of objects was never `breaking` (#177).
- **Adding a `type` to an untyped parameter is `breaking`** ([GHSA-8p6g-pxcq-q7q7](https://github.com/mcp-contracts/mcp-contracts/security/advisories/GHSA-8p6g-pxcq-q7q7), medium). A parameter without `type` accepts every type, but adding one was reported as a safe widening and removing one as breaking (#178).
- **Boundary tests no longer call tools that may have side effects** ([GHSA-68r4-52m7-46fw](https://github.com/mcp-contracts/mcp-contracts/security/advisories/GHSA-68r4-52m7-46fw), medium). Every boundary case is a real tool call, often with valid input, so a destructive tool on a live server was executed (#181).
- **Server error text is sanitized in watch mode and multi-server capture** ([GHSA-p34h-87xc-qr9x](https://github.com/mcp-contracts/mcp-contracts/security/advisories/GHSA-p34h-87xc-qr9x), low). Both paths printed the raw message, so a server could send terminal control sequences (#179).
- **Markdown reports break up mentions and bare links** ([GHSA-hhvw-853c-m9fv](https://github.com/mcp-contracts/mcp-contracts/security/advisories/GHSA-hhvw-853c-m9fv), low). Server text in a PR comment could notify users with `@name` and plant clickable links. `@`, `://` and `www.` are now split with a zero-width space and `&` is written as `&amp;` (#180).

### Internal

- **Dependencies refreshed.** Dev dependencies and CI actions are updated to their current patch releases, and published packages now include the `LICENSE` file.

## [0.10.0] - 2026-10-27

### Upgrading

Four behaviours change in this release. None requires a different command line, but each can change a result you were used to:

- **`check` and `diff` may now exit 1 where they exited 0.** Adding or changing a parameter's `format`, `pattern` or `const`, restricting an open parameter to an `enum`, and adding, changing or narrowing array `items` are `breaking`. Until now `format` was a `warning` and the others were `unclassified` warnings. If a server of yours tightened an input on purpose, re-capture the baseline with `mcpdiff update`; if it tightened one by accident, this is the release that tells you.
- **Plain-http webhooks to non-loopback hosts are refused.** Use an `https` receiver, or set `MCP_WEBHOOK_ALLOW_INSECURE=1` to keep the old behaviour. Redirects are no longer followed. Set `MCP_WEBHOOK_SECRET` to have payloads signed.
- **A config above the repository root is no longer found.** Discovery stops at the first directory containing `.git`. Move the `mcpcontracts.json` into the repository or pass `--project <path>`.
- **Config paths outside the project warn.** `baseline`, `watch.paths` and `server.config` values that resolve outside the config file's directory print a warning naming the key. Nothing is rejected yet; that follows in a later minor release. Move the files into the project or expect the warning.

Everything else in this release is additive: environment references in config values, the negotiated protocol version in snapshots, redacted URLs in `capture.source`.

### Internal

- **CI supply chain tightened.** Workflow actions are pinned to commit SHAs with version comments, the CI workflow runs with a read-only token, the publish workflow publishes an explicitly named tarball instead of a glob, Dependabot now updates the release-notes action, and a repository ruleset restricts creating, moving or deleting `v*` tags to administrators (#135).

### Changed

- **Documentation trimmed.** The README keeps the overview, quick start, project config and CI integration; the full command reference now lives in the `@mcp-contracts/cli` package README. `TASKS.md` and `MILESTONES.md`, which described work that shipped months ago, are removed, and the ideas still under consideration move to a Roadmap section in `CONTRIBUTING.md`. `SPEC.md` section 3 no longer duplicates the command reference.
- **Capture metadata is honest and secret-free.** Snapshots record the protocol version actually negotiated with the server instead of the SDK's latest constant, and `capture.source` records a URL as origin and path only, taken from the unexpanded config template when there is one, so credentials in userinfo, path or query never reach the snapshot or the connection log line. `mcpcontracts.json` values for `env`, `headers` and `url` may reference environment variables as `${NAME}`, expanded at run time, so tokens stay out of committed files. Graph output escapes server names and versions correctly for DOT and Mermaid, and malformed nested schemas (`required` or `enum` that are not arrays) no longer crash the diff. SPEC 1.5 states that `server`, `capture` and `capturedAt` are informational and not covered by the hash or signature (#132).
- **Webhooks are signed and travel over https.** With `MCP_WEBHOOK_SECRET` set, the request body carries an HMAC-SHA256 signature in `X-MCP-Signature` so receivers can reject forged `diff.completed` events. Plain `http` is refused except to loopback hosts, or when `MCP_WEBHOOK_ALLOW_INSECURE=1`. Redirects are no longer followed. Delivery remains best-effort and never affects the exit code (#128).
- **Config paths are confined to the project.** `baseline`, `watch.paths` and `server.config` values that resolve outside the config file's directory, directly or through a symlink, now produce a warning naming the key and the real target. They will be rejected in a later release. Config discovery no longer walks past the repository root (the first ancestor containing `.git`), so an `mcpcontracts.json` planted above a checkout is not used (#134).
- **Tightened input constraints are classified as `breaking`.** Adding or changing `pattern`, `const` or `format`, adding an `enum` to an unrestricted parameter, and changing, narrowing or adding array `items` all reject inputs that were valid before and are now reported as `breaking`. Removing any of them is `safe`. Previously `format` changes were `warning` and the rest fell through to the `unclassified` warning (#137).

## [0.9.0] - 2026-10-22

### Fixed

- **A contract change the diff engine cannot classify is no longer reported as "no changes".** Tool `annotations` are now diffed (`warning`), nested schemas are compared whenever either side has `properties` rather than only when `type` is the literal string `"object"`, and any remaining difference in a tool, resource or prompt produces a `warning` change `<category>.<name>.unclassified`. Previously such changes moved the content hash while `check` printed "No changes detected." and exited 0.
- **Discovery pagination is bounded.** List calls stop after 1000 pages or 10 000 items per list, refuse a repeated cursor, and share a five-minute capture deadline. Exceeding a bound is a discovery failure (exit 2). Previously a server returning an endless `nextCursor` hung every live-capture command until the CI timeout.
- **Server-controlled strings are sanitized before output.** Tool names, descriptions, server name and version, and server error messages pass through a sanitizer before reaching the terminal, markdown, step summaries or PR comments: terminal control sequences and control characters are removed regardless of `--no-color`, markdown metacharacters are escaped, inline code spans and fenced blocks are sized past any backtick run in the content. Applies to `check`, `ci`, `diff`, `inspect`, composition and collision reports, and `mcpdiff test` output.
- **Step summary writes are guarded and capped.** A failure to write `GITHUB_STEP_SUMMARY` is a warning instead of exit 2, and content is truncated below GitHub's 1 MiB limit with an explicit note (#129).
- **Baselines are verified before use.** `check`, `ci`, `watch` and the deprecated `baseline verify` recompute the baseline's content hash on read and refuse a file whose stored hash does not match its content, instead of trusting the stored hash on the fast path. `check --watch --verify-signature` re-verifies the signature every cycle rather than once at start. Supplying a private key where a public key is required is an error instead of being silently accepted (#127).
- **`mcpdiff test --allow-extra-tools` skips only extra tools.** Added optional parameters, output fields, resources and prompts fail conformance again instead of being skipped. Duplicate tool, resource or prompt names within one server listing are a capture error instead of silently keeping the last definition. `mcpdiff test` honours the config `cwd` like `check` does (#130).
- **JSON output is no longer truncated on a non-zero exit.** `mcpdiff` and `mcp-test` drain stdout and stderr before exiting with code 1 or 2, so a large report written to a pipe (for example `mcpdiff test --format json | jq`) arrives complete. Previously anything beyond the pipe buffer was lost exactly when there were findings.
- **Names equal to `__proto__` are kept.** Snapshot records and the canonical hash object are now null-prototype objects, so a tool, resource, prompt or nested schema key with that name is stored, hashed, signed and diffed instead of silently disappearing.

### Changed

- `SECURITY.md` gains a trust-model section: project configs execute a command, servers are untrusted, run contract checks on `pull_request` and supply signature keys from secrets. The README Project Config section links to it, and the resolved server command is printed before it is spawned (#126).
- README and `mcpdiff init` CI snippets pin the CLI to an exact version and declare `permissions: contents: read`; the README now references an existing GitHub Action tag (#131). `--signature-key` warns when the key path is inside the working tree.

## [0.8.3] - 2026-10-21

### Fixed

- **Failed discovery no longer produces an empty snapshot and a clean check.** When a server advertises a capability but the corresponding list call fails (for example a JSON-RPC `-32603` from `tools/list`, on any page), capture previously warned on stderr, wrote an empty list and exited 0. `check` against such a baseline then reported "Contract unchanged". Every command that captures a live server now fails with exit code 2 and names each list call that failed. Reported privately by Kill The Prompt ([@killtheprompt](https://github.com/killtheprompt)).

### Changed

- Security reports now go through GitHub private vulnerability reporting; `SECURITY.md` points at the advisory form instead of an email address, lists the `test` package in scope, and marks 0.8.x as the supported line.
- `zod` 4.6.6 → 4.6.7.

### Internal

- Dev tooling: `vitest` 5.0.5. `vite` declared as a root dev dependency at `^8.2.4` and resolved to 8.3.5, clearing three `launch-editor` advisories in the previously auto-installed 8.2.0 peer; the published packages never depended on it.

## [0.8.2] - 2026-10-15

### Security

- **`@modelcontextprotocol/sdk` raised to `^1.32.1`** — clears a high-severity advisory affecting `>= 1.12.0, < 1.31.0`, where an OAuth client could send credentials to an authorization server chosen by the MCP server. The previous `^1.30.1` floor still permitted a vulnerable resolution.

### Changed

- `zod` 4.6.5 → 4.6.6.

### Internal

- Dev tooling: `biome` 2.5.15, `@types/node` 26.6.5, `tsdown` 0.23.1, `vitest` 5.0.3. `biome.json` `$schema` pin synced.

## [0.8.1] - 2026-10-05

### Changed

- `@modelcontextprotocol/sdk` 1.30.0 → 1.30.1, `zod` 4.5.4 → 4.6.5.

### Internal

- **`pnpm -r typecheck` added to the CI and publish workflows.** Both previously gated on lint, build and test only, so a type regression could reach `main` and, via the publish workflow, npm.
- Dev tooling: `vitest` 4 → 5, `biome` 2.5.14, `@types/node` 26.6.2. `biome.json` `$schema` pin synced.

## [0.8.0] - 2026-09-03

### Changed

- **Build migrated from tsup to tsdown.**

### Fixed

- **Shell-split `--command` strings for the stdio transport** — commands with arguments are now parsed correctly rather than treated as a single executable name.

### Internal

- Examples moved out to the `example-contact-server` repository.
- Security refreshes for transitive dependencies: `fast-uri`, `qs`, `nanoid`.

## [0.7.3] - 2026-08-11

### Security

- Forced `esbuild` 0.28.1 via a pnpm override to clear an advisory.

## [0.7.2] - 2026-08-07

### Security

- Updated transitive dependencies for several advisories, including `postcss`.

### Internal

- Publish release notes directly instead of creating drafts.

## [0.7.1] - 2026-07-14

### Documentation

- Rewrote the root README, the `cli` package README for the 0.7 command surface, and pointed the `test` package README at `mcpdiff test`.

### Internal

- Held TypeScript at 5.x and adapted to biome 2.5.

## [0.7.0] - 2026-07-13

### Added

- **`mcpdiff check` and `mcpdiff update`** — verify the live server against a committed baseline, and refresh that baseline.
- **`mcpdiff init`** — onboarding command that scaffolds project configuration.
- **`mcpdiff test`** — contract testing built directly into the CLI, replacing the separate `mcp-test` bin.
- **Project configuration (`mcpcontracts.json`)** — discovery and loading, with transport and baseline resolved from the config file.
- `mcpdiff verify` absorbs the former `verify-hash` command.

### Deprecated

- The `ci`, `watch` and `baseline` commands, and `diff --live`.
- The `mcp-test` bin, which now prints a migration notice pointing at `mcpdiff test`.

### Core Library

- `mcpcontracts.json` schema and validation.
- Empty diff report helper.

### Fixed

- Stdio servers declared in a project config are spawned from the config's directory rather than the current working directory.

## [0.6.0] - 2026-07-08

### Added

- **Multi-server composition** — read a multi-server config, capture one snapshot per server, and diff an entire composition against its baselines in a single report.
- **`mcpdiff check-conflicts`** — detect duplicate tool names across servers and fail on conflicting schemas.
- **`mcpdiff graph`** — render the dependency graph of a composition.

### Core Library

- `composition` types, composition diff, and tool namespace collision detection.
- Dependency graph construction.
- Composition and collision formatters, including rename and missing-baseline hints in composition diff output.

## [0.5.0] - 2026-04-08

### Added

- **`@mcp-contracts/test` package** — a contract testing library with an `mcp-test` CLI, covering:
  - schema conformance testing against a snapshot
  - boundary input testing (empty strings, zero values, missing optionals)
  - behavioral assertions on tool output
  - vitest/jest matchers
  - an MCP client wrapper, test runner and output formatters

### Internal

- Added the `test` package to the publish workflow.

## [0.4.0] - 2026-03-28

### Added

- **`mcpdiff sign` command** — Sign a snapshot with an Ed25519 or RSA private key. Produces a detached `.mcpc.sig` file alongside the snapshot. Verifies the content hash before signing to prevent signing corrupted files.
- **`mcpdiff verify` command** — Verify a snapshot's detached signature using a public key. Performs three checks: content hash integrity, hash binding, and cryptographic signature verification.
- **`mcpdiff verify-hash` command** — Quick integrity check: recomputes the content hash and compares to the stored value. No keys needed. Supports `--format json` for structured output.
- **`--verify-signature` flag on `mcpdiff ci`** — Require a valid signature on the baseline snapshot before diffing. Prevents baseline tampering in CI pipelines.
- **`--signature-key` option on `mcpdiff ci`** — Path to the public key for signature verification. Falls back to `MCP_SIGNATURE_KEY` environment variable (accepts PEM content or file path).
- **GitHub Action `verify-signature` and `signature-key` inputs** — Enable baseline signature verification in the GitHub Action.

### Core Library

- `signContentHash()` — Sign a content hash with a private key, returning a `DetachedSignature`.
- `verifySignature()` — Verify a snapshot against a detached signature and public key.
- `verifyContentHash()` — Recompute and compare a snapshot's content hash.
- `detectKeyAlgorithm()` — Auto-detect Ed25519 or RSA from a PEM key.
- `parseSignatureFile()` — Parse and validate a `.mcpc.sig` JSON file.
- `DetachedSignature`, `SignatureAlgorithm`, `VerifySignatureResult`, `VerifyHashResult` types.
- `SIGNATURE_VERSION` constant (`"1.0.0"`).

## [0.3.0] - 2026-03-18

### Added

- **`mcpdiff watch` command** — Watch for file changes and re-diff against a baseline on every change. Configurable debounce, watch paths, and ignore patterns.
- **Live diff (`--live` flag)** — Diff a baseline against a live server directly with `mcpdiff diff baseline.mcpc.json --live --command "node server.js"`, without capturing a separate snapshot file.
- **Webhook support (`--webhook` flag)** — POST diff results to a URL on `diff`, `ci`, and `watch` commands. Sends a structured `WebhookPayload` with event type, source info, and full diff report.
- **SSE transport (`--sse` flag)** — Use SSE transport instead of streamable-http when connecting via `--url`.
- **Custom HTTP headers (`--header` flag)** — Pass custom headers as `"Key: Value"` pairs to HTTP/SSE transports. Repeatable.

### Core Library

- `createWatchConfig()` — Create a validated watch configuration with defaults.
- `DEFAULT_WATCH_IGNORE_PATTERNS` — Default ignore patterns for watch mode (`node_modules`, `.git`, `dist`, `*.mcpc.json`).
- `WatchConfig`, `WatchDiffEvent`, `CreateWatchConfigOptions` types.
- `createWebhookPayload()` — Build a structured webhook payload from a diff report.
- `WebhookPayload`, `WebhookSource`, `WebhookTrigger` types.

## [0.2.0] - 2026-02-27

### Added

- **`mcpdiff ci` command** — All-in-one CI command: captures snapshot, diffs against baseline, outputs report, sets exit code. Auto-detects CI environment (GitHub Actions, GitLab CI, CircleCI) and adjusts output format.
- **`mcpdiff baseline update`** — Captures a snapshot and writes it to a baseline path.
- **`mcpdiff baseline verify`** — Verifies the current server matches a committed baseline (content hash comparison).
- **GitHub Action** (`packages/github-action/`) — Reusable GitHub Action for CI pipelines. Diffs MCP server schemas against a baseline, posts PR comments, writes step summaries.
- **CI environment detection** — Detects GitHub Actions, GitLab CI, CircleCI. Writes GitHub Actions step summaries automatically.
- **PR comment support** — GitHub Action posts (or updates) a collapsible diff report as a PR comment.

### Internal

- Extracted shared transport resolution to `packages/cli/src/transport.ts`.

## [0.1.0] - 2026-02-21

### Added

- **Snapshot capture** — connect to a live MCP server (stdio or streamable HTTP) and capture a full snapshot of its tools, resources, resource templates, and prompts
- **Snapshot format** — versioned `.mcpc.json` format with content hashing (SHA-256) for integrity verification
- **Diff engine** — compare two snapshots and detect added, removed, and modified tools, resources, and prompts
- **Schema diffing** — deep comparison of JSON Schema input/output schemas including type changes, requiredness, enum values, constraints, and nested objects
- **Change classification** — every change is classified as `breaking`, `warning`, or `safe` following documented rules
- **Output formatters** — terminal (colored tables), JSON, and Markdown output formats
- **`mcpdiff snapshot`** — CLI command to capture snapshots from live servers or mcp.json config files
- **`mcpdiff diff`** — CLI command to diff two snapshot files with severity filtering and exit code signaling
- **`mcpdiff inspect`** — CLI command to inspect a snapshot file and display its contents
- **CI-friendly exit codes** — `0` for no breaking changes, `1` for breaking changes detected, `2` for tool errors

### Packages

- `@mcp-contracts/core` — snapshot types, diffing engine, classification logic, formatters
- `@mcp-contracts/cli` — the `mcpdiff` CLI tool
