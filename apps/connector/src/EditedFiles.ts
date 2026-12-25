import * as Effect from "effect/Effect"
import type * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

// Which files of a session's worktree its person changed from kira since its agent's last turn, by
// name, in a file beside its record: a connector that starts again still tells the agent. They are
// written and taken only between two turns, so neither meets the other.

const Names = Schema.fromJsonString(Schema.Array(Schema.String))
const readNames = Schema.decodeUnknownOption(Names)

export const makeEditedFiles = (
	files: FileSystem.FileSystem,
	/** where a session's names are kept */
	at: (session: string) => string,
) => {
	const names = (session: string) =>
		Effect.map(Effect.option(files.readFileString(at(session))), (stored) =>
			Option.getOrElse(Option.flatMap(stored, readNames), (): ReadonlyArray<string> => []),
		)
	const drop = (session: string) => Effect.ignore(files.remove(at(session), { force: true }))
	return {
		note: (session: string, name: string) =>
			Effect.gen(function* () {
				const before = yield* names(session)
				if (!before.includes(name)) {
					yield* files.writeFileString(at(session), JSON.stringify([...before, name]), {
						mode: 0o600,
					})
				}
			}),
		/** The names, which are then no longer kept: their agent is being told. */
		take: (session: string) => Effect.tap(names(session), () => drop(session)),
		drop,
	}
}
