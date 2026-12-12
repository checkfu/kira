import type { Board } from "@kira/board/Board"
import { GITHUB_HOOK_PATH } from "@kira/board/ScreensDoor"
import * as Clock from "effect/Clock"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"

/**
 * Where the code host says what happened to a pull request:
 *
 *   POST /api/code/github     a GitHub webhook delivery, signed with the workspace's secret
 *
 * Nothing listens until whoever runs the workspace sets GITHUB_WEBHOOK_SECRET
 * and adds the webhook to the repository: until then it is not found. A
 * delivery is checked against its signature over its bytes as they came,
 * before anything in it is read; only pull_request and check_run events are read at all.
 */
export { GITHUB_HOOK_PATH }

/** The most a delivery may weigh. */
export const HOOK_BODY_MOST = 1_000_000

/** Deliveries already taken, by GitHub's id for each: a replay soon after is answered as before. */
const REMEMBERED = 500

/** The workspace's webhook secret, when it was given one. */
export const hookSecret = Effect.map(
	Config.option(Config.Redacted("GITHUB_WEBHOOK_SECRET")),
	Option.filter((value) => Redacted.value(value).trim() !== ""),
)

/** The parts of a pull_request delivery Kira reads. */
const Delivery = Schema.Struct({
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

const answer = (status: number, words: string) => HttpServerResponse.text(words, { status })

/** Bytes from a signature's hex, or undefined for anything that is not one. */
const hexBytes = (hex: string): Uint8Array<ArrayBuffer> | undefined => {
	if (!/^[0-9a-f]{64}$/u.test(hex)) {
		return undefined
	}
	const bytes = new Uint8Array(32)
	for (let index = 0; index < 32; index += 1) {
		bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16)
	}
	return bytes
}

/**
 * Whether `signature` ("sha256=<hex>") is the secret's HMAC-SHA256 of `body`:
 * checked by Web Crypto's verify, which compares in constant time.
 */
export const signedBy = (secret: string, body: Uint8Array<ArrayBuffer>, signature: string) =>
	Effect.promise(async () => {
		const given = signature.startsWith("sha256=") ? hexBytes(signature.slice(7)) : undefined
		if (given === undefined) {
			return false
		}
		const key = await crypto.subtle.importKey(
			"raw",
			new TextEncoder().encode(secret),
			{ name: "HMAC", hash: "SHA-256" },
			false,
			["verify"],
		)
		return crypto.subtle.verify("HMAC", key, given, body)
	})

export const makeGitHubHook = (
	board: Board,
	secret: Option.Option<Redacted.Redacted>,
	told: Effect.Effect<void> = Effect.void,
) => {
	const taken = new Set<string>()
	const remember = (delivery: string) => {
		taken.add(delivery)
		if (taken.size > REMEMBERED) {
			const [oldest] = taken
			if (oldest !== undefined) {
				taken.delete(oldest)
			}
		}
	}
	return Effect.gen(function* () {
		// nobody set a secret, or set a blank one: nothing listens here
		if (Option.isNone(secret) || Redacted.value(secret.value).trim() === "") {
			return answer(404, "Not Found")
		}
		const request = yield* HttpServerRequest
		if (request.method !== "POST") {
			return answer(405, "Only POST")
		}
		const header = (name: string) => Option.getOrUndefined(Headers.get(request.headers, name))
		const length = Number(header("content-length") ?? "0")
		if (length > HOOK_BODY_MOST) {
			return answer(413, "Too large")
		}
		// read up to just past the most, never the whole of a longer body: it may not say its length
		let weight = 0
		const read = yield* Effect.result(
			request.stream.pipe(
				Stream.takeUntil((chunk) => (weight += chunk.byteLength) > HOOK_BODY_MOST),
				Stream.mkUint8Array,
			),
		)
		if (read._tag === "Failure") {
			return answer(400, "Unreadable")
		}
		const body = read.success
		if (body.byteLength > HOOK_BODY_MOST) {
			return answer(413, "Too large")
		}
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
		if (delivery !== undefined && taken.has(delivery)) {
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
				remember(delivery)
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
			},
			at,
		)
		if (delivery !== undefined) {
			remember(delivery)
		}
		yield* told
		return HttpServerResponse.jsonUnsafe({ moved: moved.length }, { status: 202 })
	})
}
