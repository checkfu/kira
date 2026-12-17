import { FilesName, TurnNumber } from "@kira/board/SessionTurns"
import type { NoTurn, TurnTold, TurnWant } from "@kira/board/SessionTurns"
import type { SessionWork } from "@kira/board/MachineWords"
import * as Effect from "effect/Effect"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { Answered } from "./Answered.ts"
import { personsPress } from "./PullMerging.ts"
import type { LandAnswer } from "./Relay.ts"

/**
 * The turns of a session on a person's machine, for its owner alone, read from the machine now:
 *
 *   GET  /api/code/sessions/:id/turns                  → { turns }, the last first
 *   GET  /api/code/sessions/:id/turns/:turn            → the files that turn changed
 *   GET  /api/code/sessions/:id/turns/:turn/file?path= → one of them
 *   GET  /api/code/sessions/:id/turns/:turn/back       → { work, now }: what putting the files back
 *                                                        to before it would change
 *   POST /api/code/sessions/:id/turns/:turn/back  { now } puts them back → { told }: whether its
 *                                                        agent is told, now or once it rests
 *
 * Nothing the machine answers is kept or logged.
 */
const ROUTE =
	/^\/api\/code\/sessions\/([0-9a-z_]{1,64})\/turns(?:\/([1-9]\d{0,7})(?:\/(file|back))?)?$/u

const PutBackRequest = Schema.Struct({ now: FilesName })
const turnNumber = Schema.decodeUnknownOption(TurnNumber)

const WHY: Readonly<Record<NoTurn, string>> = {
	no_worktree: "This session has no worktree on its machine now.",
	gone: "Its machine no longer keeps the files from before that turn.",
	working: "Something is still running in this session. Stop it first.",
	changed:
		"The files changed since you looked, so nothing was done. Look at what would change again.",
	in_the_way:
		"A file git ignores stands where one would go back, so nothing was done. Move it on the machine first.",
	failed: "git couldn't do that on its machine, so look at the files there.",
}

/** The most files named to the agent; the rest are counted. */
const NAMED_MOST = 20

/** What its agent is told once the files are back: typed in its owner's name, as they are shown first. */
export const putBackWords = ({ files, more }: SessionWork): string => {
	const named = files.slice(0, NAMED_MOST).map(({ path }) => path.replaceAll(/\p{Cc}/gu, "?"))
	const rest = files.length - named.length + more
	return [
		"I put the files in this worktree back to how they were before an earlier turn.",
		`These changed: ${named.join(", ")}${rest > 0 ? ` and ${rest} more` : ""}.`,
		"Commits were left as they are. Read a file again before you change it, and don't redo that work unless I ask.",
	].join(" ")
}

const not = (message: string, status = 409) => Effect.fail(new Answered({ status, message }))

/** The machine's answer, or why there is none. */
const told = (asked: LandAnswer<TurnTold>, want: TurnWant) => {
	switch (asked._tag) {
		case "Offline": {
			return not("Its machine is not connected right now. Run the kira connector there first.")
		}
		case "Outdated": {
			return not("Update the connector on that machine to see a session's turns.")
		}
		case "Unanswered": {
			return not(
				want._tag === "PutBack"
					? "Its machine did not answer in time, and the files may be back all the same. Load this page again to see."
					: "Its machine did not answer in time. Try again in a moment.",
			)
		}
		case "Answered": {
			return asked.outcome._tag === "Not"
				? not(WHY[asked.outcome.why])
				: Effect.succeed(asked.outcome)
		}
	}
}

const FRESH = { headers: { "cache-control": "private, no-store" } }

export const makeSessionTurns = <R>(needs: {
	/** the session's machine, once it is the caller's own session on their own machine */
	readonly machineOf: (session: string) => Effect.Effect<string, Answered, R>
	readonly ask: (
		machine: string,
		session: string,
		want: TurnWant,
	) => Effect.Effect<LandAnswer<TurnTold>>
	/** Tells its agent, now or once it rests. Answers whether it will be told. */
	readonly tell: (session: string, text: string) => Effect.Effect<boolean, Answered, R>
}) => {
	const asking = (session: string, want: TurnWant) =>
		Effect.gen(function* () {
			const machine = yield* needs.machineOf(session)
			return yield* told(yield* needs.ask(machine, session, want), want)
		})
	const read = (session: string, want: TurnWant) =>
		Effect.map(asking(session, want), (outcome) => {
			switch (outcome._tag) {
				case "Read": {
					return HttpServerResponse.jsonUnsafe(outcome.work, FRESH)
				}
				case "File": {
					return HttpServerResponse.jsonUnsafe(outcome.patch, FRESH)
				}
				case "List": {
					return HttpServerResponse.jsonUnsafe({ turns: outcome.turns }, FRESH)
				}
				case "Look": {
					return HttpServerResponse.jsonUnsafe({ work: outcome.work, now: outcome.now }, FRESH)
				}
				// never an answer to reading
				case "PutBack": {
					return HttpServerResponse.jsonUnsafe({}, FRESH)
				}
			}
		})
	const putBack = (session: string, turn: number) =>
		Effect.gen(function* () {
			yield* personsPress("Only a person puts files back from kira.")
			const request = yield* HttpServerRequest
			const { now } = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(PutBackRequest)),
				() => new Answered({ status: 400, message: "Say which files you were shown" }),
			)
			const done = yield* asking(session, { _tag: "PutBack", turn, now })
			const work = done._tag === "PutBack" ? done.work : { files: [], more: 0 }
			return HttpServerResponse.jsonUnsafe(
				{
					told: work.files.length > 0 && (yield* needs.tell(session, putBackWords(work))),
				},
				FRESH,
			)
		})

	/** The session a path is about and what answers it, or nothing when the path is not one of these. */
	return (path: string, method: string) => {
		const [, session, number, part] = ROUTE.exec(path) ?? []
		if (session === undefined) {
			return undefined
		}
		const turn = Option.getOrUndefined(turnNumber(Number(number)))
		const answers =
			method === "POST"
				? part === "back" && turn !== undefined
					? putBack(session, turn)
					: undefined
				: method !== "GET"
					? undefined
					: turn === undefined
						? read(session, { _tag: "List" })
						: part === undefined
							? read(session, { _tag: "Read", turn })
							: part === "back"
								? read(session, { _tag: "Look", turn })
								: Effect.flatMap(HttpServerRequest, ({ url }) => {
										const file = new URL(url, "http://kira").searchParams.get("path") ?? ""
										return file === "" || file.length > 1024
											? not("Say which file to read", 400)
											: read(session, { _tag: "File", turn, path: file })
									})
		return answers === undefined ? undefined : { session, answers }
	}
}
