import type { Board } from "@kira/board/Board"
import type { CodeSession } from "@kira/board/CodeSessions"
import { AGENT_HEADER } from "@kira/board/Handlers"
import {
	checksSentence,
	doubtOf,
	notLater,
	STANDARD_MERGE,
	unmergeable,
} from "@kira/board/PullMerge"
import type { MergeMethod, PullNow } from "@kira/board/PullMerge"
import { MergeAsked } from "@kira/wire/PullApi"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { Answered, askBoard } from "./Answered.ts"
import { pullFromHost } from "./PullFromHost.ts"

// What must hold before a session's pull request is merged from kira, wherever the session runs: its
// owner pressed, at the commit the code host still says is its head, and its checks stand no worse
// than they said yes to. Who runs the merge is each route's: the agent on the host, or the
// connector on a person's machine.

/** What kira says when somebody pushed between the question and the press. */
const PULL_MOVED =
	"Somebody pushed to it since you looked, so it was not merged. Press Merge to see it as it is now."

const MergeRequest = Schema.Struct({
	pull: Schema.String.check(Schema.isMaxLength(300)),
	...MergeAsked.fields,
	anyway: Schema.optional(MergeAsked.fields.anyway),
})

/** A person's press alone: no app's sign-in, whoever's it is. */
export const personsPress = (message: string) =>
	Effect.flatMap(HttpServerRequest, (request) =>
		Option.isSome(Headers.get(request.headers, AGENT_HEADER))
			? Effect.fail(new Answered({ status: 403, message }))
			: Effect.void,
	)

/** Refuses a merge of a pull request, read just now, that is not what the person said yes to. */
export const mayMerge = (
	now: PullNow,
	yes: Omit<typeof MergeRequest.Type, "pull">,
	method: MergeMethod,
) =>
	Effect.gen(function* () {
		const nothing = unmergeable(now)
		if (nothing !== null) {
			return yield* new Answered({ status: 409, message: `${nothing} There is nothing to merge.` })
		}
		if (now.head !== yes.head) {
			return yield* new Answered({ status: 409, message: PULL_MOVED })
		}
		if (
			(yes.into !== undefined && now.into !== yes.into) ||
			(yes.method !== undefined && method !== yes.method)
		) {
			return yield* new Answered({
				status: 409,
				message: "The destination branch or merge method changed. Press Merge to review it again.",
			})
		}
		if (yes.later === true) {
			const not = now.checks === "running" ? notLater(now) : "Press Merge to see it as it is now."
			return not === null
				? undefined
				: yield* new Answered({
						status: 409,
						message: `${checksSentence(now.checks)} ${not}`,
					})
		}
		const doubt = doubtOf(now)
		if (doubt !== null && yes.anyway !== doubt) {
			return yield* new Answered({
				status: 409,
				message: `${checksSentence(now.checks)} It was not merged.`,
			})
		}
	})

/** What is needed of the session, however its route found that the caller owns it. */
type Mine = Pick<CodeSession, "id" | "project">

export const makePullMerging = (
	board: Board,
	/** a pull request as the code host says it stands now */
	readPull: typeof pullFromHost = pullFromHost,
) => {
	/** A pull request of this session, read from the code host now: never as kira kept it. */
	const pullNow = (session: string, pull: string) =>
		Effect.gen(function* () {
			const kept = yield* askBoard(() => board.pullRequests.ofTheSession(pull, session))
			if (kept === undefined) {
				return yield* new Answered({ status: 404, message: "No such pull request" })
			}
			return yield* Effect.mapError(
				readPull(kept.repo, kept.number),
				(failed) =>
					new Answered({ status: 502, message: `${failed.why} It can't be merged from here.` }),
			)
		})
	return {
		/** The pull request `?pull=` names, as it stands now. `mine` is the session, once its owner asked. */
		look: <E, R>(mine: Effect.Effect<Mine, E, R>) =>
			Effect.gen(function* () {
				const request = yield* HttpServerRequest
				const session = yield* mine
				const pull = new URL(request.url, "http://kira").searchParams.get("pull") ?? ""
				return yield* pullNow(session.id, pull)
			}),
		/**
		 * What its owner asked to merge, once all that must hold does. Read again first, so one that
		 * moved, or whose checks stopped passing, is refused here already.
		 */
		asked: <S extends Mine, E, R>(mine: Effect.Effect<S, E, R>) =>
			Effect.gen(function* () {
				yield* personsPress("Only a person merges from kira.")
				const request = yield* HttpServerRequest
				const { pull, ...yes } = yield* Effect.mapError(
					Effect.flatMap(request.json, Schema.decodeUnknownEffect(MergeRequest)),
					() => new Answered({ status: 400, message: "Say which pull request to merge" }),
				)
				const session = yield* mine
				const now = yield* pullNow(session.id, pull)
				const picked = yield* askBoard(() =>
					session.project === null ? undefined : board.projects.get(session.project)?.merge_method,
				)
				const method = picked ?? STANDARD_MERGE
				yield* mayMerge(now, yes, method)
				return { session, now, method, later: yes.later === true }
			}),
	}
}
