import type { Attempt } from "./Deliveries.ts"
import type { AcpRunner } from "./AcpSessions.ts"
import type { SaidPicture, ToMachine } from "@kira/wire/Machine"
import type { MachineFile } from "@kira/wire/MachineApi"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Schema from "effect/Schema"
import { paths } from "./Paths.ts"
import { isNameable } from "./Places.ts"
import { keptPath } from "./SignIn.ts"

const { basename, dirname, join } = paths

// The files and pictures a session's owner gives its agent from kira: files on this machine, whose
// paths go with the words. Each session has a folder of its own for them beside the sign-in, never
// in its worktree, so none can end up in a commit. They stay while the session is in kira's list,
// ended or not, and go once it is archived.

export class PicturesError extends Data.TaggedError("PicturesError")<{
	readonly message: string
}> {}

const bytesOf = Schema.decodeEffect(Schema.Uint8ArrayFromBase64)

/** Where the pictures sent from one kira are kept: its own folder in `pictures`, beside the sign-in. */
export const picturesPath = (door: string) =>
	join(dirname(keptPath()), "pictures", door.replaceAll(/[^A-Za-z0-9]+/gu, "_"))

/** Whether a name is one file's, and never a way to another folder or a hidden file. */
const isFileName = (name: string) =>
	name !== "" && !name.startsWith(".") && basename(name) === name && !/[\\\p{Cc}]/u.test(name)

/** A session's first words, with where each file given with them is, and any that is not here. */
export const withFiles = (
	prompt: string | null,
	given: ReadonlyArray<{ readonly file: MachineFile; readonly path: string | null }>,
): string | null =>
	given.length === 0
		? prompt
		: `${prompt ?? ""}${(prompt ?? "").trim() === "" ? "" : "\n\n"}Attached:\n${given
				.map(({ file, path }) =>
					path === null ? `- ${file.name} (it could not be brought to this machine)` : `- ${path}`,
				)
				.join("\n")}`

export interface Pictures {
	/** Writes the pictures of one message, and answers where each is, in order. */
	readonly keep: (
		session: string,
		pictures: ReadonlyArray<SaidPicture>,
	) => Effect.Effect<ReadonlyArray<string>, PicturesError>
	/**
	 * Writes a file its person gave a session before it began, and answers where it is. `at` is its
	 * place among them: each has a folder of its own, so two of one name both fit, and one written again
	 * takes its own place.
	 */
	readonly give: (
		session: string,
		at: number,
		name: string,
		bytes: Uint8Array,
	) => Effect.Effect<string, PicturesError>
	/** Removes the files and pictures of every session but these. One that cannot be removed is tried again next time. */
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
			give: (session, at, name, bytes) =>
				Effect.gen(function* () {
					if (!isNameable(session)) {
						return yield* new PicturesError({ message: "That session has no folder for files" })
					}
					const folder = join(root, session, `given-${at + 1}`)
					yield* files.makeDirectory(folder, { recursive: true, mode: 0o700 })
					// kira cleaned the name already: it is a name here too, or it is not used
					const path = join(folder, isFileName(name) ? name : `file-${at + 1}`)
					yield* files.writeFile(path, bytes, { mode: 0o600 })
					return path
				}).pipe(
					Effect.catchTag("PlatformError", () =>
						Effect.fail(
							new PicturesError({ message: "A file could not be written on this machine" }),
						),
					),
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

/** Hand the caption and all its local files to the runner as one queued prompt. */
export const deliverToAgent = (
	runner: Pick<AcpRunner, "say">,
	{
		session,
		text,
		attached,
		before,
		kira,
		pictures = [],
	}: Pick<
		Extract<ToMachine, { _tag: "say" }>,
		"session" | "text" | "attached" | "before" | "kira" | "pictures"
	>,
	storage: Pictures | undefined,
	attempt?: Attempt,
) =>
	Effect.gen(function* () {
		const paths =
			pictures.length === 0
				? []
				: yield* storage?.keep(session, pictures) ?? Effect.fail("no pictures folder")
		if (paths.length !== pictures.length) {
			return yield* Effect.fail("incomplete pictures")
		}
		const accepted = yield* runner.say(text, attached, paths, attempt, before, kira)
		if (accepted === false) {
			return yield* Effect.fail("not sent")
		}
		if (accepted !== true) {
			return accepted
		}
		return attempt === undefined ? ("sent" as const) : yield* attempt.answer
	})
