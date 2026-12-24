import type { Board } from "@kira/board/Board"
import { HookEvent } from "@kira/board/HookEvents"
import { GITHUB_HOOK_MOST } from "@kira/board/HookSecret"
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

/** The least a webhook secret may hold: a shorter one falls to a guess of one delivery's words and signature. */
const HOOK_SECRET_LEAST = 24

/** The workspace's webhook secret, when it was given one. A set but shorter one stops the
 * workspace: every delivery's words are checked against it, and one a guess can meet is worse
 * than none, which says so where the webhook is set up. */
export const hookSecret = Effect.flatMap(
	Config.option(Config.Redacted("GITHUB_WEBHOOK_SECRET")),
	(kept) => {
		const words = Option.map(kept, (value) => Redacted.value(value).trim())
		if (Option.isSome(words) && words.value !== "" && words.value.length < HOOK_SECRET_LEAST) {
			return Effect.die(
				new Error(
					`GITHUB_WEBHOOK_SECRET is shorter than ${HOOK_SECRET_LEAST} characters: set a longer one, or none, which listens for nothing.`,
				),
			)
		}
		return Effect.succeed(Option.filter(kept, (value) => Redacted.value(value).trim() !== ""))
	},
)

/** The parts of a pull_request delivery kira reads. */
const Delivery = Schema.Struct({
	/** what happened to it: opened, edited, ready_for_review, closed and the like */
	action: Schema.optional(Schema.String),
	pull_request: Schema.Struct({
		number: Schema.Int,
		title: Schema.String,
		html_url: Schema.String,
		state: Schema.String,
		merged: Schema.optional(Schema.NullOr(Schema.Boolean)),
		/** when it last changed, by the host's clock: what tells a delivery that comes late */
		updated_at: Schema.optional(Schema.NullOr(Schema.String)),
		body: Schema.optional(Schema.NullOr(Schema.String)),
		/** who opened it: null once their account is gone */
		user: Schema.optional(Schema.NullOr(Schema.Struct({ login: Schema.String }))),
		head: Schema.Struct({
			ref: Schema.String,
			sha: Schema.optional(Schema.String),
			/** where its head is: null once that repository was deleted, as a fork's can be */
			repo: Schema.optional(Schema.NullOr(Schema.Struct({ full_name: Schema.String }))),
		}),
	}),
	repository: Schema.Struct({ full_name: Schema.String }),
})
/** The host's time as the board takes it: a time that can't be read is no time, never a wrong one. */
const toldAt = (said: string | null | undefined): { readonly told?: number } => {
	const at = Date.parse(said ?? "")
	return Number.isFinite(at) ? { told: at } : {}
}
const decodeDelivery = Schema.decodeUnknownOption(Schema.fromJsonString(Delivery))

/** The parts of a check_run delivery kira reads. */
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

const Repository = Schema.Struct({ full_name: Schema.String })
/** Which repository any delivery is of. */
const decodeFrom = Schema.decodeUnknownOption(
	Schema.fromJsonString(Schema.Struct({ repository: Repository })),
)
/** The parts of a ping kira reads: one for a whole organization names no repository, and says nothing here. */
const decodePing = Schema.decodeUnknownOption(
	Schema.fromJsonString(
		Schema.Struct({
			hook: Schema.Struct({ events: Schema.Array(Schema.String) }),
			repository: Repository,
		}),
	),
)
/** The events that tell of something written on a pull request. */
const WRITTEN = ["pull_request_review", "pull_request_review_comment", "issue_comment"] as const
const isWritten = Schema.is(Schema.Literals(WRITTEN))
const isHookEvent = Schema.is(HookEvent)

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
			// what was written on a pull request goes to its session's agent no more; kira takes the
			// delivery and changes nothing
			if (delivery !== undefined) {
				board.deliveries.keep("github", delivery, yield* Clock.currentTimeMillis)
			}
			return answer(200, "Read")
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
				...(pull.user === undefined || pull.user === null ? {} : { author: pull.user.login }),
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
				...toldAt(pull.updated_at),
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
