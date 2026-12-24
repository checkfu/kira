import { bodyOf } from "@kira/board/AutomationActWire"
import type { Definition } from "@kira/board/Automations"
import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { actKeyOf, actProofOf, ACT_PATH, makeAutomationAct } from "../src/AutomationAct.ts"
import { whyOf } from "../src/AutomationRunner.ts"

// An automation's act step reaches the door as a request: its proof in a header, its run and step in
// others, and a body of nothing but the values it fills in. The command and the shape of its input
// are the run's own version's.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`
const BOUNDARY = "0123456789abcdef0123456789abcdef"

const starting: Definition = {
	trigger: { kind: "manual" },
	start: "file",
	steps: {
		file: { kind: "act", command: "AutomationRun", input: { automation: "a1" }, next: null },
	},
	bot: BOT,
	budget: 100,
}

const coding: Definition = {
	trigger: { kind: "manual" },
	start: "code",
	steps: {
		code: {
			kind: "act",
			command: "CodeStart",
			input: { prompt: "{{trigger.body.prompt}}" },
			next: null,
		},
	},
	bot: BOT,
	budget: 100,
}

const filing: Definition = {
	trigger: { kind: "manual" },
	start: "file",
	steps: {
		file: {
			kind: "act",
			command: "IssueFile",
			input: { title: "{{trigger.body.title}}", status: "todo" },
			next: null,
		},
	},
	bot: BOT,
	budget: 100,
}

/** A board with the automation on and one run going, and a way to call the route as the agent service does. */
const setUp = (definition: Definition = filing, outside = false) =>
	Effect.gen(function* () {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.bots.connect(BOT, "Claude", person(ADA, 2))
		board.automations.create({ id: "a1", title: "Files" }, person(ADA, 3), "a1")
		const saved = board.automations.saveDraft(
			"a1",
			0,
			outside ? { ...definition, trigger: { kind: "webhook" } } : definition,
			person(ADA, 4),
			"d1",
		)
		board.automations.turnOn("a1", 1, saved.digest, {}, person(ADA, 5), "on")
		// a webhook's delivery starts a run marked outside; a person's own press does not
		const admitted = outside
			? board.automations.delivered(
					"a1",
					{ _tag: "Carried", digest: "d" },
					JSON.stringify({ title: "From a stranger" }),
					6,
				)
			: board.automations.runNow("a1", person(ADA, 6), "r1")
		const run = admitted.outcome === "admitted" ? admitted.run : ""
		board.automations.started(run, "checkfu_run", 7)
		const actKey = yield* actKeyOf("the-host-key")
		const proof = yield* actProofOf(actKey, "a1")
		const call = makeAutomationAct(board, actKey)
		const send = (headers: Record<string, string>, body: string, path = `${ACT_PATH}a1`) =>
			call(path).pipe(
				Effect.provideService(
					HttpServerRequest.HttpServerRequest,
					HttpServerRequest.fromWeb(
						new Request(`https://kira.internal${path}`, { method: "POST", headers, body }),
					),
				),
			)
		const asked = (values: ReadonlyArray<string>, key = "kira-run-file", extra = {}) =>
			send(
				{
					"x-act-secret": proof,
					"x-act-run": run,
					"x-act-step": "file",
					"idempotency-key": key,
					...extra,
				},
				bodyOf(BOUNDARY, values),
			)
		return { board, run, send, asked, proof }
	})

describe("an automation's act step, called by the agent service", () => {
	it.effect("runs the command as the run's bot for its person, once for a change key", () =>
		Effect.gen(function* () {
			const { board, asked } = yield* setUp()
			const first = yield* asked(["Card declined"])
			assert.strictEqual(first.status, 200)
			const issue = board.issues.byNumber(1)
			assert.strictEqual(issue?.title, "Card declined")
			assert.strictEqual(issue?.status, "todo")
			// a retry with the same key answers what the first did, and files nothing more
			assert.strictEqual((yield* asked(["Card declined"])).status, 200)
			assert.strictEqual(board.issues.byNumber(2), undefined)
		}),
	)

	it.effect("says why kira refused it, where the agent service says only that it failed", () =>
		Effect.gen(function* () {
			// one action on its own, and the same one done for each item of a loop
			const looped: Definition = {
				...filing,
				start: "each",
				steps: {
					...filing.steps,
					each: { kind: "loop", items: "{{trigger.body.items}}", max: 5, each: "file", next: null },
				},
			}
			for (const [definition, node] of [
				[filing, "file"],
				[looped, "each"],
			] as const) {
				const { board, run, asked } = yield* setUp(definition)
				assert.strictEqual((yield* asked([""])).status, 422)
				const refusals = board.automations.refusalsOf(run)
				const failed = {
					id: "cr_1",
					status: "failed" as const,
					error: { message: "The server returned HTTP 422." },
					steps: [{ node, error: { message: "The server returned HTTP 422." } }],
				}
				assert.match(whyOf(failed, refusals) ?? "", /title/iu)
				// a step kira refused nothing of keeps the service's words
				assert.strictEqual(
					whyOf({ ...failed, steps: [{ ...failed.steps[0], node: "page" }] }, refusals),
					"page: The server returned HTTP 422.",
				)
			}
		}),
	)

	it.effect("with no bot named, runs the command as the run's person", () =>
		Effect.gen(function* () {
			const { board, asked } = yield* setUp({ ...filing, bot: "" })
			assert.strictEqual((yield* asked(["Card declined"])).status, 200)
			assert.strictEqual(board.issues.byNumber(1)?.title, "Card declined")
		}),
	)

	it.effect("says which run made the change, and undoes all the run did", () =>
		Effect.gen(function* () {
			const { board, run, asked } = yield* setUp()
			assert.strictEqual((yield* asked(["Card declined"])).status, 200)
			const id = board.issues.byNumber(1)?.id ?? ""
			const made = board.activity("issue", id)
			assert.deepStrictEqual(
				made.map((line) => line.run),
				made.map(() => ({ id: run, number: 1, automation: "a1", title: "Files" })),
			)
			assert.isNotEmpty(made)
			// a person's own change is no run's, and stays
			board.issues.file({ id: "mine", title: "Mine" }, person(ADA, 9), "mine")
			const undone = board.undoGroups.run(
				board.undoGroups.plan({ run }, person(ADA, 10)),
				person(ADA, 10),
				"undo-run",
			)
			assert.isAbove(undone.undone, 0)
			assert.strictEqual(undone.left, 0)
			assert.isEmpty(board.undoGroups.changes({ run }, person(ADA, 11)))
			assert.strictEqual(board.issues.byNumber(1)?.archived, true)
			assert.strictEqual(board.issues.get("mine")?.archived, false)
			assert.throws(
				() => board.undoGroups.changes({ run: "a1.99" }, person(ADA, 12)),
				/no such run/u,
			)
		}),
	)

	it.effect("is not found for a wrong proof, and does nothing", () =>
		Effect.gen(function* () {
			const { board, run, send } = yield* setUp()
			const wrong = yield* send(
				{
					"x-act-secret": `sha256=${"0".repeat(64)}`,
					"x-act-run": run,
					"x-act-step": "file",
					"idempotency-key": "k",
				},
				bodyOf(BOUNDARY, ["x"]),
			)
			assert.strictEqual(wrong.status, 404)
			const none = yield* send(
				{ "x-act-run": run, "x-act-step": "file", "idempotency-key": "k" },
				bodyOf(BOUNDARY, ["x"]),
			)
			assert.strictEqual(none.status, 404)
			// another automation's proof is no proof for this one
			assert.strictEqual(board.issues.byNumber(1), undefined)
		}),
	)

	it.effect("refuses a run that is not going or is not this automation's", () =>
		Effect.gen(function* () {
			const { board, run, asked } = yield* setUp()
			assert.strictEqual((yield* asked(["x"], "k1", { "x-act-run": "a1.99" })).status, 409)
			assert.strictEqual((yield* asked(["x"], "k2", { "x-act-run": "other.1" })).status, 409)
			assert.strictEqual((yield* asked(["x"], "k3", { "x-act-step": "nope" })).status, 409)
			board.automations.ended(run, "done", 0, 8)
			assert.strictEqual((yield* asked(["x"], "k4")).status, 409)
			assert.strictEqual(board.issues.byNumber(1), undefined)
		}),
	)

	it.effect(
		"takes a value as only a value: one that tries to add a field is the title's own text",
		() =>
			Effect.gen(function* () {
				const { board, asked } = yield* setUp()
				const trick = 'x","project":"Other","status":"done'
				assert.strictEqual((yield* asked([trick])).status, 200)
				const issue = board.issues.byNumber(1)
				assert.strictEqual(issue?.title, trick)
				assert.strictEqual(issue?.status, "todo")
			}),
	)

	it.effect(
		"refuses a wrong number of pieces, and a body that does not hold a boundary of its own",
		() =>
			Effect.gen(function* () {
				const { board, send, run, proof } = yield* setUp()
				const headers = {
					"x-act-secret": proof,
					"x-act-run": run,
					"x-act-step": "file",
					"idempotency-key": "k",
				}
				assert.strictEqual((yield* send(headers, bodyOf(BOUNDARY, ["a", "b"]))).status, 400)
				assert.strictEqual((yield* send(headers, "no boundary at all")).status, 400)
				// a value that holds the real boundary cannot make a piece of its own
				assert.strictEqual(
					(yield* send(headers, bodyOf(BOUNDARY, [`a\n${BOUNDARY}\nb`]))).status,
					400,
				)
				assert.strictEqual(board.issues.byNumber(1), undefined)
			}),
	)

	it.effect("takes the command from the version, so a body cannot choose another", () =>
		Effect.gen(function* () {
			const { board, asked } = yield* setUp()
			// nothing in the request can name a command: a header that tries is not read
			assert.strictEqual(
				(yield* asked(["x"], "k", { "x-act-command": "IssueArchive" })).status,
				200,
			)
			assert.strictEqual(board.issues.byNumber(1)?.archived, false)
		}),
	)

	it.effect("starts no run of its own automation: an action may not run itself", () =>
		Effect.gen(function* () {
			const { board, asked } = yield* setUp(starting)
			const answered = yield* asked([])
			assert.strictEqual(answered.status, 200)
			assert.include(
				yield* Effect.promise(() => HttpServerResponse.toWeb(answered).text()),
				"It runs itself",
			)
			// the only run is the one that called
			assert.lengthOf(board.automations.runs("a1"), 1)
		}),
	)

	it.effect(
		"marks what a run started from outside changes as from outside, and a person's own run not",
		() =>
			Effect.gen(function* () {
				const stranger = yield* setUp(filing, true)
				assert.strictEqual((yield* stranger.asked(["From a stranger"])).status, 200)
				const issue = stranger.board.issues.byNumber(1)
				assert.strictEqual(issue?.title, "From a stranger")
				const theirs = stranger.board.history("issue", issue?.id ?? "")
				assert.isAbove(theirs.length, 0)
				assert.isTrue(theirs.every((line) => line.outside))
				const own = yield* setUp()
				assert.strictEqual((yield* own.asked(["Mine"])).status, 200)
				const mine = own.board.history("issue", own.board.issues.byNumber(1)?.id ?? "")
				assert.isAbove(mine.length, 0)
				assert.isTrue(mine.every((line) => !line.outside))
			}),
	)

	it.effect("says a command held for a person's yes waits, and does not fail its step", () =>
		Effect.gen(function* () {
			const { asked } = yield* setUp(coding)
			const answered = yield* asked(["Fix the bug"], "kira-run-code", { "x-act-step": "code" })
			// the step succeeds, saying it waits: the run goes on, and the command runs when they say yes
			assert.strictEqual(answered.status, 200)
			const text = yield* Effect.promise(() => HttpServerResponse.toWeb(answered).text())
			assert.include(text, '"held":true')
			assert.include(text, "Waiting for a person's yes")
		}),
	)

	it.effect("does nothing again for a retry of the run, which asks under that run's key", () =>
		Effect.gen(function* () {
			const { board, run, asked } = yield* setUp({
				...filing,
				start: "each",
				steps: {
					each: { kind: "loop", items: "{{trigger.body.names}}", max: 5, each: "file", next: null },
					file: {
						kind: "act",
						command: "IssueFile",
						input: { title: "{{trigger.item}}" },
						next: null,
					},
				},
			})
			assert.strictEqual((yield* asked(["First"], `kira-${run}-file-0`)).status, 200)
			board.automations.ended(run, "failed", 0, 8)
			const retry = board.automations.retry(run, person(ADA, 9), "again")
			board.automations.started(retry, "checkfu_run_2", 10)
			const again = yield* asked(["First"], `kira-${run}-file-0`, { "x-act-run": retry })
			assert.strictEqual(again.status, 200)
			assert.strictEqual(board.issues.byNumber(1)?.title, "First")
			assert.isUndefined(board.issues.byNumber(2))
		}),
	)

	it.effect("acts once for each item of a loop, and not again for an item it did", () =>
		Effect.gen(function* () {
			const { board, asked } = yield* setUp()
			assert.strictEqual((yield* asked(["First"], "kira-run-file-0")).status, 200)
			assert.strictEqual((yield* asked(["Second"], "kira-run-file-1")).status, 200)
			// a retry of item 0 after item 1 went does nothing again
			assert.strictEqual((yield* asked(["First"], "kira-run-file-0")).status, 200)
			assert.deepStrictEqual(
				[1, 2, 3].map((number) => board.issues.byNumber(number)?.title),
				["First", "Second", undefined],
			)
		}),
	)
})
