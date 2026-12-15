import type { Board } from "@kira/board/Board"
import { HookEvent } from "@kira/board/HookEvents"
import { GITHUB_HOOK_MOST } from "@kira/board/HookSecret"
import type { PullCommentSeen, PullVerdict, PullWriter } from "@kira/board/PullComments"
import { GITHUB_HOOK_PATH } from "@kira/board/ScreensDoor"
import * as Clock from "effect/Clock"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { answer, headerOf, readDelivery, signedBy } from "./SignedDoor.ts"

/**
 * Where the code host says what happened to a pull request:
 *
 *   POST /api/code/github     a GitHub webhook delivery, signed with the workspace's secret
 *
 * Nothing listens until whoever runs the workspace sets GITHUB_WEBHOOK_SECRET
 * and adds the webhook to the repository: until then it is not found. A
 * delivery is checked against its signature over its bytes as they came,
 * before anything in it is read; only pull requests, what is written on them, and check runs are read. It comes
 * through the signed door every outside sender uses; GitHub's id for each delivery is kept thirty
 * days, so a replay does nothing again.
 */
export { GITHUB_HOOK_PATH }

/** The most a delivery may weigh: the door turns away a heavier one before it gets here. */
export const HOOK_BODY_MOST = GITHUB_HOOK_MOST

/** The workspace's webhook secret, when it was given one. */
export const hookSecret = Effect.map(
	Config.option(Config.Redacted("GITHUB_WEBHOOK_SECRET")),
	Option.filter((value) => Redacted.value(value).trim() !== ""),
)

/** The parts of a pull_request delivery Kira reads. */
const Delivery = Schema.Struct({
	/** what happened to it: opened, edited, ready_for_review, closed and the like */
	action: Schema.optional(Schema.String),
	pull_request: Schema.Struct({
		number: Schema.Int,
		title: Schema.String,
		html_url: Schema.String,
		state: Schema.String,
		merged: Schema.optional(Schema.NullOr(Schema.Boolean)),
		body: Schema.optional(Schema.NullOr(Schema.String)),
		head: Schema.Struct({
			ref: Schema.String,
			sha: Schema.optional(Schema.String),
			/** where its head is: null once that repository was deleted, as a fork's can be */
			repo: Schema.optional(Schema.NullOr(Schema.Struct({ full_name: Schema.String }))),
		}),
	}),
	repository: Schema.Struct({ full_name: Schema.String }),
})
const decodeDelivery = Schema.decodeUnknownOption(Schema.fromJsonString(Delivery))

/** The parts of a check_run delivery Kira reads. */
const CheckDelivery = Schema.Struct({
	check_run: Schema.Struct({
		name: Schema.String,
		head_sha: Schema.String,
		status: Schema.String,
		conclusion: Schema.optional(Schema.NullOr(Schema.String)),
		html_url: Schema.optional(Schema.NullOr(Schema.String)),
	}),
	repository: Schema.Struct({ full_name: Schema.String }),
})
const decodeCheck = Schema.decodeUnknownOption(Schema.fromJsonString(CheckDelivery))

/** Who wrote it, as the host says: `type` is "Bot" for an app. */
const Writer = Schema.Struct({
	login: Schema.String,
	type: Schema.optional(Schema.String),
})
/** The parts of a comment's delivery Kira reads, on a line of the change or on the pull request. */
const Comment = Schema.Struct({
	id: Schema.Int,
	user: Schema.NullOr(Writer),
	body: Schema.optional(Schema.NullOr(Schema.String)),
	html_url: Schema.optional(Schema.NullOr(Schema.String)),
	author_association: Schema.optional(Schema.String),
	path: Schema.optional(Schema.NullOr(Schema.String)),
	/** null once the line it was on changed */
	line: Schema.optional(Schema.NullOr(Schema.Int)),
})
const Repository = Schema.Struct({ full_name: Schema.String })
/** Which repository any delivery is of. */
const decodeFrom = Schema.decodeUnknownOption(
	Schema.fromJsonString(Schema.Struct({ repository: Repository })),
)
/** The parts of a ping Kira reads: one for a whole organization names no repository, and says nothing here. */
const decodePing = Schema.decodeUnknownOption(
	Schema.fromJsonString(
		Schema.Struct({
			hook: Schema.Struct({ events: Schema.Array(Schema.String) }),
			repository: Repository,
		}),
	),
)
const Opened = Schema.Struct({ number: Schema.Int, user: Schema.optional(Schema.NullOr(Writer)) })
const decodeReview = Schema.decodeUnknownOption(
	Schema.fromJsonString(
		Schema.Struct({
			action: Schema.String,
			review: Schema.Struct({
				...Comment.fields,
				state: Schema.String,
			}),
			pull_request: Opened,
			repository: Repository,
		}),
	),
)
const decodeLineComment = Schema.decodeUnknownOption(
	Schema.fromJsonString(
		Schema.Struct({
			action: Schema.String,
			comment: Comment,
			pull_request: Opened,
			repository: Repository,
		}),
	),
)
const decodeComment = Schema.decodeUnknownOption(
	Schema.fromJsonString(
		Schema.Struct({
			action: Schema.String,
			comment: Comment,
			issue: Schema.Struct({
				...Opened.fields,
				/** there only when the issue is a pull request */
				pull_request: Schema.optional(Schema.Unknown),
			}),
			repository: Repository,
		}),
	),
)

const MEMBERS: ReadonlySet<string> = new Set(["OWNER", "MEMBER", "COLLABORATOR"])

const writerOf = (comment: typeof Comment.Type, opened: typeof Opened.Type): PullWriter => {
	const login = comment.user?.login.toLowerCase()
	if (login !== undefined && login === opened.user?.login.toLowerCase()) {
		return "author"
	}
	return comment.user?.type === "Bot" || login?.endsWith("[bot]") === true
		? "bot"
		: MEMBERS.has(comment.author_association ?? "")
			? "member"
			: "other"
}

/** What was done, in the host's words for each of the three; anything else is not read. */
const DID: ReadonlyMap<string, PullCommentSeen["did"]> = new Map([
	["created", "written"],
	["submitted", "written"],
	["edited", "edited"],
	["deleted", "taken_back"],
	["dismissed", "taken_back"],
])
const VERDICTS: ReadonlyMap<string, PullVerdict> = new Map([
	["approved", "approved"],
	["changes_requested", "changes_requested"],
	["commented", "commented"],
])

/** The events that tell of something written on a pull request. */
const WRITTEN = ["pull_request_review", "pull_request_review_comment", "issue_comment"] as const
const isWritten = Schema.is(Schema.Literals(WRITTEN))
const isHookEvent = Schema.is(HookEvent)

/** One comment or review, read from its delivery: none that can be read, or one Kira has no use for. */
type Written =
	| { readonly _tag: "Unread" }
	| { readonly _tag: "Unused" }
	| { readonly _tag: "Seen"; readonly seen: PullCommentSeen }

/** What was done to one, as the board is told of it; nothing for a thing done that Kira has no use for. */
const seenIn = (
	kind: string,
	action: string,
	comment: typeof Comment.Type,
	opened: typeof Opened.Type,
	repo: string,
	verdict: PullVerdict | null,
): Written => {
	const did = DID.get(action)
	return did === undefined
		? { _tag: "Unused" }
		: {
				_tag: "Seen",
				seen: {
					repo,
					number: opened.number,
					id: `${kind}:${comment.id}`,
					author: comment.user?.login ?? "ghost",
					writer: writerOf(comment, opened),
					verdict,
					body: comment.body ?? "",
					path: comment.path ?? null,
					line: comment.line ?? null,
					url: comment.html_url ?? null,
					did,
				},
			}
}

const writtenIn = (event: (typeof WRITTEN)[number], text: string): Written => {
	switch (event) {
		case "pull_request_review": {
			return Option.match(decodeReview(text), {
				onNone: (): Written => ({ _tag: "Unread" }),
				onSome: ({ action, review, pull_request, repository }) =>
					seenIn(
						"review",
						action,
						review,
						pull_request,
						repository.full_name,
						VERDICTS.get(review.state.toLowerCase()) ?? "commented",
					),
			})
		}
		case "pull_request_review_comment": {
			return Option.match(decodeLineComment(text), {
				onNone: (): Written => ({ _tag: "Unread" }),
				onSome: ({ action, comment, pull_request, repository }) =>
					seenIn("line", action, comment, pull_request, repository.full_name, null),
			})
		}
		case "issue_comment": {
			return Option.match(decodeComment(text), {
				onNone: (): Written => ({ _tag: "Unread" }),
				onSome: ({ action, comment, issue, repository }): Written =>
					issue.pull_request === undefined
						? { _tag: "Unused" }
						: seenIn("comment", action, comment, issue, repository.full_name, null),
			})
		}
	}
}

export { signedBy }

export const makeGitHubHook = (
	board: Board,
	secret: Option.Option<Redacted.Redacted>,
	told: Effect.Effect<void> = Effect.void,
) => {
	return Effect.gen(function* () {
		// nobody set a secret, or set a blank one: nothing listens here
		if (Option.isNone(secret) || Redacted.value(secret.value).trim() === "") {
			return answer(404, "Not Found")
		}
		const read = yield* readDelivery(HOOK_BODY_MOST)
		if ("refused" in read) {
			return read.refused
		}
		const { body, request } = read
		const header = (name: string) => headerOf(request, name)
		const signature = header("x-hub-signature-256")
		if (
			signature === undefined ||
			!(yield* signedBy(Redacted.value(secret.value), body, signature))
		) {
			yield* Effect.logWarning("Code: a GitHub delivery with no good signature was dropped")
			return answer(401, "Bad signature")
		}
		// signed: only now is anything in it read
		const event = header("x-github-event")
		const delivery = header("x-github-delivery")
		const before = delivery !== undefined && board.deliveries.taken("github", delivery)
		if (event === "ping") {
			// sent as the webhook is made, with its events. One sent again tells of them as they were then
			const made = before ? Option.none() : decodePing(new TextDecoder().decode(body))
			if (Option.isSome(made)) {
				board.hookEvents.listed(made.value.repository.full_name, made.value.hook.events)
				if (delivery !== undefined) {
					board.deliveries.keep("github", delivery, yield* Clock.currentTimeMillis)
				}
				yield* told
			}
			return answer(200, "pong")
		}
		if (!isHookEvent(event)) {
			return answer(202, "Not read")
		}
		if (before) {
			return answer(202, "Taken before")
		}
		const from = decodeFrom(new TextDecoder().decode(body))
		if (Option.isSome(from)) {
			board.hookEvents.came(from.value.repository.full_name, event)
		}
		if (isWritten(event)) {
			const written = writtenIn(event, new TextDecoder().decode(body))
			if (written._tag === "Unread") {
				return answer(400, "Not a comment on a pull request")
			}
			const at = yield* Clock.currentTimeMillis
			const kept = written._tag === "Seen" && board.pullComments.heard(written.seen, at)
			if (delivery !== undefined) {
				board.deliveries.keep("github", delivery, at)
			}
			yield* told
			return HttpServerResponse.jsonUnsafe({ kept }, { status: 202 })
		}
		if (event === "check_run") {
			const check = decodeCheck(new TextDecoder().decode(body))
			if (Option.isNone(check)) {
				return answer(400, "Not a check run")
			}
			const run = check.value.check_run
			const kept = board.pullRequests.checked(
				{
					repo: check.value.repository.full_name,
					sha: run.head_sha,
					name: run.name,
					status: run.status,
					conclusion: run.conclusion ?? null,
					url: run.html_url ?? null,
				},
				yield* Clock.currentTimeMillis,
			)
			if (delivery !== undefined) {
				board.deliveries.keep("github", delivery, yield* Clock.currentTimeMillis)
			}
			yield* told
			return HttpServerResponse.jsonUnsafe({ kept }, { status: 202 })
		}
		const parsed = decodeDelivery(new TextDecoder().decode(body))
		if (Option.isNone(parsed)) {
			return answer(400, "Not a pull request")
		}
		const pull = parsed.value.pull_request
		const at = yield* Clock.currentTimeMillis
		const moved = board.pullRequests.seen(
			{
				repo: parsed.value.repository.full_name,
				number: pull.number,
				title: pull.title,
				url: pull.html_url,
				state: pull.merged === true ? "merged" : pull.state === "closed" ? "closed" : "open",
				body: pull.body ?? "",
				branch: pull.head.ref,
				...(pull.head.sha === undefined ? {} : { head: pull.head.sha }),
				// its head in another repository, or in one that is gone, is someone else's code; the
				// host not saying where is not saying it is the same
				...(pull.head.repo === undefined
					? {}
					: {
							fork:
								pull.head.repo === null ||
								pull.head.repo.full_name.toLowerCase() !==
									parsed.value.repository.full_name.toLowerCase(),
						}),
				ready: parsed.value.action === "ready_for_review",
			},
			at,
		)
		if (delivery !== undefined) {
			board.deliveries.keep("github", delivery, at)
		}
		yield* told
		return HttpServerResponse.jsonUnsafe({ moved: moved.length }, { status: 202 })
	})
}
