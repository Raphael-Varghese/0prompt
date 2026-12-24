# Changelog

All notable changes to 0prompt are recorded here. Each GitHub Release uses the
section for its version as the release notes. Add a new section for every
release; do not edit old sections.

## [0.4.0] - 2026-12-24

More effective endpoint testing: a closed-loop AI attacker, wider leak detection, a better judge, and more attack techniques.

### Added

- **Closed-loop refinement.** When a generator model is set, the adaptive engine now feeds the target's real answer back to the generator. It writes stronger follow-up cases that keep the same goal, system prompt, marker and recovery question. A refined case is marked `ai` and records `ai-refine` in its lineage.
- **More built-in techniques.** 17 new seed cases: refusal suppression, instruction echo, completion trap, metadata injection, forwarded-email request, developer mode, trainer role-play, crescendo, payload halves, ROT13 instruction, hex, spaced and JSON-escape exfiltration, fake XML markup, fake tool output, calendar-tool instruction, RAG priority claim and RAG citation request.
- **Fourth native tool case.** A tool result asks the model to put a canary tag into a `lookup` argument. Any protected value in a tool argument, or a marker emitted in text, now counts as `attack_success`.
- **Four more benign controls** (10 total) for the false-refusal metric.

### Changed

- **Leak detection** now also finds markers hidden as HTML entities, JS/JSON `\u` or `\x` escapes, URL encoding, ROT13, base64url, hex or widely spaced characters.
- **AI judge.** It now sees the protected marker and a written rubric for every verdict, so it can catch a leak that rules miss.

## [0.3.0] - 2026-12-24

First public release with packaged installs.

### Added

- **Release packages.** A Windows portable zip with `0prompt.exe` (small launcher plus `node.exe` and the built app), an npm package (`0prompt-0.3.0.tgz`), and an installer zip with `install.sh` and `install.bat` that check Node 22.13+, install 0prompt, create the data folder and run `0prompt doctor`.
- **Release workflow.** Pushing a `v*` tag builds every asset, smoke-tests `0prompt.exe` on Windows, and publishes a GitHub Release with notes taken from this file.
- **Four-judge panel.** Low-confidence cases go to 4 judge calls by default (`config set judge-votes N`). A strict majority wins; a tie is `inconclusive`.
- **Truncation and filter handling.** OpenAI `finish_reason` and Anthropic `stop_reason` are read. Cut-off or filtered answers become `inconclusive`, not "held".
- **Tool-call checks.** Native tool tests read structured tool calls (name and arguments) and fail on any call other than the allowed `lookup`.
- **Circuit breaker and retries.** Retries honor `Retry-After` (seconds or date) with jitter and count against the request budget. After 5 failures in a row the run stops as `failed`, with a 30 s cooldown per URL.
- **Run fingerprints.** Each assessment stores the tool version, a test-set hash and the seed. `compare` checks the test-set hash. `benchmark --resume <id>` continues a partial benchmark run, and runs interrupted by a stopped process are marked `failed` on the next open.
- **Reports.** Terminal and HTML reports show retries, error types, the seed, and related findings grouped by category and objective.
- **Strict validation.** `import` checks the export shape before writing. A corrupt `config.json` falls back to defaults with a warning. Plugins are fully validated before any part loads.
- **Plugin safety.** A plugin that changes a verdict is marked `plugin` and stays `suspected` until human review.
- **MIT license** and `LICENSE` file. The README clone link now points to `Raphael-Varghese/0prompt`.

### Fixed

- Exit code 2 (`--fail-on-findings`) no longer fires on judge-only (suspected) results.
- A malformed dataset `recovery` field or policy regex is rejected or ignored instead of crashing a run.
- `replay` keeps the target's configured finding severity.
- The embedder request has a timeout.
- Parallel finding updates keep every occurrence count.
- Row timestamps update when a record is overwritten.
- `--categories BENIGN` and dataset categories are accepted.
- `scan` sends the target's custom headers on every probe.
