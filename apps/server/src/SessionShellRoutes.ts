import { ShellId } from "@kira/board/MachineWords"
import type { ShellsTold, ShellsWant } from "@kira/board/MachineWords"
import * as Effect from "effect/Effect"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Schema from "effect/Schema"
import { Answered } from "./Answered.ts"
import { personsPress } from "./PullMerging.ts"
import type { LandAnswer } from "./Relay.ts"

/**
 * The shells in the folder of a session on a person's machine, for its owner alone: a shell is that
 * whole computer, so no teammate, bot, key or app signed in as its owner is let near one, not even to
 * list them. The machine keeps them and says which there are; nothing of them is kept here.
 *
 *   GET    /api/code/sessions/:id/shells            → ShellsTold
 *   POST   /api/code/sessions/:id/shells  { shell } → ShellsTold, with one of that id open
 *   DELETE /api/code/sessions/:id/shells/:shell     → ShellsTold, with it closed
 *
 * What one shows goes over a line of its own: /api/code/sessions/:id/shells/:shell/line (KiraServer.ts).
 */
const ROUTE = /^\/api\/code\/sessions\/([0-9a-z_]{1,64})\/shells(?:\/(shell_[0-9a-z]{16,40}))?$/u

const readOpen = Schema.decodeUnknownEffect(Schema.Struct({ shell: ShellId }))
const not = (message: string, status = 409) => Effect.fail(new Answered({ status, message }))

/** Said to a call that is not its owner's own press on a page. */
export const PERSONS_SHELL = "Only a person opens a terminal, on their own page of kira."

/** The machine's answer, or why there is none. */
const told = (asked: LandAnswer<ShellsTold>) => {
	switch (asked._tag) {
		case "Offline": {
			return not("Its machine is not connected right now. Run the kira connector there first.")
		}
		case "Outdated": {
			return not("Update the connector on that machine to use a terminal here.")
		}
		case "Unanswered": {
			return not("Its machine did not answer in time. Try again in a moment.")
		}
		case "Answered": {
			return asked.outcome._tag === "Not" ? not(asked.outcome.why) : Effect.succeed(asked.outcome)
		}
	}
}

export const makeSessionShells = <R>(needs: {
	/** the session's machine, once it is the caller's own session on their own machine */
	readonly machineOf: (
		session: string,
	) => Effect.Effect<{ readonly machine: string; readonly over: boolean }, Answered, R>
	readonly ask: (
		machine: string,
		session: string,
		want: ShellsWant,
	) => Effect.Effect<LandAnswer<ShellsTold>>
}) => {
	const answers = <E, R2>(session: string, wanted: Effect.Effect<ShellsWant, E, R2>) =>
		Effect.gen(function* () {
			yield* personsPress(PERSONS_SHELL)
			const { machine, over } = yield* needs.machineOf(session)
			if (over) {
				return yield* not("This session has ended, and its terminals with it.")
			}
			const want = yield* wanted
			return HttpServerResponse.jsonUnsafe(yield* told(yield* needs.ask(machine, session, want)), {
				headers: { "cache-control": "private, no-store" },
			})
		})
	const opening = Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const { shell } = yield* Effect.mapError(
			Effect.flatMap(request.json, readOpen),
			() => new Answered({ status: 400, message: "Give the terminal an id of its own." }),
		)
		return { _tag: "Open", shell } satisfies ShellsWant
	})

	/** The session a path is about and what answers it, or nothing when the path is not one of these. */
	return (path: string, method: string) => {
		const [, session, shell] = ROUTE.exec(path) ?? []
		if (session === undefined) {
			return undefined
		}
		if (shell !== undefined) {
			return method === "DELETE"
				? { session, answers: answers(session, Effect.succeed({ _tag: "Close", shell })) }
				: undefined
		}
		return method === "GET"
			? { session, answers: answers(session, Effect.succeed({ _tag: "List" })) }
			: method === "POST"
				? { session, answers: answers(session, opening) }
				: undefined
	}
}
