import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { dirname, join } from "node:path"
import type { Stays } from "./Archiving.ts"
import { Saved } from "./Archiving.ts"
import { keptPath } from "./SignIn.ts"

// What this machine keeps of each worktree it made: a file for each, named for its session.

/**
 * A worktree this program made, as it keeps it:
 *
 * - `open`: its session may still be working in it.
 * - `kept`: its session ended and left work in it. It stays.
 * - `cleared`: its session ended having left nothing, and it was removed.
 * - `saved`: its session was archived: all of it is saved, and its folder is removed, or about to be.
 *
 * `said` is the place Kira last took for the session, so one it has not heard is said again.
 */
export const Kept = Schema.Struct({
	state: Schema.Literals(["open", "kept", "cleared", "saved"]),
	/** the repository's own working tree */
	top: Schema.String,
	path: Schema.String,
	/** where in the worktree the session's terminal starts: the folder's place in the repository */
	cwd: Schema.String,
	branch: Schema.String,
	base: Schema.String,
	said: Schema.NullOr(Schema.String),
	/** what its work changed, as Kira last took it; absent in a record from before this was read */
	worked: Schema.optional(Schema.NullOr(Schema.String)),
	/** its work as it was left when its session ended has been read: it is not read again */
	settled: Schema.optional(Schema.Literal("read")),
	/** what was saved of it: of a `saved` one, and of a `kept` one while it is being put away */
	saved: Schema.optional(Saved),
	/** why it stayed when it was last put away, or did not come back whole (StayWords.ts) */
	stays: Schema.optional(Schema.String),
	/** how its project's archive script went, run since it was archived: it is run once */
	script: Schema.optional(Schema.String),
	/** its branch was deleted once it was saved, all of it being on the remote */
	dropped: Schema.optional(Schema.Literal(true)),
	/** how much is in its folder, in bytes, read once its session ended; null when it could not be */
	size: Schema.optional(Schema.NullOr(Schema.Int)),
	/** its folder has been removed since: one there now is being brought back */
	gone: Schema.optional(Schema.Literal(true)),
	/** the pull request it began from, when it did: only then may its work be pushed onto that one's branch */
	pull: Schema.optional(
		Schema.Struct({ number: Schema.Int, branch: Schema.String, fork: Schema.Boolean }),
	),
	/** why it did not begin where it was asked to, and what was asked for: said again with its place */
	fellBack: Schema.optional(
		Schema.Struct({ why: Schema.String, name: Schema.optional(Schema.String) }),
	),
})
export type Kept = typeof Kept.Type
const readRecord = Schema.decodeUnknownOption(Schema.fromJsonString(Kept))

/** Where this machine keeps the worktrees it makes: `worktrees`, beside the sign-in. */
export const worktreesPath = () => join(dirname(keptPath()), "worktrees")

/** Where the files git ignored are kept while its session is archived. */
export const asidePath = (session: string) => join(worktreesPath(), `${session}.saved`)
const ENDING = ".json"
const recordPath = (session: string) => join(worktreesPath(), `${session}${ENDING}`)

/** The records of this machine's worktrees. One that can't be read is as one that isn't there. */
export const makeRecords = Effect.map(FileSystem.FileSystem, (files) => {
	const read = (session: string) =>
		files.readFileString(recordPath(session)).pipe(
			Effect.map((stored) => Option.getOrUndefined(readRecord(stored))),
			Effect.orElseSucceed(() => undefined),
		)
	/** Makes the folder they are in, its owner's alone. */
	const makeFolder = Effect.suspend(() =>
		files.makeDirectory(worktreesPath(), { recursive: true, mode: 0o700 }),
	)
	const write = (session: string, record: Kept) =>
		Effect.gen(function* () {
			yield* makeFolder
			// whole or not at all: what is saved of a worktree is found through it
			const next = `${recordPath(session)}.next`
			yield* files.writeFileString(next, `${JSON.stringify(record, null, "\t")}\n`)
			yield* files.rename(next, recordPath(session))
		}).pipe(Effect.ignore)
	/** The sessions there is a record of. */
	const sessions = Effect.suspend(() => files.readDirectory(worktreesPath())).pipe(
		Effect.map((names) =>
			names.flatMap((name) => (name.endsWith(ENDING) ? [name.slice(0, -ENDING.length)] : [])),
		),
		Effect.orElseSucceed((): ReadonlyArray<string> => []),
	)
	return {
		read,
		write,
		sessions,
		makeFolder: Effect.ignore(makeFolder),
		forget: (session: string) => Effect.ignore(files.remove(recordPath(session), { force: true })),
		/** The sessions whose records say so. */
		having: (is: (record: Kept) => boolean) =>
			Effect.gen(function* () {
				const found: Array<string> = []
				for (const session of yield* sessions) {
					const record = yield* read(session)
					if (record !== undefined && is(record)) {
						found.push(session)
					}
				}
				return found
			}),
		/** What came of it, with why it stays written down, so its place says so in Kira. */
		noting: <A extends { readonly _tag: string }>(
			session: string,
			work: Effect.Effect<A | Stays | undefined>,
		) =>
			Effect.tap(work, (came) =>
				Effect.gen(function* () {
					const record = yield* read(session)
					if (came !== undefined && "why" in came && record !== undefined) {
						yield* write(session, { ...record, stays: came.why })
					}
				}),
			),
	}
})
