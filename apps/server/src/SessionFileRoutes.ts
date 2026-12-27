import { FileSave, FilesWant, holdsSecret, SECRET_HIDDEN } from "@kira/board/MachineWords"
import type { FilesTold } from "@kira/board/MachineWords"
import * as Effect from "effect/Effect"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Schema from "effect/Schema"
import { codeRefusal } from "./CodeDeclared.ts"
import { Answered } from "./Answered.ts"
import { personsPress } from "./PullMerging.ts"
import type { LandAnswer } from "./Relay.ts"

/**
 * The files in the worktree of a session on a person's machine, for its owner alone, read from the
 * machine now and kept by nobody. A hosted session's are read at the same addresses, from what the
 * agent service saved (SavedFiles.ts), and answered alike:
 *
 *   GET /api/code/sessions/:id/files?path=&page=    → FolderRead
 *   GET /api/code/sessions/:id/files/content?path=  → FileRead
 *   GET /api/code/sessions/:id/files/search?query=  → FilesFound
 *
 * and one its owner changed here, written where it still holds what they began from:
 *
 *   POST /api/code/sessions/:id/files/content  { path, was, text }  → FileSaved
 */
const ROUTE = /^\/api\/code\/sessions\/([0-9a-z_]{1,64})\/files(\/content|\/search)?$/u

const readWant = Schema.decodeUnknownEffect(FilesWant)
const readSave = Schema.decodeUnknownEffect(FileSave)
const FRESH = { headers: { "cache-control": "private, no-store" } }
const not = (message: string, status = 409) => Effect.fail(new Answered({ status, message }))

/** The machine's answer, or why there is none. */
const told = (asked: LandAnswer<FilesTold>, saving = false) => {
	switch (asked._tag) {
		case "Offline": {
			return not("Its machine is not connected right now. Run the kira connector there first.")
		}
		case "Outdated": {
			return not(
				`Update the connector on that machine to ${saving ? "change" : "read"} a session's files.`,
			)
		}
		case "Unanswered": {
			return not(
				saving
					? "Its machine did not answer in time, and the file may be saved all the same. Save again to see."
					: "Its machine did not answer in time. Try again in a moment.",
			)
		}
		case "Answered": {
			return asked.outcome._tag === "Not" ? not(asked.outcome.why) : Effect.succeed(asked.outcome)
		}
	}
}

export const makeSessionFiles = <R>(needs: {
	/** the session's machine, once it is the caller's own session on their own machine */
	readonly machineOf: (
		session: string,
	) => Effect.Effect<{ readonly machine: string; readonly over: boolean }, Answered, R>
	readonly ask: (
		machine: string,
		session: string,
		want: FilesWant,
	) => Effect.Effect<LandAnswer<FilesTold>>
	/** has a machine look at its sessions now */
	readonly poke: (machine: string) => Effect.Effect<void>
}) => {
	const answers = (session: string, which: string | undefined) =>
		Effect.gen(function* () {
			const { machine } = yield* needs.machineOf(session)
			const { url } = yield* HttpServerRequest
			const asked = new URL(url, "http://kira").searchParams
			const want = yield* Effect.mapError(
				readWant(
					which === "/search"
						? { _tag: "Find", query: asked.get("query") }
						: which === "/content"
							? { _tag: "File", path: asked.get("path") }
							: { _tag: "Folder", path: asked.get("path") ?? "/", page: asked.get("page") },
				),
				() =>
					new Answered({
						status: 400,
						message:
							which === "/search"
								? "Search for one line of between 1 and 500 characters."
								: "Give the path from the top: /src/app.ts",
					}),
			)
			// one whose name says it holds a secret is not even asked for
			const outcome: Exclude<FilesTold, { readonly _tag: "Not" }> =
				want._tag === "File" && holdsSecret(want.path)
					? { _tag: "File", read: { _tag: "Hidden", path: want.path } }
					: yield* Effect.flatMap(needs.ask(machine, session, want), (asked) => told(asked))
			return HttpServerResponse.jsonUnsafe(
				outcome._tag === "Find"
					? outcome.found
					: outcome._tag === "Write"
						? outcome.saved
						: outcome.read,
				FRESH,
			)
		})
	const save = (session: string) =>
		Effect.gen(function* () {
			yield* personsPress("Only a person changes files from kira.")
			const { machine, over } = yield* needs.machineOf(session)
			if (over) {
				return yield* not("This session has ended, so its files are changed on its machine.")
			}
			const request = yield* HttpServerRequest
			const change = yield* Effect.mapError(
				Effect.flatMap(request.json, readSave),
				() =>
					new Answered({
						status: 400,
						message:
							"Give the file, its text of up to 200 KB, and the version it was changed from.",
					}),
			)
			if (holdsSecret(change.path)) {
				return yield* not(SECRET_HIDDEN)
			}
			const outcome = yield* told(
				yield* needs.ask(machine, session, { _tag: "Write", ...change }),
				true,
			)
			if (outcome._tag !== "Write") {
				return yield* not("Its machine answered something else. Try again.")
			}
			if (outcome.saved._tag === "Saved") {
				// what the session changed is read again, and shown
				yield* needs.poke(machine)
			}
			return HttpServerResponse.jsonUnsafe(outcome.saved, FRESH)
		})

	/** The session a path is about and what answers it, or nothing when the path is not one of these. */
	return (path: string, method: string) => {
		const [, session, which] = ROUTE.exec(path) ?? []
		if (session === undefined) {
			return undefined
		}
		return method === "GET"
			? {
					session,
					answers: answers(session, which).pipe(
						Effect.catchTag("Answered", (refused) => {
							const error = codeRefusal(refused)
							return error === undefined
								? Effect.die(refused)
								: Effect.succeed(
										HttpServerResponse.jsonUnsafe(error, { ...FRESH, status: refused.status }),
									)
						}),
					),
				}
			: method === "POST" && which === "/content"
				? { session, answers: save(session) }
				: undefined
	}
}
