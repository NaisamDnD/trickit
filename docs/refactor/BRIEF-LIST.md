# Untangle refactor — step 2: list every problem (READ ONLY)

Repo: C:\Users\naisa\.t3\projects\dixit-website (pnpm monorepo: packages/shared, packages/game-engine, apps/server, apps/web).
DO NOT modify any tracked file. Write your output to the file named in your task. Throwaway scripts only under .scratch-shots/refactor/.

Go through your area asking one thing: SHOULD THESE PIECES CHANGE TOGETHER? Write down every place the code gets it wrong.
Use `git log --format='%h %s' --name-only` as evidence of what changes together. Script a dependency graph (who imports what) for your area and include it.

Categories (tag each problem with one):
- HIDDEN LINK: pieces that must change together but the code doesn't show it — copies of logic/values/constants/types
  (e.g. the same limit, phase list, storage key, regex or error code defined in two places, server and web duplicating rules),
  a module reading a global/env/file another module sets, a feature split across folders so one change needs many,
  a call order or convention callers just have to know.
- NEEDLESS LINK: pieces tied together that change for different reasons — callers depending on internals,
  stable code importing something more volatile (e.g. engine/shared importing app code, a pure lib importing React state),
  a general function with a parameter only one workflow understands, a shallow module whose interface changes whenever its internals do.
- SURPLUS: wrappers that only pass through, config/options/extension points for things that never vary, dead code
  (exports nothing imports, unused files, unused env knobs, unreachable branches).
- SPECIAL CASE: code that exists for one situation instead of following from how the system works —
  an `if` for one value, a parameter for one caller, a swallowed exception, a retry or sleep/setTimeout used as a fix,
  a disabled/skipped test. For each, say what requirement it reveals that the design never accounted for.
- COMMENT: comments that only restate the code (to be removed) — list file:line ranges; keep comments about things
  outside the code (external systems, why a workaround exists).
- TEST: tests that repeat the implementation, are tied to internals rather than behaviour, or can't fail. Also tests
  that only pass because of timing.

Output format (markdown), one line per problem:
`- [CATEGORY] path:line — what is wrong (and, for links, the other piece(s) it is tied to)`
Then a section "Suspected one-fix-behind-many" with your best guesses of a single structural change that would remove
several problems at once (list which). Be exhaustive and precise; no vague items. Large files: skim structure first
(script out function signatures), then read the hot spots.
