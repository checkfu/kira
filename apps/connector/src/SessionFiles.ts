import {
	holdsSecret,
	FILES_FOUND_MOST,
	FOLDER_PAGE,
	MACHINE_FILE_MOST,
} from "@kira/wire/MachineApi"
import type {
	FileRead,
	FileSave,
	FilesFound,
	FilesTold,
	FilesWant,
	FolderRead,
} from "@kira/wire/MachineApi"
import { createHash } from "node:crypto"
import * as Effect from "effect/Effect"
import type * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import type { PlatformError } from "effect/PlatformError"
import { SAID_TOO_MUCH } from "./Differing.ts"
import { paths } from "./Paths.ts"
import type { Git } from "./Places.ts"

// The files of a session's worktree, read now for its person: a folder, one file, or the lines that
// hold some text; and one file written, as its person changed it. A path is followed to where it really is before anything is opened, so neither ".."
// nor a link reaches past the worktree; git's own folder is not shown, and a file whose name says it
// holds a secret, or a link to one, is never opened. A file is written only over the very text its
// person began from.

const { isAbsolute, join, relative, sep } = paths

const not = (why: string): FilesTold => ({ _tag: "Not", why })
const OUTSIDE = "That is not in its worktree."
/** The most of a line that a search answers with. */
const LINE_MOST = 300
/** The most files a search opens. */
const OPENED_MOST = 500

/** The names a path is made of, from the worktree's top; nothing for one that could lead out of it. */
export const partsOf = (path: string): ReadonlyArray<string> | undefined => {
	const parts = path.split("/").filter((part) => part !== "")
	return path.includes("\0") || parts.some((part) => part === "." || part === ".." || isGits(part))
		? undefined
		: parts
}
/** Some disks read a name without the characters nobody sees, and capitals as small letters. */
const isGits = (part: string) => part.replaceAll(/\p{Cf}/gu, "").toLowerCase() === ".git"

/** The text of what a file holds, or nothing where it holds none. */
const textOf = (bytes: Uint8Array): string | undefined => {
	if (bytes.includes(0)) {
		return undefined
	}
	try {
		return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes)
	} catch {
		return undefined
	}
}

export const versionOf = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex")

/** Reads what is in a folder, and nothing past it. */
export const makeFolderReads = (files: FileSystem.FileSystem) => {
	/** Where a path really is: outside the worktree, not there, or in it, by the name it has there. */
	const placed = (root: string, parts: ReadonlyArray<string>) =>
		Effect.gen(function* () {
			const top = yield* files.realPath(root)
			const at = yield* files.realPath(join(top, ...parts))
			const name = relative(top, at)
			return name === ".." ||
				name.startsWith(`..${sep}`) ||
				isAbsolute(name) ||
				name.split(sep).some(isGits)
				? ({ _tag: "Outside" } as const)
				: ({ _tag: "In", at, name: name.split(sep).join("/") } as const)
		}).pipe(Effect.orElseSucceed(() => ({ _tag: "Gone" }) as const))

	const folder = (root: string, asked: string, page: string | null) =>
		Effect.gen(function* () {
			const parts = partsOf(asked)
			const place = parts === undefined ? undefined : yield* placed(root, parts)
			if (parts === undefined || place === undefined || place._tag === "Outside") {
				return not(OUTSIDE)
			}
			const listed =
				place._tag === "Gone" ? Option.none() : yield* Effect.option(files.readDirectory(place.at))
			if (place._tag === "Gone" || Option.isNone(listed)) {
				return {
					_tag: "Folder",
					read: { entries: [], next: null, hidden: 0, saved: false },
				} satisfies FilesTold
			}
			const kinds = yield* Effect.forEach(
				listed.value.filter((name) => !isGits(name)),
				(name) =>
					Effect.map(Effect.option(files.lstat(join(place.at, name))), (found) =>
						Option.match(found, {
							onNone: () => undefined,
							onSome: ({ type, size }) => ({
								name,
								kind:
									type === "Directory"
										? ("folder" as const)
										: type === "SymbolicLink"
											? ("link" as const)
											: ("file" as const),
								size: type === "File" ? Number(size) : null,
							}),
						}),
					),
				{ concurrency: 32 },
			)
			const there = kinds.flatMap((entry) => (entry === undefined ? [] : [entry]))
			const shown = there
				.filter(({ kind, name }) => kind === "folder" || !holdsSecret(name))
				// folders first, each part by name
				.toSorted((a, b) =>
					(a.kind === "folder") === (b.kind === "folder")
						? a.name.localeCompare(b.name)
						: a.kind === "folder"
							? -1
							: 1,
				)
			const from = page === null ? 0 : Math.max(0, Number.parseInt(page, 10) || 0)
			const read: FolderRead = {
				entries: shown
					.slice(from, from + FOLDER_PAGE)
					.map((entry) => ({ ...entry, path: `/${[...parts, entry.name].join("/")}` })),
				next: from + FOLDER_PAGE < shown.length ? String(from + FOLDER_PAGE) : null,
				// said once, with the first page
				hidden: from === 0 ? there.length - shown.length : 0,
				saved: true,
			}
			return { _tag: "Folder", read } satisfies FilesTold
		})

	/** What one file holds, or why it is not shown; "outside" for a path that leads out. */
	const held = (root: string, path: string): Effect.Effect<FileRead | "outside"> =>
		Effect.gen(function* () {
			const parts = partsOf(path)
			if (parts === undefined) {
				return "outside"
			}
			if (holdsSecret(path)) {
				return { _tag: "Hidden", path } as const
			}
			const place = yield* placed(root, parts)
			if (place._tag === "Outside") {
				return "outside"
			}
			if (place._tag === "Gone") {
				return { _tag: "Gone", path } as const
			}
			// a link to a secret has a name of its own
			if (holdsSecret(place.name)) {
				return { _tag: "Hidden", path } as const
			}
			const found = yield* files.stat(place.at)
			if (found.type !== "File") {
				return { _tag: "Gone", path } as const
			}
			const size = Number(found.size)
			if (size > MACHINE_FILE_MOST) {
				return { _tag: "TooLarge", path, most: MACHINE_FILE_MOST } as const
			}
			const bytes = yield* files.readFile(place.at)
			// it may have grown since it was measured
			if (bytes.length > MACHINE_FILE_MOST) {
				return { _tag: "TooLarge", path, most: MACHINE_FILE_MOST } as const
			}
			const text = textOf(bytes)
			return text === undefined
				? ({ _tag: "Binary", path, size: bytes.length } as const)
				: ({
						_tag: "Text",
						path,
						size: bytes.length,
						text,
						version: versionOf(bytes),
					} as const)
		}).pipe(Effect.orElseSucceed(() => ({ _tag: "Gone", path }) as const))

	return { placed, folder, held }
}

export const makeSessionFiles = (run: Git, files: FileSystem.FileSystem) => {
	const { placed, folder, held } = makeFolderReads(files)

	/**
	 * Writes a file as its person changed it, where it still holds what they began from. `writing` is
	 * done just before, with the file's name, and nothing is written where it fails: `in_none` is a file
	 * in none of a session's repositories. What is there already is saved: an answer that was lost is
	 * asked for again.
	 */
	const write = (
		root: string,
		{ path, was, text }: FileSave,
		writing: (name: string) => Effect.Effect<void, PlatformError | "in_none">,
	): Effect.Effect<FilesTold> =>
		Effect.gen(function* () {
			const bytes = new TextEncoder().encode(text)
			if (bytes.length > MACHINE_FILE_MOST || text.includes("\0")) {
				return not("Only text of up to 200 KB is saved from here.")
			}
			const now = yield* held(root, path)
			if (now === "outside") {
				return not(OUTSIDE)
			}
			if (now._tag !== "Text" || now.version !== was) {
				return {
					_tag: "Write",
					saved:
						now._tag === "Text" && now.text === text
							? { _tag: "Saved", version: versionOf(bytes) }
							: { _tag: "Changed", read: now },
				} satisfies FilesTold
			}
			const place = yield* placed(root, partsOf(path) ?? [])
			if (place._tag !== "In") {
				return not(OUTSIDE)
			}
			yield* writing(place.name)
			// into the file that is there, so it stays the same file, and may be run if it could be
			yield* files.writeFile(place.at, bytes)
			return {
				_tag: "Write",
				saved: { _tag: "Saved", version: versionOf(bytes) },
			} satisfies FilesTold
		}).pipe(Effect.orElseSucceed(() => not("Its machine could not write that file.")))

	const find = (root: string, query: string) =>
		Effect.gen(function* () {
			// names alone, of the files git tracks and the new ones it does not ignore: each is opened
			// here, by the same rules as one asked for, so nothing of a secret is ever printed
			const listed = yield* run(root, [
				"grep",
				"--untracked",
				"--no-color",
				"-l",
				"-z",
				"-I",
				"-F",
				"-e",
				query,
			])
			if (listed.code === SAID_TOO_MUCH) {
				return not("Too many files hold that. Search for something longer.")
			}
			// 1 is git's word for none
			if (listed.code !== 0 && listed.code !== 1) {
				return not("git could not search its worktree.")
			}
			const names = listed.out.split("\0").filter((name) => name !== "" && !holdsSecret(name))
			const matches: Array<FilesFound["matches"][number]> = []
			let truncated = names.length > OPENED_MOST
			for (const name of names.slice(0, OPENED_MOST)) {
				const read = yield* held(root, `/${name}`)
				if (read === "outside" || read._tag !== "Text") {
					// one too large to open here holds it all the same
					truncated ||= read !== "outside" && read._tag === "TooLarge"
					continue
				}
				for (const [index, text] of read.text.split("\n").entries()) {
					const at = text.indexOf(query)
					if (at === -1) {
						continue
					}
					if (matches.length === FILES_FOUND_MOST) {
						return { _tag: "Find", found: { matches, truncated: true } } satisfies FilesTold
					}
					// the part of a long line that holds it
					const from = Math.max(0, Math.min(at - 80, text.length - LINE_MOST))
					matches.push({
						path: `/${name}`,
						line: index + 1,
						text: text.slice(from, from + LINE_MOST).trimEnd(),
					})
				}
			}
			return { _tag: "Find", found: { matches, truncated } } satisfies FilesTold
		})

	return (
		root: string,
		want: FilesWant,
		writing: (name: string) => Effect.Effect<void, PlatformError | "in_none">,
	): Effect.Effect<FilesTold> => {
		switch (want._tag) {
			case "Folder":
				return folder(root, want.path, want.page)
			case "File":
				return Effect.map(held(root, want.path), (read) =>
					read === "outside" ? not(OUTSIDE) : { _tag: "File", read },
				)
			case "Find":
				return find(root, want.query)
			case "Write":
				return write(root, want, writing)
		}
	}
}
