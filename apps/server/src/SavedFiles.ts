import { holdsSecret } from "@kira/board/MachineWords"
import type { FileRead, FilesFound, FolderRead } from "@kira/board/MachineWords"
import * as Effect from "effect/Effect"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import { Answered } from "./Answered.ts"
import { hostSaid } from "./Checkfu.ts"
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

type Answer = Effect.Effect<
	HttpServerResponse.HttpServerResponse,
	Answered | CheckfuError,
	HttpServerRequest
>

/** The most lines a search answers with. */
const SEARCH_LINES = 50

/** What is said where the agents' host cannot show what it saved: never that nothing is. */
export const NO_SAVED_FILES =
	"The agent service here can't show saved files yet. They are kept, and show here once it is updated."

/** An answer of what was read now: kept by nobody on the way. */
const unkept = (body: FolderRead | FileRead | FilesFound) =>
	HttpServerResponse.jsonUnsafe(body, { headers: { "cache-control": "private, no-store" } })

/** A path the page asked for, from the top of the workspace. */
const pathAsked = (request: HttpServerRequest, fallback: string | null) => {
	const asked = new URL(request.url, "http://kira").searchParams.get("path") ?? fallback
	return asked !== null && asked.startsWith("/") && asked.length <= 2000 && !asked.includes("\0")
		? Effect.succeed(asked)
		: Effect.fail(new Answered({ status: 400, message: "Give the path from the top: /src/app.ts" }))
}

/** A read the host's release does not have, said as that. */
const orNotYet = <A, R>(read: Effect.Effect<A, Answered | CheckfuError, R>) =>
	Effect.catchIf(
		read,
		(error) => error._tag === "CheckfuError" && hostSaid(error)._tag === "NoRoute",
		() => Effect.fail(new Answered({ status: 501, message: NO_SAVED_FILES })),
	)

/** The three reads of a run's saved files; a run not started yet (null) has saved nothing. */
export const savedFiles = (checkfu: Checkfu) => ({
	/** One folder as last saved, a page at a time. */
	folder: (run: string | null): Answer =>
		Effect.gen(function* () {
			const request = yield* HttpServerRequest
			const path = yield* pathAsked(request, "/")
			const page = new URL(request.url, "http://kira").searchParams.get("page")
			const read = run === null ? Option.none() : yield* checkfu.workspaceFolder(run, path, page)
			if (Option.isNone(read)) {
				return unkept({ entries: [], next: null, hidden: 0, saved: false })
			}
			const shown = read.value.data.filter(
				(entry) => entry.type === "directory" || !holdsSecret(entry.path),
			)
			return unkept({
				entries: shown.map((entry) => ({
					kind: entry.type === "directory" ? "folder" : entry.type === "symlink" ? "link" : "file",
					name: entry.name,
					path: entry.path,
					size: entry.type === "directory" ? null : entry.size,
				})),
				next: read.value.next_page,
				hidden: read.value.data.length - shown.length,
				saved: true,
			})
		}).pipe(orNotYet),

	/** One file, to read: never a secret by its name, and none past the host's size. */
	file: (run: string | null): Answer =>
		Effect.gen(function* () {
			const request = yield* HttpServerRequest
			const path = yield* pathAsked(request, null)
			if (holdsSecret(path)) {
				return unkept({ _tag: "Hidden", path })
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
				return unkept({ _tag: "TooLarge", path })
			}
			if (Option.isNone(read)) {
				return unkept({ _tag: "Gone", path })
			}
			const size = new TextEncoder().encode(read.value.content).length
			return unkept(
				read.value.encoding === "base64"
					? { _tag: "Binary", path, size }
					: { _tag: "Text", path, size, text: read.value.content },
			)
		}).pipe(orNotYet),

	/** The lines of the saved files that hold some text. */
	search: (run: string | null): Answer =>
		Effect.gen(function* () {
			const request = yield* HttpServerRequest
			const params = new URL(request.url, "http://kira").searchParams
			const query = params.get("query") ?? ""
			if (query === "" || query.length > 500) {
				return yield* new Answered({
					status: 400,
					message: "Search for between 1 and 500 characters.",
				})
			}
			const path = yield* pathAsked(request, "/")
			const found =
				run === null
					? { matches: [], truncated: false }
					: yield* checkfu.workspaceSearch(run, query, path, SEARCH_LINES)
			return unkept({
				matches: found.matches.filter((match) => !holdsSecret(match.path)),
				truncated: found.truncated,
			})
		}).pipe(orNotYet),
})
