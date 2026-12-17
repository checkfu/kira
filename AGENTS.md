# Agent rules

kira is Bun 1.4 and Node 24, Effect 4, Effect UI and Cloudflare Workers. Only what no check enforces is written here; what a check enforces fails the check when it breaks, so it is not repeated.

## Run

- `bun run check` is the gate: `format:check`, `lint` (type-aware, no suppressions), `typecheck` of every package, `test`.
- While working, run the nearest test files in their package: `bun run --cwd packages/board test <file>`, `bun run --cwd apps/app test <file>`. The whole suite takes over ten minutes.
- `bun run dev` runs the app on a local stage. Never `deploy` or `destroy`: deploys go through the `deploy` workflow.

## Rules that are kept

1. Effect 4 is newer than most training data. Before using an Effect API, read it in `node_modules/effect/src` and `node_modules/effect/AGENTS.md`; for screens, `node_modules/effect/ai-docs/src/90_ui/`.
2. Effect UI: one state for each component, one message for each thing that happened, a screen read from the board and not kept beside it.
3. Cloudflare: a page or an agent reads what it needs by key and in small parts; a Durable Object holds one workspace.
4. No implicit state machines: what changes through states is a tagged union with every case handled, never flags that must agree.
5. Whatever a type, a lint rule, a test or a script can enforce is enforced there and not written here. Unstructured text that matters (a status, a kind, a reason) becomes a schema.
6. Simple and verifiable: say how a change was checked; a bug starts with a failing test; what was not seen in a browser is said so.
7. A new answer field decodes with a default (`withDecodingDefaultKey`): a page may meet an older server.
8. Name no other company's or product's name in code, comments, commits or pull requests: say "the reference".
9. Never `git stash` and never `git reset --soft origin/main` in the shared checkout; one small pull request for each issue.
