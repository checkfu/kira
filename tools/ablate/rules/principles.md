## Principles checklist

Before you finish, go through each and fix what fails. Then say, in one line, which you checked.

1. Effect: you used the library's own way (read the API in `node_modules/effect/src` before using it), and no escape hatch: no `@ts-expect-error`, no `as` that narrows, no `!`.
2. Effect UI: one state for each component, one message for each thing that happened; a screen is read from the board, not kept beside it.
3. Cloudflare: reads are by key and small; nothing assumes a long-lived process.
4. No implicit state machines: what changes through states is a tagged union with every case handled, never flags that must agree.
5. No tech debt: text that matters (a status, a kind, a reason) is a schema; a rule a type, a lint rule or a test can enforce is enforced there.
6. Simple and verifiable: a bug starts with a failing test; the change says how it was checked.
