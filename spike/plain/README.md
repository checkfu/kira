# Spike: tasks as rows

A comparison, not a proposal to merge. It asks one question: what do tasks cost
without events, views and projections?

`Board.ts` keeps tasks as rows in one SQLite database for the workspace (on
Cloudflare, a Durable Object's own SQLite: one writer, real transactions). A
command reads the row, checks it, changes it and writes one line to `changes`,
in one transaction.

Run it: `node --test spike/plain/Board.test.ts` (Node 24, no dependencies).

## What it covers

| | here | in the model today |
| --- | --- | --- |
| file a task with the next number | `file` | `TaskFile`, `TaskFiling`, `Counter` |
| rename, describe, status, priority, assignee, project | `edit` | six commands, their events and decisions |
| archive and restore | `edit` on `archived` | `TaskArchive`, `TaskRestore` |
| refuse a stale, archived or missing edit | `Refused` | `Changed`, `Archived`, `NotFound` |
| a command sent twice runs once | `changes.key` | command ids |
| history: who changed what, person or agent | `changes` | `TaskDetail` view, `History` projection |
| undo | `undo`, from the `was` a change recorded | `Task.opposites`, ground rule 6 |
| lists, paged, newest or board order | `list` | `TaskCards` projection, `TaskSearch`, card tables |
| counts by status | `counts` | `TaskCounts` |
| search by words or key | an FTS table kept by triggers | `task_search`, filled by the projection |
| "something changed" | `pulse`: the last change's number | `TaskPulse` view |

Lines: 399 here with its schema, against 1,592 in `packages/tasks/src`, 408 in
`CardDatabase.ts` and the views, folds and stored-row replay around them.

At 100,000 tasks on a laptop: a board page 0.5 ms, counts 6 ms, an edit 0.2 ms.

## In a Durable Object

`worker/worker.ts` holds the board in a Durable Object's SQLite and sends the last
change's number to every open socket (75 lines, no sign-in: only for the spike).
Run locally with `bunx wrangler dev` in `worker/`: filing, an edit, a refused stale
edit, search, counts, undo and the pulse all answered. So the schema's generated
columns, the trigram search table, its triggers and `transactionSync` work in the
Workers runtime. Not deployed.

## What it does not cover

- The API the screens and the door call, and the screens' data layer.
- Projects, people, agents, membership, import, Code sessions.
- Text sealed apart from its record, for erasure. Here a title is a column; erasing
  a task would delete its row and blank its lines in `changes`.
- The prover. The rules it checks become ordinary tests, as in `Board.test.ts`.

## What changes in kind

- One writer for the workspace, where today each record has its own. Fine for one
  team's board; it is the limit to know about.
- No replay: a schema change is a SQL migration, and old rows are changed by it.
- Nothing reads behind its own write: a list reads the table a command wrote.
