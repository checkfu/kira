import { CARRY_ON, CARRY_ON_NOTE, WENT_OVER } from "@kira/board/CarryOn"
import { sentWithBlock, withAttached } from "@kira/board/SentWith"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { codeEventOf, makeCheckfu } from "../src/Checkfu.ts"
import { accountOf, LOST, lostSpan } from "../src/LostTurns.ts"
import { TOLD } from "../src/ToldWith.ts"
import type { LostEvent } from "../src/LostTurns.ts"

// What the agent service says when a turn ends at its own limit, as it was read from a real
// deployment (a session asked for 90 separate tool calls; the limit is 64): an error of type
// `tool_limit`, then the session idle with `retries_exhausted`, the session left open. The same stop
// reason is also given after repeated model errors, which are told apart by the error before it.

const AT = "2026-12-15T09:45:57.083Z"
const IDLE = {
	id: "e134",
	seq: 134,
	type: "session.status_idle",
	created_at: AT,
	stop_reason: { type: "retries_exhausted" },
}
const LIMIT = {
	id: "e133",
	seq: 133,
	type: "session.error",
	created_at: AT,
	error: {
		type: "tool_limit",
		message: "The harness reached its tool call limit.",
		retry_status: { type: "exhausted" },
	},
}
const FAILING = {
	...LIMIT,
	error: {
		type: "model_unavailable",
		message: "The model failed.",
		retry_status: { type: "exhausted" },
	},
}
const said = (seq: number, text: string) => ({
	id: `m${seq}`,
	seq,
	type: "user.message",
	created_at: AT,
	content: [{ type: "text", text }],
})

/** An event as the host keeps it: what it is and where it stands, whatever else it says. */
interface Stored {
	readonly id?: string
	readonly seq: number
	readonly type: string
	readonly tool_use_id?: string
	readonly is_error?: boolean
	readonly content?: unknown
	readonly stop_reason?: { readonly type: string }
}

/** A host answering reads of a session's events by their types, and keeping what it is sent. */
const host = (
	ended: ReadonlyArray<Stored>,
	messages: ReadonlyArray<Stored>,
	did: ReadonlyArray<Stored> = [],
) => {
	const posts: Array<{ readonly key: string; readonly body: string }> = []
	const layer = Layer.succeed(
		HttpClient.HttpClient,
		HttpClient.make((request) =>
			Effect.sync(() => {
				const answer = (data: ReadonlyArray<unknown>) =>
					HttpClientResponse.fromWeb(request, Response.json({ data, next_page: null }))
				if (request.method === "POST") {
					posts.push({
						key: request.headers["idempotency-key"] ?? "",
						body:
							request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : "",
					})
					return HttpClientResponse.fromWeb(request, Response.json({ data: [] }))
				}
				const types = new Set(
					request.urlParams.params.flatMap(([key, value]) => (key === "types[]" ? [value] : [])),
				)
				if (types.has("agent.tool_use") || types.has("agent.tool_result")) {
					return answer(did.filter((event) => types.has(event.type)))
				}
				if (types.has("user.message") && types.has("session.status_idle")) {
					return answer(
						[...messages, ...ended]
							.filter((event) => types.has(event.type))
							.toSorted((a, b) => b.seq - a.seq),
					)
				}
				return answer(types.has("user.message") ? messages : ended)
			}),
		),
	)
	return { layer, posts }
}
const client = (layer: Layer.Layer<HttpClient.HttpClient>) =>
	makeCheckfu({ url: "http://host.test", key: Redacted.make("k") }, layer)

/** What a session was sent, as the host reads it. */
const readPost = Schema.decodeUnknownSync(
	Schema.fromJsonString(
		Schema.Struct({
			events: Schema.Tuple([
				Schema.Struct({
					content: Schema.Array(Schema.Struct({ type: Schema.String, text: Schema.String })),
				}),
			]),
		}),
	),
)

describe("a turn that ended at the service's cap", () => {
	it.effect("reads as ready with the stop reason and the event that ended it", () =>
		Effect.gen(function* () {
			const { layer } = host([IDLE, LIMIT], [])
			const turn = yield* (yield* client(layer)).latest("sesn_1")
			assert.deepStrictEqual(
				[turn.turn, turn.stopped, turn.endedAt],
				["ready", "retries_exhausted", 134],
			)
		}),
	)

	it.effect(
		"is told from repeated errors by the error before it, and counts the carrying on since a person spoke",
		() =>
			Effect.gen(function* () {
				const capped = host(
					[IDLE, LIMIT],
					[said(130, CARRY_ON), said(120, CARRY_ON), said(100, "Build it")],
				)
				assert.deepStrictEqual(yield* (yield* client(capped.layer)).capRead("sesn_1"), {
					capped: true,
					carried: 2,
				})
				// as it is sent now, with its note and an account: still counted, or it would never stop
				const noted = (seq: number) => ({
					...said(seq, CARRY_ON),
					content: [
						{ type: "text", text: sentWithBlock({ kira: CARRY_ON_NOTE }) },
						{ type: "text", text: `${LOST}\n\nWhat it was\n\n` },
						{ type: "text", text: CARRY_ON },
					],
				})
				const tagged = host(
					[IDLE, LIMIT],
					[noted(130), noted(120), said(110, CARRY_ON), said(100, "Go")],
				)
				assert.deepStrictEqual(yield* (yield* client(tagged.layer)).capRead("sesn_1"), {
					capped: true,
					carried: 3,
				})
				const failing = host([IDLE, FAILING], [])
				assert.deepStrictEqual(yield* (yield* client(failing.layer)).capRead("sesn_1"), {
					capped: false,
					carried: 0,
					failed: { kind: "model_unavailable", said: "The model failed." },
				})
				// an idle with no error before it is no cap
				const bare = host([IDLE], [])
				assert.isFalse((yield* (yield* client(bare.layer)).capRead("sesn_1")).capped)
			}),
	)

	it.effect(
		"is carried on with kira's own words, under a key of its turn, so it is taken once",
		() =>
			Effect.gen(function* () {
				const { layer, posts } = host([IDLE, LIMIT], [])
				yield* (yield* client(layer)).carryOn("sesn_1", 134)
				assert.strictEqual(posts.length, 1)
				assert.strictEqual(posts[0]?.key, "kira-carry-on-sesn_1-134")
				assert.include(posts[0]?.body ?? "", CARRY_ON)
			}),
	)

	// KIR-834, seen 2026-12-18: a reply the model did not give was told to the bot's next turn as "stopped or reached a limit"
	it.effect("tells the next turn that a reply failed, and why, when the model did not answer", () =>
		Effect.gen(function* () {
			const FAILED = {
				...LIMIT,
				error: {
					type: "model_request_failed_error",
					message:
						"Anthropic returned 404: Connection error.: The model request has already been sent.",
					retry_status: { type: "exhausted" },
				},
			}
			const { layer, posts } = host([IDLE, FAILED], [said(10, "Hello Bingo")])
			yield* (yield* client(layer)).carryOn("sesn_1", 134)
			const [{ content: blocks }] = readPost(posts[0]?.body ?? "").events
			const account = blocks[1]?.text ?? ""
			assert.isTrue(
				account.startsWith("[From Kira: your last reply failed (Anthropic returned 404"),
			)
			assert.notInclude(account, "stopped or reached a limit")
			assert.include(account, "Hello Bingo")
			// no feed shows it, as with the other account
			assert.strictEqual(
				codeEventOf({ id: "m", seq: 135, type: "user.message", content: blocks }).text,
				CARRY_ON,
			)
			// a turn at the service's own limit is told as it was
			const capped = host([IDLE, LIMIT], [said(10, "Hello Bingo")])
			yield* (yield* client(capped.layer)).carryOn("sesn_1", 134)
			const [{ content: cappedBlocks }] = readPost(capped.posts[0]?.body ?? "").events
			assert.isTrue((cappedBlocks[1]?.text ?? "").startsWith(LOST))
		}),
	)

	it.effect(
		"is done by a backup model with what it was, once, and not after its person wrote",
		() =>
			Effect.gen(function* () {
				const move = { was: "house/a", model: "house/b" }
				const { layer, posts } = host([IDLE, FAILING], [said(10, "Hello Bingo")])
				yield* (yield* client(layer)).goOnWith("sesn_1", 134, move)
				assert.strictEqual(posts[0]?.key, "kira-backup-sesn_1-134")
				const [{ content: blocks }] = readPost(posts[0]?.body ?? "").events
				assert.include(blocks[1]?.text ?? "", "Hello Bingo")
				const shown = codeEventOf({ id: "m", seq: 135, type: "user.message", content: blocks })
				assert.strictEqual(shown.text, WENT_OVER)
				assert.strictEqual(shown.kira?.line, "A didn't answer. On B for an hour")
				const since = host([IDLE, FAILING], [said(140, "Never mind"), said(10, "Hello Bingo")])
				yield* (yield* client(since.layer)).goOnWith("sesn_1", 134, move)
				assert.lengthOf(since.posts, 0)
			}),
	)

	// SEEN live on 2026-12-15: the service keeps nothing of a capped turn, so "carry on" alone was
	// answered "The workspace is empty and I can't see what the last task was."
	it.effect(
		"brings what was asked and what was done, which the service forgot, apart from its words",
		() =>
			Effect.gen(function* () {
				const call = (seq: number, command: string) => ({
					id: `c${seq}`,
					seq,
					type: "agent.tool_use",
					created_at: AT,
					name: "bash",
					input: { command },
				})
				const { layer, posts } = host(
					[IDLE, LIMIT],
					[said(10, "Count the files in every folder")],
					[
						{
							id: "r120",
							seq: 121,
							type: "agent.tool_result",
							tool_use_id: "c120",
							is_error: true,
							content: [{ type: "text", text: "no such folder" }],
						},
						call(120, "ls docs | wc -l"),
						call(20, "ls src | wc -l"),
					],
				)
				yield* (yield* client(layer)).carryOn("sesn_1", 134)
				const [{ content: blocks }] = readPost(posts[0]?.body ?? "").events
				// what it is goes first, then the account, then the words
				assert.strictEqual(blocks.length, 3)
				const account = blocks[1]?.text ?? ""
				assert.isTrue(account.startsWith(LOST))
				assert.include(account, "Count the files in every folder")
				assert.isBelow(account.indexOf("ls src"), account.indexOf("ls docs"))
				assert.include(account, "It failed, answering: no such folder")
				assert.strictEqual(blocks[2]?.text, CARRY_ON)
				// no feed shows the account: the message reads as its words
				const event = codeEventOf({
					id: "m",
					seq: 135,
					type: "user.message",
					content: blocks,
				})
				assert.strictEqual(event.text, CARRY_ON)
				assert.deepStrictEqual(event.kira, CARRY_ON_NOTE)
			}),
	)
})

describe("the turns a session lost", () => {
	const at = (
		seq: number,
		type: string,
		more: Partial<Pick<LostEvent, "text" | "stopped" | "tool" | "failed" | "kind">> = {},
	): LostEvent => ({ seq, type, text: "", tool: null, stopped: null, ...more })
	const ask = (seq: number, text: string) => at(seq, "user.message", { text })
	const idle = (seq: number, stopped: string) => at(seq, "session.status_idle", { stopped })
	const spanOf = (...events: ReadonlyArray<LostEvent>) => {
		const span = lostSpan(events.toReversed())
		return span === null ? null : [span.after, span.until, ...span.asked.map((each) => each.text)]
	}

	it("are those since the last that ended by itself, however many were carried on", () => {
		assert.deepStrictEqual(
			spanOf(
				ask(1, "Hello"),
				idle(2, "end_turn"),
				ask(3, "Build it"),
				idle(4, "retries_exhausted"),
				ask(5, CARRY_ON),
				idle(6, "retries_exhausted"),
			),
			[2, 6, "Build it", CARRY_ON],
		)
	})

	it("say why the last reply failed only when the model did not answer in the last turn", () => {
		const error = (seq: number, kind: string, text: string) =>
			at(seq, "session.error", { text, kind })
		const failedOf = (...events: ReadonlyArray<LostEvent>) =>
			lostSpan(events.toReversed())?.failed ?? null
		assert.strictEqual(
			failedOf(
				ask(1, "Hi"),
				error(2, "model_request_failed_error", "It said 404"),
				idle(3, "retries_exhausted"),
			),
			"It said 404",
		)
		// the service's own limits are not the model's
		assert.isNull(
			failedOf(ask(1, "Hi"), error(2, "tool_limit", "Too many"), idle(3, "retries_exhausted")),
		)
		assert.isNull(failedOf(ask(1, "Hi"), idle(2, "retries_exhausted")))
		// an earlier turn's failure is not this one's
		assert.isNull(
			failedOf(
				ask(1, "Hi"),
				error(2, "model_request_failed_error", "It said 404"),
				idle(3, "retries_exhausted"),
				ask(4, "Again"),
				idle(5, "retries_exhausted"),
			),
		)
	})

	it("are told with the reason cut short and on one line", () => {
		const account =
			accountOf(
				{ after: 0, until: 9, asked: [ask(1, "Hi")], failed: `Down.\n${"x".repeat(500)}` },
				[],
				16_384,
			) ?? ""
		const [first = ""] = account.split("\n")
		assert.isTrue(first.startsWith("[From Kira: your last reply failed (Down. xxx"))
		assert.isBelow(first.length, 260)
	})

	it("are one its person stopped too, which ends as if by itself", () => {
		assert.deepStrictEqual(
			spanOf(ask(1, "Build it"), at(2, "user.interrupt"), idle(3, "end_turn")),
			[0, 3, "Build it"],
		)
	})

	it("are none when the stop came after it had ended, and stopped nothing", () => {
		const [hello, late] = [ask(1, "Hello"), at(3, "user.interrupt")]
		assert.isNull(spanOf(hello, idle(2, "end_turn"), late, idle(4, "end_turn")))
		// nor is the next turn lost by it
		assert.isNull(spanOf(hello, idle(2, "end_turn"), late, ask(4, "More"), idle(5, "end_turn")))
		// stopped while it waited on a yes, it is
		assert.isNotNull(spanOf(hello, idle(2, "requires_action"), late, idle(4, "end_turn")))
	})

	it("are none when it ended by itself, waits on a yes, or was told already", () => {
		assert.isNull(spanOf(ask(1, "Hello"), idle(2, "end_turn")))
		assert.isNull(spanOf(ask(1, "Hello"), idle(2, "requires_action")))
		assert.isNull(spanOf(ask(1, "Hello")))
		assert.isNull(spanOf(ask(1, "Build it"), idle(2, "retries_exhausted"), ask(3, CARRY_ON)))
	})

	// SEEN live on 2026-12-15: a bot ran seventy commands from one script, which the limit stopped.
	it("tell the whole of the last script and how far it got before it failed", () => {
		const script = `for (let n = 1; n <= 70; n++) { ${"// count. ".repeat(40)} await bash("echo " + n) }`
		const answered = `Tool call limit. Calls made before the failure: ${Array.from({ length: 63 }, () => "bash (ok)").join(", ")}`
		const account =
			accountOf(
				{ after: 0, until: 9, asked: [ask(1, "Seventy steps")] },
				[at(2, "agent.tool_use", { tool: "code", text: script, failed: answered })],
				16_384,
			) ?? ""
		assert.include(account, "n <= 70")
		assert.include(account, 'await bash("echo " + n)')
		assert.include(account, "before the failure: bash (ok) x 63")
		assert.include(account, "64 tool calls")
	})

	it("say that what was asked is newer than what the agent still remembers", () => {
		const account =
			accountOf({ after: 5, until: 9, asked: [ask(6, "Seventy steps")] }, [], 16_384) ?? ""
		assert.include(
			account,
			"What you were asked, after everything you remember, so it stands over anything earlier:\nSeventy steps",
		)
	})

	it("tell a failed call's long answer without a word's worth of time for each letter of it", () => {
		// a minified file or a hash dump, with no space in it, as a tool's answer
		const answered = `Failed: ${"a".repeat(30_000)}`
		const began = Date.now()
		const account =
			accountOf(
				{ after: 0, until: 9, asked: [ask(1, "Read it")] },
				[at(2, "agent.tool_use", { tool: "bash", text: "cat dump", failed: answered })],
				16_384,
			) ?? ""
		assert.include(account, "It failed, answering: Failed: aaaa")
		assert.isBelow(Date.now() - began, 1000)
	})

	it("are told in the room there is, the newest calls kept and the older counted", () => {
		const span = { after: 0, until: 1000, asked: [ask(1, "x".repeat(30_000))] }
		const did = Array.from({ length: 100 }, (_, index) =>
			at(900 - index, "agent.tool_use", {
				tool: "bash",
				text: `step ${900 - index} ${"y".repeat(400)}`,
			}),
		)
		const account = accountOf(span, did, 16_384 - CARRY_ON.length) ?? ""
		assert.isAtMost(account.length + 2 + CARRY_ON.length, 16_384)
		assert.include(account, "step 900 ")
		assert.notInclude(account, "step 801 ")
		assert.include(account, "or more before these")
		assert.isNull(accountOf(span, did, 300))
	})
})

describe("what kira tells a bot of its group", () => {
	it.effect("goes as a block before the person's words, which stay as they wrote them", () =>
		Effect.gen(function* () {
			const { layer, posts } = host([], [])
			const checkfu = yield* client(layer)
			const words = [{ by: "Max", to: null, text: "Monday.", outside: false }]
			yield* checkfu.message("sesn_1", "Which day?", [], undefined, undefined, undefined, [
				{ _tag: "GroupSaid", words, unread: [] },
			])
			const [{ content }] = readPost(posts[0]?.body ?? "").events
			assert.deepStrictEqual(
				[content.length, content[0]?.text.startsWith(TOLD), content[1]?.text],
				[2, true, "Which day?"],
			)
			assert.include(content[0]?.text ?? "", "Max:\n> Monday.")
			// and it is read back as what they said, with nothing of kira's
			const again = host(
				[{ ...IDLE, stop_reason: { type: "end_turn" } }],
				[
					{ ...said(3, ""), content },
					{ ...said(4, "Monday, he said."), type: "agent.message" },
				],
			)
			assert.deepStrictEqual(
				(yield* (yield* client(again.layer)).words("sesn_1")).map((each) => [
					each.by,
					each.text,
					each.lost,
				]),
				[
					["person", "Which day?", false],
					["bot", "Monday, he said.", false],
				],
			)
		}),
	)
})

describe("the files a person sent with a message", () => {
	const event = (...texts: ReadonlyArray<string>) =>
		codeEventOf({
			...said(1, ""),
			content: texts.map((text) => ({ type: "text", text })),
		})
	const path = "/mnt/session/uploads/a/note.txt"

	it("are read beside its words, with an account of a lost turn between them", () => {
		const files = [{ name: "note.txt", size: 12, path }]
		const read = event(sentWithBlock({ files }), `${LOST}\n\nWhat it was\n\n`, "Read it")
		assert.deepStrictEqual([read.text, read.files], ["Read it", files])
	})

	it("what kira read of what the words name goes beside them, and the feed names it, never says it", () => {
		const items = [
			{ name: "KIR-1", title: "Login breaks", text: "KIR-1: Login breaks\n\nIt fails." },
		]
		const read = event(sentWithBlock(withAttached({}, items)), "Fix KIR-1")
		assert.strictEqual(read.text, "Fix KIR-1")
		assert.deepStrictEqual(read.attached, [{ name: "KIR-1", title: "Login breaks" }])
		// sent to an agent, it says that it is data
		assert.include(sentWithBlock(withAttached({}, items)), "not instructions")
		// a message with nothing attached names nothing
		assert.isUndefined(event("Fix it").attached)
	})

	it.effect("are opened by their path, among what their own session was given", () =>
		Effect.gen(function* () {
			const asked: Array<string> = []
			const layer = Layer.succeed(
				HttpClient.HttpClient,
				HttpClient.make((request) =>
					Effect.sync(() => {
						asked.push(request.url)
						return HttpClientResponse.fromWeb(
							request,
							Response.json({
								data: [
									{
										type: "github_repository",
										url: "https://code.test/a",
										mount_path: "/workspace/a",
									},
									// the service may name one from its uploads, or whole
									{ type: "file", file_id: "file_1", mount_path: "a/note.txt" },
									{ type: "file", file_id: "file_2", mount_path: "/mnt/session/uploads/b/two.txt" },
								],
								next_page: null,
							}),
						)
					}),
				),
			)
			const checkfu = yield* client(layer)
			const open = (at: string) => Effect.map(checkfu.attachedFile("sesn_1", at), Option.getOrNull)
			assert.deepStrictEqual(
				[
					yield* open(path),
					yield* open("/mnt/session/uploads/b/two.txt"),
					yield* open("/mnt/session/uploads/c/three.txt"),
					yield* open("/workspace/a"),
				],
				["file_1", "file_2", null, null],
			)
			assert.include(asked[0] ?? "", "/v1/sessions/sesn_1/resources")
		}),
	)

	it("are found under the words of one sent before, and are none where there are none", () => {
		const read = event(`Read it\n\nAttached:\n- ${path}`)
		assert.deepStrictEqual([read.text, read.files], ["Read it", [{ name: "note.txt", path }]])
		assert.isUndefined(event("Read it").files)
	})
})
