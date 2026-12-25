import { READ_MOST, holdsSecret } from "@kira/wire/MachineApi"
import type { FolderAct, FolderActAsked, FolderActTold } from "@kira/wire/MachineApi"
import * as Clock from "effect/Clock"
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import { Base64 } from "effect/encoding"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import type { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"
import * as Schema from "effect/Schema"
import * as Semaphore from "effect/Semaphore"
import { folderOf } from "./Folders.ts"
import { paths } from "./Paths.ts"
import { makeFolderReads, partsOf, versionOf } from "./SessionFiles.ts"
import { runScript } from "./SetupScripts.ts"
import { keepOwn, keptPath } from "./SignIn.ts"
import { botCommands } from "./Switches.ts"

// What a bot of this machine's owner does in a folder they gave it here: kira asks for each act by the
// project the folder is kept for, once it may. Where that folder is, and what is inside it, is decided
// here: a path is followed to where it really is first, so neither ".." nor a link leads out, and
// git's own folder, files that hold secrets and what the connector keeps are never read or written.
// A command runs as its owner, and can reach all they can: none does until they said so on this
// computer (`bun connector setup`), and kira asks them before each one.
//
// The file a write replaces is kept here, not in kira, for its owner to have back.

const { dirname, isAbsolute, join, relative, sep } = paths

/** How long a command may run. kira waits a little longer for its answer. */
const COMMAND_TAKES = "2 minutes"
/** How long the file a write replaced is kept. */
const KEPT_FOR = 30 * 24 * 60 * 60_000
/** The largest file a write replaces, as all of it is kept first. */
const REPLACED_MOST = 5 * 1024 * 1024

/** What a write is put back from: the file it wrote, and what was there before, null for none. */
const Before = Schema.Struct({
	root: Schema.String,
	name: Schema.String,
	was: Schema.NullOr(Schema.String),
	/** the digest of what was written */
	wrote: Schema.String,
})
const BeforeFile = Schema.fromJsonString(Before)

const refused = (why: string): FolderActTold => ({ _tag: "Refused", why })
const done = (said: string): FolderActTold => ({ _tag: "Done", said })
const OUTSIDE = refused("That is not in the folder.")
const HIDDEN = refused("That file may hold a secret, so it is not read or written from kira.")

/** Whether a file is where it was asked for: some disks read capitals, and letters made of two, as the same. */
const isSamePlace = (asked: ReadonlyArray<string>, name: string): boolean =>
	asked.join("/").normalize("NFC").toLowerCase() ===
	name.split(sep).join("/").normalize("NFC").toLowerCase()

const keptIn = () => join(dirname(keptPath()), "folder-acts")

/** A long file from a line on, as much as one answer holds, and where to go on from. */
const cutFrom = (text: string, from: number): string => {
	const lines = text.split("\n")
	if (from > lines.length) {
		return `[the file ends at line ${lines.length}]`
	}
	const rest = lines.slice(from - 1).join("\n")
	if (rest.length <= READ_MOST) {
		return rest
	}
	const cut = rest.slice(0, READ_MOST)
	const whole = cut.lastIndexOf("\n")
	return whole === -1
		? `${cut}\n[cut: line ${from} is longer than one read holds]`
		: `${cut.slice(0, whole)}\n[cut: read on from line ${from + cut.slice(0, whole).split("\n").length}]`
}

export type FolderActs = (asked: FolderActAsked) => Effect.Effect<FolderActTold>

const run = (root: string, command: string, takes: Duration.Input) =>
	Effect.gen(function* () {
		if (!(yield* botCommands.allowed)) {
			return refused(
				"Commands from bots are off on this machine. Its person turns them on there with: bun connector setup",
			)
		}
		const { code, output } = yield* runScript({ script: command, cwd: root, env: {} }, takes)
		const how =
			code === null ? "stopped: it took too long, or could not be started" : `exit code ${code}`
		return done(`[${how}]\n${output}`)
	})

export const makeFolderActs = (
	takes: Duration.Input = COMMAND_TAKES,
): Effect.Effect<FolderActs, never, FileSystem.FileSystem | ChildProcessSpawner> =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		const context = yield* Effect.context<FileSystem.FileSystem | ChildProcessSpawner>()
		/** One write at a time, so what each keeps is what was there before it. */
		const writing = yield* Semaphore.make(1)
		const { placed, folder, held } = makeFolderReads(files)

		/**
		 * Whether a place is among what the connector keeps: its sign-in, say, under a folder that holds
		 * it. In lower case, as on many a computer "KIRA" and "kira" are one folder.
		 */
		const isOwn = (at: string) =>
			Effect.map(Effect.option(files.realPath(dirname(keptPath()))), (own) => {
				const name = Option.isNone(own) ? ".." : relative(own.value.toLowerCase(), at.toLowerCase())
				return !(name === ".." || name.startsWith(`..${sep}`) || isAbsolute(name))
			})

		/** What was there before a write, if it is kept. */
		const keptOf = (id: string) =>
			Effect.map(
				Effect.option(files.readFileString(join(keptIn(), `${id}.json`))),
				Option.flatMap(Schema.decodeOption(BeforeFile)),
			)

		const read = (root: string, { path, from }: Extract<FolderAct, { _tag: "Read" }>) =>
			Effect.gen(function* () {
				const parts = partsOf(path)
				if (parts === undefined) {
					return OUTSIDE
				}
				const place = yield* placed(root, parts)
				if (place._tag === "Outside") {
					return OUTSIDE
				}
				if (place._tag === "Gone") {
					return refused("There is nothing at that path.")
				}
				if (yield* isOwn(place.at)) {
					return HIDDEN
				}
				if ((yield* files.stat(place.at)).type === "Directory") {
					const listed = yield* folder(root, path, String(from - 1))
					if (listed._tag !== "Folder") {
						return OUTSIDE
					}
					const { entries, next, hidden } = listed.read
					const names = entries.map(({ kind, name }) => (kind === "folder" ? `${name}/` : name))
					return done(
						[
							...(names.length === 0 ? ["[nothing here]"] : names),
							...(hidden === 0 ? [] : [`[${hidden} more that may hold secrets]`]),
							...(next === null ? [] : [`[cut: read on from ${Number(next) + 1}]`]),
						]
							.join("\n")
							.slice(0, READ_MOST),
					)
				}
				const found = yield* held(root, path)
				if (found === "outside") {
					return OUTSIDE
				}
				switch (found._tag) {
					case "Text":
						return done(cutFrom(found.text, from))
					case "Hidden":
						return HIDDEN
					case "Gone":
						return refused("There is no file at that path.")
					case "TooLarge":
						return refused(
							"That file is too large to read from kira. A command can read a part of it.",
						)
					case "Binary":
						return refused("That file is not text.")
				}
			})

		/** Where a file to write really goes, in a folder that may not be there yet; or why it may not. */
		const placeFor = (root: string, parts: ReadonlyArray<string>) =>
			Effect.gen(function* () {
				const top = yield* files.realPath(root)
				// the deepest part of its path that is there
				for (let depth = parts.length; depth >= 0; depth -= 1) {
					const place = yield* placed(top, parts.slice(0, depth))
					if (place._tag === "Outside") {
						return OUTSIDE
					}
					if (place._tag === "Gone") {
						continue
					}
					const next = parts[depth]
					// a link to nothing is there too, and a write would follow it
					if (
						next !== undefined &&
						Option.isSome(yield* Effect.option(files.readLink(join(place.at, next))))
					) {
						return OUTSIDE
					}
					const at = join(place.at, ...parts.slice(depth))
					return {
						_tag: "At",
						top,
						at,
						name: relative(top, at),
						exists: next === undefined,
					} as const
				}
				return refused("The folder is not on this machine any more.")
			})

		const write = (
			root: string,
			id: string,
			{ path, text }: Extract<FolderAct, { _tag: "Write" }>,
		) =>
			Effect.gen(function* () {
				const parts = partsOf(path)
				if (parts === undefined || parts.length === 0) {
					return OUTSIDE
				}
				const place = yield* placeFor(root, parts)
				if (place._tag !== "At") {
					return place
				}
				if (holdsSecret(path) || holdsSecret(place.name) || (yield* isOwn(place.at))) {
					return HIDDEN
				}
				// a link within the folder: its person was shown, or let go unasked, another file than this
				if (!isSamePlace(parts, place.name)) {
					return refused(
						`A link leads from there to ${place.name.slice(0, 500)}, so nothing was written. Ask for that path itself if you mean it.`,
					)
				}
				if (place.exists) {
					const { type, size } = yield* files.stat(place.at)
					if (type !== "File") {
						return refused("There is a folder at that path.")
					}
					if (Number(size) > REPLACED_MOST) {
						return refused(
							"The file there is too large to keep a copy of, so it was left as it is.",
						)
					}
				}
				const bytes = new TextEncoder().encode(text)
				const now = place.exists ? yield* files.readFile(place.at) : null
				const was = now === null ? null : Base64.encode(now)
				const kept = yield* keptOf(id)
				if (Option.isNone(kept)) {
					yield* keepOwn(join(keptIn(), `${id}.json`), {
						root: place.top,
						name: place.name,
						was,
						wrote: versionOf(bytes),
					})
				} else {
					// asked again: what was there before it stays kept as it is
					const before = kept.value
					if (
						before.root !== place.top ||
						before.name !== place.name ||
						before.wrote !== versionOf(bytes)
					) {
						return refused("Another write was asked for under this name, so nothing was written.")
					}
					if (now !== null && versionOf(now) === before.wrote) {
						return done("")
					}
					if (was !== before.was) {
						return refused("The file was changed since, so it was left as it is.")
					}
				}
				yield* files.makeDirectory(dirname(place.at), { recursive: true })
				yield* files.writeFile(place.at, bytes)
				return done("")
			})

		const putBack = (root: string, of: string) =>
			Effect.gen(function* () {
				const before = yield* keptOf(of)
				if (Option.isNone(before)) {
					return refused("The file as it was is not kept there any more.")
				}
				const { name, was, wrote } = before.value
				const parts = partsOf(name.split(sep).join("/"))
				if (parts === undefined || (yield* files.realPath(root)) !== before.value.root) {
					return refused("The folder is another one now, so nothing was put back.")
				}
				const place = yield* placeFor(root, parts)
				if (place._tag !== "At") {
					return place
				}
				const now = place.exists ? yield* files.readFile(place.at) : null
				if ((now === null ? null : Base64.encode(now)) === was) {
					return done("")
				}
				if (now === null || versionOf(now) !== wrote) {
					return refused("The file was changed since, so it was left as it is.")
				}
				if (was === null) {
					yield* files.remove(place.at)
					return done("")
				}
				yield* files.writeFile(place.at, yield* Effect.fromResult(Base64.decode(was)))
				return done("")
			})

		/** Lets go of what was kept too long ago to be asked for. */
		const tidy = Effect.gen(function* () {
			const now = yield* Clock.currentTimeMillis
			for (const name of yield* files.readDirectory(keptIn())) {
				const at = join(keptIn(), name)
				const { mtime } = yield* files.stat(at)
				if (Option.isSome(mtime) && mtime.value.getTime() < now - KEPT_FOR) {
					yield* files.remove(at)
				}
			}
		}).pipe(Effect.ignore)

		const act = (root: string, id: string, asked: FolderAct) => {
			switch (asked._tag) {
				case "Read":
					return read(root, asked)
				case "Write":
					return writing.withPermits(1)(Effect.andThen(tidy, write(root, id, asked)))
				case "Run":
					return run(root, asked.command, takes)
				case "PutBack":
					return writing.withPermits(1)(putBack(root, asked.of))
			}
		}

		return ({ id, project, act: asked }) =>
			Effect.gen(function* () {
				// a write's id names the file its copy is kept in
				if (![id, asked._tag === "PutBack" ? asked.of : id].every((each) => /^\w+$/u.test(each))) {
					return refused("This machine can't read what kira asked for.")
				}
				const root = yield* folderOf(project)
				return root === undefined
					? refused("No folder is kept on this machine for that project any more.")
					: yield* act(root, id, asked)
			}).pipe(
				Effect.catch((error) =>
					Effect.as(
						Effect.logWarning("a bot's act in a folder failed", { why: error.message }),
						refused("This machine could not do that. Its own log says why."),
					),
				),
				Effect.provideContext(context),
			)
	})
