import type { Board } from "@kira/board/Board"
import { lineNumberOf } from "@kira/board/PullComments"
import type { PullVerdict } from "@kira/board/PullComments"
import type { PullListed } from "@kira/board/PullRequests"
import { PullApi } from "@kira/wire/PullApi"
import type { MergeAsked, PullRead, ReplyAsked, ReviewAsked } from "@kira/wire/PullApi"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import { HttpApiBuilder } from "effect/http-api"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServer from "effect/http/HttpServer"
import * as Layer from "effect/Layer"
import type * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { Answered, askBoard } from "./Answered.ts"
import { memberCalling } from "./Callers.ts"
import { declared, unkeptAnswer } from "./CodeDeclared.ts"
import { getWith, sendAs } from "./GitHubApi.ts"
import { answeredWith } from "./GitHubHook.ts"
import type { GitHubPeople } from "./GitHubPeople.ts"
import type { SourceError } from "./ImportJob.ts"
import { fileOfPull, filesOfPull } from "./PullFiles.ts"
import { pullFromHost, wholePull } from "./PullFromHost.ts"
import type { ReadToken } from "./PullFromHost.ts"
import { mayMerge, personsPress } from "./PullMerging.ts"
import { orNotOurs } from "./RouteCalls.ts"

/**
 * A pull request's own page, over the code host:
 *
 *   GET  /api/pulls/:owner/:name/:number          its description, its files, and how it stands now
 *   GET  /api/pulls/:owner/:name/:number/now      how it stands now alone
 *   GET  /api/pulls/:owner/:name/:number/file     one file's text before and after
 *   POST /api/pulls/:owner/:name/:number/review   approves it, asks for changes, or comments
 *   POST /api/pulls/:owner/:name/:number/reply    answers a comment on a line
 *   POST /api/pulls/:owner/:name/:number/merge    merges it
 *
 * Only a pull request kira was told of is read: one on a project's repository. What is read goes by
 * the workspace's app; what is written goes by the member's own sign-in to GitHub, at their own press,
 * never an app's or a bot's, and never as the workspace. The code host's own rules hold for them there.
 */

/** Which one, as a page's address names it. */
interface OfPull {
	readonly owner: string
	readonly name: string
	readonly number: number
}

const SIGN_IN = "Sign in to GitHub as yourself first, in Settings under GitHub."
const MOVED =
	"Somebody pushed to it since you opened this page, so your review was not sent. Read what changed, then send it again."

/** What each verdict is called where a review is sent. */
const EVENTS = {
	approved: "APPROVE",
	changes_requested: "REQUEST_CHANGES",
	commented: "COMMENT",
} as const satisfies Record<PullVerdict, string>

const unread = ({ why }: SourceError) => new Answered({ status: 502, message: why })

/** What one asked for by its number answers: which comment heads its thread. */
const Threaded = Schema.Struct({
	id: Schema.Int,
	in_reply_to_id: Schema.optional(Schema.NullOr(Schema.Int)),
})

export const makePullRoutes = (
	board: Pick<Board, "bots" | "pullComments" | "pullRequests">,
	people: Pick<GitHubPeople, "tokenOf">,
	/** the workspace's app's: to read a repository's pull requests with */
	tokenFor: ReadToken,
	/** and a file in it. Asked for apart, so an app without this right still shows the rest of the page */
	contentsFor: ReadToken,
) => {
	const member = memberCalling(board)
	const keptOf = ({ owner, name, number }: OfPull) =>
		Effect.gen(function* () {
			const kept = yield* askBoard(() => board.pullRequests.one(`${owner}/${name}#${number}`))
			return kept ?? (yield* new Answered({ status: 404, message: "No such pull request" }))
		})
	/** The pull request, for a member who looks. */
	const looked = (of: OfPull) =>
		Effect.map(Effect.andThen(member, keptOf(of)), ({ pullRequest }) => pullRequest)
	const nowOf = ({ repo, number }: PullListed["pullRequest"]) =>
		Effect.mapError(pullFromHost(repo, number, tokenFor), unread)

	const read = (of: OfPull) =>
		Effect.gen(function* () {
			const { repo, number } = yield* looked(of)
			const { now, body, files } = yield* Effect.mapError(wholePull(repo, number, tokenFor), unread)
			const work = yield* Effect.mapError(filesOfPull(tokenFor, repo, number, files), unread)
			return { now, body, work } satisfies PullRead
		})

	/** The caller's own token, for what they pressed themselves, and the pull request it is for. */
	const pressed = (of: OfPull, refusal: string) =>
		Effect.gen(function* () {
			yield* personsPress(refusal)
			const actor = yield* member
			const kept = yield* keptOf(of)
			const token = yield* Effect.mapError(people.tokenOf(actor.by), unread)
			if (token === undefined) {
				return yield* new Answered({ status: 409, message: SIGN_IN })
			}
			return { kept, token }
		})

	/** Sent once, as them. What GitHub refuses is said in its words; no answer is not a refusal. */
	const sent = (
		token: Redacted.Redacted,
		method: "POST" | "PUT",
		path: string,
		body: Schema.Json,
	) =>
		Effect.gen(function* () {
			const answer = yield* Effect.mapError(
				sendAs(token)(method, path, body),
				({ why }) =>
					new Answered({
						status: 502,
						message: `${why} It may have been taken all the same: look on GitHub before you press again.`,
					}),
			)
			if (answer._tag === "Refused") {
				return yield* new Answered({
					status: 409,
					message:
						answer.status === 401
							? "GitHub no longer takes your sign-in. Sign in again in Settings under GitHub."
							: `GitHub refused it: ${answer.why}`,
				})
			}
			return answer.body
		})

	/** What they wrote shows at once: the delivery that tells of it adds nothing. */
	const heard = (
		kind: "review" | "line",
		answer: Schema.Json,
		{ pullRequest: { repo, number }, author }: PullListed,
		verdict: PullVerdict | null,
	) =>
		Effect.gen(function* () {
			const seen = answeredWith(kind, answer, { repo, number, author }, verdict)
			const at = yield* Clock.currentTimeMillis
			if (seen !== undefined) {
				yield* askBoard(() => board.pullComments.heard(seen, at))
			}
		})

	const review = (of: OfPull, { verdict, body, head }: ReviewAsked) =>
		Effect.gen(function* () {
			const { kept, token } = yield* pressed(of, "Only a person reviews from kira.")
			if (verdict !== "approved" && body.trim() === "") {
				return yield* new Answered({ status: 400, message: "Say what you think of it first." })
			}
			const { repo, number } = kept.pullRequest
			const now = yield* nowOf(kept.pullRequest)
			if (now.head !== head) {
				return yield* new Answered({ status: 409, message: MOVED })
			}
			const answer = yield* sent(token, "POST", `/repos/${repo}/pulls/${number}/reviews`, {
				commit_id: head,
				event: EVENTS[verdict],
				body,
			})
			yield* heard("review", answer, kept, verdict)
		})

	const reply = (of: OfPull, { to, body }: ReplyAsked) =>
		Effect.gen(function* () {
			const { kept, token } = yield* pressed(of, "Only a person replies from kira.")
			if (body.trim() === "") {
				return yield* new Answered({ status: 400, message: "Write your reply first." })
			}
			const { id, repo, number } = kept.pullRequest
			const comments = yield* askBoard(() => board.pullComments.on(id))
			const comment = comments.find((each) => each.id === to)
			const line = comment === undefined ? null : lineNumberOf(comment)
			if (line === null) {
				return yield* new Answered({ status: 404, message: "No such comment on a line" })
			}
			// GitHub takes a reply only to the first of a thread
			const { id: itself, in_reply_to_id: first } = yield* Effect.mapError(
				Effect.flatMap(
					getWith(token)(`/repos/${repo}/pulls/comments/${line}`),
					Schema.decodeUnknownEffect(Threaded),
				),
				() =>
					new Answered({
						status: 502,
						message: "That comment can't be read on GitHub now, so your reply was not sent.",
					}),
			)
			const answer = yield* sent(
				token,
				"POST",
				`/repos/${repo}/pulls/${number}/comments/${first ?? itself}/replies`,
				{ body },
			)
			yield* heard("line", answer, kept, null)
		})

	/** Read again first, so one that moved, or whose checks stopped passing, is refused here already. */
	const merge = (of: OfPull, { head, anyway }: MergeAsked) =>
		Effect.gen(function* () {
			const { kept, token } = yield* pressed(of, "Only a person merges from kira.")
			yield* mayMerge(yield* nowOf(kept.pullRequest), { head, anyway })
			const { repo, number } = kept.pullRequest
			const method = yield* askBoard(() => board.pullRequests.mergedBy(repo))
			// with the commit, so GitHub refuses one that moved since it was read
			yield* sent(token, "PUT", `/repos/${repo}/pulls/${number}/merge`, {
				sha: head,
				merge_method: method,
			})
		})

	const group = HttpApiBuilder.group(PullApi, "pull", (handlers) =>
		handlers
			.handle("read", ({ params }) =>
				Effect.andThen(unkeptAnswer, declared(read(params), "pulls: reading one failed")),
			)
			.handle("now", ({ params }) =>
				Effect.andThen(
					unkeptAnswer,
					declared(Effect.flatMap(looked(params), nowOf), "pulls: reading how one stands failed"),
				),
			)
			.handle("file", ({ params, query }) =>
				Effect.andThen(
					unkeptAnswer,
					declared(
						Effect.flatMap(looked(params), ({ repo, number }) =>
							Effect.mapError(fileOfPull(tokenFor, contentsFor, repo, number, query), unread),
						),
						"pulls: reading a file failed",
					),
				),
			)
			.handle("review", ({ params, payload }) =>
				declared(review(params, payload), "pulls: sending a review failed"),
			)
			.handle("reply", ({ params, payload }) =>
				declared(reply(params, payload), "pulls: sending a reply failed"),
			)
			.handle("merge", ({ params, payload }) =>
				declared(merge(params, payload), "pulls: merging one failed"),
			),
	)
	const routes = HttpApiBuilder.layer(PullApi).pipe(
		Layer.provide(group),
		Layer.provide(HttpServer.layerServices),
	)
	return Effect.map(HttpRouter.toHttpEffect(routes), orNotOurs)
}
