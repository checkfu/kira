import { holdsSecret } from "@kira/board/MachineWords"
import type { FileRead, FilesFound, FolderRead } from "@kira/board/MachineWords"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { Answered } from "./Answered.ts"
import type { CheckfuError, makeCheckfu } from "./Checkfu.ts"
import type { HostFile } from "./HostWork.ts"

// The files a session on the agents' host last saved, as its page reads them: a folder a page at a
// time, one file, and a search. What is saved follows each command, so a sleeping session is read
// without waking it. Who may read is the caller's to say: a coding session's are any member's, a
// bot's conversation is its person's alone. A file whose name says it holds a secret is never
// listed, read or searched.

type Checkfu = Pick<
	Effect.Success<ReturnType<typeof makeCheckfu>>,
	"workspaceFile" | "workspaceFolder" | "workspaceSearch"
>

/** The most lines a search answers with. */
const SEARCH_LINES = 50

/** A path the page asked for, from the top of the workspace. */
const pathAsked = (path: string | undefined, fallback: string | null) => {
	const asked = path ?? fallback
	return asked !== null && asked.startsWith("/") && asked.length <= 2000 && !asked.includes("\0")
		? Effect.succeed(asked)
		: Effect.fail(new Answered({ status: 400, message: "Give the path from the top: /src/app.ts" }))
}

/** The three reads of a run's saved files; a run not started yet (null) has saved nothing. */
export const savedFiles = (checkfu: Checkfu) => ({
	/** One folder as last saved, a page at a time. */
	folder: (
		run: string | null,
		asked: { readonly path?: string | undefined; readonly page?: string | undefined },
	) =>
		Effect.gen(function* () {
			const path = yield* pathAsked(asked.path, "/")
			const read =
				run === null ? Option.none() : yield* checkfu.workspaceFolder(run, path, asked.page ?? null)
			if (Option.isNone(read)) {
				return { entries: [], next: null, hidden: 0, saved: false } satisfies FolderRead
			}
			const shown = read.value.data.filter(
				(entry) => entry.type === "directory" || !holdsSecret(entry.path),
			)
			return {
				entries: shown.map((entry) => ({
					kind: entry.type === "directory" ? "folder" : entry.type === "symlink" ? "link" : "file",
					name: entry.name,
					path: entry.path,
					size: entry.type === "directory" ? null : entry.size,
				})),
				next: read.value.next_page,
				hidden: read.value.data.length - shown.length,
				saved: true,
			} satisfies FolderRead
		}),

	/** One file, to read: never a secret by its name, and none past the host's size. */
	file: (
		run: string | null,
		asked: { readonly path?: string | undefined },
	): Effect.Effect<FileRead, Answered | CheckfuError> =>
		Effect.gen(function* () {
			const path = yield* pathAsked(asked.path, null)
			if (holdsSecret(path)) {
				return { _tag: "Hidden", path } as const
			}
			const read: Option.Option<HostFile> | "large" =
				run === null
					? Option.none()
					: yield* checkfu.workspaceFile(run, path).pipe(
							Effect.catchIf(
								(error) => error.status === 400,
								() => Effect.succeed("large" as const),
							),
						)
			if (read === "large") {
				return { _tag: "TooLarge", path } as const
			}
			if (Option.isNone(read)) {
				return { _tag: "Gone", path } as const
			}
			const size = new TextEncoder().encode(read.value.content).length
			return read.value.encoding === "base64"
				? ({ _tag: "Binary", path, size } as const)
				: ({ _tag: "Text", path, size, text: read.value.content } as const)
		}),

	/** The lines of the saved files that hold some text. */
	search: (
		run: string | null,
		asked: { readonly query?: string | undefined; readonly path?: string | undefined },
	) =>
		Effect.gen(function* () {
			const query = asked.query ?? ""
			if (query === "" || query.length > 500) {
				return yield* new Answered({
					status: 400,
					message: "Search for between 1 and 500 characters.",
				})
			}
			const path = yield* pathAsked(asked.path, "/")
			const found =
				run === null
					? { matches: [], truncated: false }
					: yield* checkfu.workspaceSearch(run, query, path, SEARCH_LINES)
			return {
				matches: found.matches.filter((match) => !holdsSecret(match.path)),
				truncated: found.truncated,
			} satisfies FilesFound
		}),
})
