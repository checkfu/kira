import type { SaidPicture } from "@kira/wire/Machine"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Schema from "effect/Schema"
import { dirname, join } from "node:path"
import { isNameable } from "./Places.ts"
import { keptPath } from "./SignIn.ts"

// The pictures a session's owner sends its agent from Kira: files on this machine, whose paths are
// typed in with the words. Each session has a folder of its own for them beside the sign-in, never
// in its worktree, so none can end up in a commit. They stay while the session is in Kira's list,
// ended or not, and go once it is archived.

export class PicturesError extends Data.TaggedError("PicturesError")<{
	readonly message: string
}> {}

const bytesOf = Schema.decodeEffect(Schema.Uint8ArrayFromBase64)

/** Where the pictures sent from one Kira are kept: its own folder in `pictures`, beside the sign-in. */
export const picturesPath = (door: string) =>
	join(dirname(keptPath()), "pictures", door.replaceAll(/[^A-Za-z0-9]+/gu, "_"))

export interface Pictures {
	/** Writes the pictures of one message, and answers where each is, in order. */
	readonly keep: (
		session: string,
		pictures: ReadonlyArray<SaidPicture>,
	) => Effect.Effect<ReadonlyArray<string>, PicturesError>
	/** Removes the pictures of every session but these. One that cannot be removed is tried again next time. */
	readonly clearBut: (sessions: ReadonlySet<string>) => Effect.Effect<void>
}

/** The pictures kept in a folder on this machine. */
export const makePictures = (root: string) =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		const pictures: Pictures = {
			keep: (session, sent) =>
				Effect.gen(function* () {
					if (!isNameable(session)) {
						return yield* new PicturesError({ message: "That session has no folder for pictures" })
					}
					const own = join(root, session)
					yield* files.makeDirectory(own, { recursive: true, mode: 0o700 })
					// a folder for each message, so one picture never takes another's place
					const folder = yield* files.makeTempDirectory({ directory: own, prefix: "sent-" })
					return yield* Effect.forEach(sent, ({ kind, data }, at) =>
						Effect.gen(function* () {
							const path = join(folder, `picture-${at + 1}.${kind}`)
							const bytes = yield* bytesOf(data)
							yield* files.writeFile(path, bytes, { mode: 0o600 })
							return path
						}),
					)
				}).pipe(
					Effect.catchTags({
						PlatformError: () =>
							new PicturesError({ message: "A picture could not be written on this machine" }),
						SchemaError: () => new PicturesError({ message: "A picture could not be read" }),
					}),
				),
			clearBut: (sessions) =>
				files.readDirectory(root).pipe(
					// none was ever kept
					Effect.orElseSucceed((): ReadonlyArray<string> => []),
					Effect.flatMap((kept) =>
						Effect.forEach(
							kept.filter((session) => !sessions.has(session)),
							(session) => Effect.ignore(files.remove(join(root, session), { recursive: true })),
							{ discard: true },
						),
					),
				),
		}
		return pictures
	})
