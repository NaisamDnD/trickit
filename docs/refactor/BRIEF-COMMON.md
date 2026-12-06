# Common rules for refactor agents

Repo C:\Users\naisa\.t3\projects\dixit-website ("Trick It", Dixit-style multiplayer game). Read
docs/refactor/DECISION-LOG.md (the redesign) and the problem list(s) your batch removes
(docs/refactor/problems-*.md). Line numbers in those lists are from before the shared-contract, web-plumbing and
comment-cleanup commits, so locate items by name/content, not line. Problems are one line each; tick off the ones you remove.

- This is a REFACTOR: intended behaviour must not change. The live game, tests and e2e must behave the same.
  If a structural fix also fixes a bug, say so explicitly.
- Other agents may be editing other areas in parallel. Edit ONLY files your brief says you own (plus new files you
  create in your area). If you need a change elsewhere, list it under "Needs from other owners".
- Pieces that change together end up together; pieces that don't, aren't tied; everything depends on what changes
  less (packages/shared < game-engine < server/web). No speculative options/config, no pass-through wrappers.
  Delete dead code you make unreachable. Keep comments only for external "why"s.
- Do NOT commit or push. Do not change dependencies unless your brief allows it.
- Verify at the end (all must pass): `pnpm --filter @trickit/shared build && pnpm --filter @trickit/game-engine build`,
  `pnpm -r typecheck`, `pnpm test`, `pnpm --filter @trickit/web build`; if you touched web or server behaviour also
  `NEXT_PUBLIC_SOCKET_URL=http://localhost:4001 pnpm --filter @trickit/web build` then
  `E2E_PREBUILT=1 pnpm --filter @trickit/web exec playwright test` (from repo root; run in apps/web if needed).
- Final report: per fix → what moved/merged/deleted (file paths), which problem-list items it removes, test results,
  behaviour changes (should be none) and "Needs from other owners".
