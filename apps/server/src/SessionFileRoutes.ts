import { FilesWant, holdsSecret } from "@kira/board/MachineWords"
import type { FilesTold } from "@kira/board/MachineWords"
import * as Effect from "effect/Effect"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Schema from "effect/Schema"
import { Answered } from "./Answered.ts"
import type { LandAnswer } from "./Relay.ts"

/**
 * The files in the worktree of a session on a person's machine, for its owner alone, read from the
 * machine now and kept by nobody. A hosted session's are read at the same addresses, from what the
 * agent service saved (SavedFiles.ts), and answered alike:
 *
 *   GET /api/code/sessions/:id/files?path=&page=    → FolderRead
 *   GET /api/code/sessions/:id/files/content?path=  → FileRead
 *   GET /api/code/sessions/:id/files/search?query=  → FilesFound
 */
const ROUTE = /^\/api\/code\/sessions\/([0-9a-z_]{1,64})\/files(\/content|\/search)?$/u

const readWant = Schema.decodeUnknownEffect(FilesWant)
const not = (message: string, status = 409) => Effect.fail(new Answered({ status, message }))

/** The machine's answer, or why there is none. */
const told = (asked: LandAnswer<FilesTold>) => {
	switch (asked._tag) {
		case "Offline": {
			return not("Its machine is not connected right now. Run the kira connector there first.")
		}
		case "Outdated": {
			return not("Update the connector on that machine to read a session's files.")
		}
		case "Unanswered": {
			return not("Its machine did not answer in time. Try again in a moment.")
		}
		case "Answered": {
			return asked.outcome._tag === "Not" ? not(asked.outcome.why) : Effect.succeed(asked.outcome)
		}
	}
}

export const makeSessionFiles = <R>(needs: {
	/** the session's machine, once it is the caller's own session on their own machine */
	readonly machineOf: (session: string) => Effect.Effect<string, Answered, R>
	readonly ask: (
		machine: string,
		session: string,
		want: FilesWant,
	) => Effect.Effect<LandAnswer<FilesTold>>
}) => {
	const answers = (session: string, which: string | undefined) =>
		Effect.gen(function* () {
			const machine = yield* needs.machineOf(session)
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
					: yield* Effect.flatMap(needs.ask(machine, session, want), told)
			return HttpServerResponse.jsonUnsafe(outcome._tag === "Find" ? outcome.found : outcome.read, {
				headers: { "cache-control": "private, no-store" },
			})
		})

	/** The session a path is about and what answers it, or nothing when the path is not one of these. */
	return (path: string, method: string) => {
		const [, session, which] = ROUTE.exec(path) ?? []
		return session === undefined || method !== "GET"
			? undefined
			: { session, answers: answers(session, which) }
	}
}
