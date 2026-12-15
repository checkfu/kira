import type { Board } from "@kira/board/Board"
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
 * before anything in it is read; only pull_request and check_run events are read at all. It comes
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
		head: Schema.Struct({ ref: Schema.String, sha: Schema.optional(Schema.String) }),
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
		if (event === "ping") {
			return answer(200, "pong")
		}
		if (event !== "pull_request" && event !== "check_run") {
			return answer(202, "Not read")
		}
		const delivery = header("x-github-delivery")
		if (delivery !== undefined && board.deliveries.taken("github", delivery)) {
			return answer(202, "Taken before")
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
