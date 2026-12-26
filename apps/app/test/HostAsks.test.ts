import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Command } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { AnswerCodeAsk, AnswerCodePlan, AnswerCodeQuestion, CodeAsks } from "../src/CodeRun.ts"
import { doingOf, readingOf } from "../src/CallReading.ts"
import { HostAsks, HostAsksEvents } from "../src/HostAsks.ts"
import type { CodeAsk } from "@kira/wire/CodeApi"
import { FORM_TOOL } from "@kira/board/ServerForms"
import { FormCard } from "../src/FormCard.ts"
import { answerOf, QuestionCard } from "../src/QuestionCard.ts"
import { Approval } from "../src/ui/uicontext/components/Approval.ts"
import { BEA, StageMessage, world } from "./world.ts"

const SESSION = `code_${"a".repeat(32)}`
const ADA = "ada@example.com"
const people = [
	{
		email: ADA,
		name: "Ada",
		state: "active",
		joinedAt: 1,
		invitedBy: null,
		invitedAt: null,
		role: "member" as const,
		owner: false,
	},
	{
		email: "ben@example.com",
		name: "Ben",
		state: "active",
		joinedAt: 1,
		invitedBy: ADA,
		invitedAt: 1,
		role: "member" as const,
		owner: false,
	},
] as const
const shell = { id: "sevt_1", tool: "bash", input: '{\n  "command": "rm -rf build"\n}' }
const NO_LONGER = "It is no longer waiting on this: it was answered, or its turn moved on."

/** What an ask comes back with is left aside: a scene matches it by its arguments. */
const asked = Command.match({ onSuccess: () => "done", onFailure: () => "failed" })
const reason = HtmlLocator.label("Why not, told to Pi with a Deny")

/** The card for a session whose turn waits on `asks`, read by its owner or not. */
const scene = (
	answerable: boolean,
	work: (s: Effect.Success<ReturnType<typeof HtmlScene.make<typeof HostAsks>>>) => void,
	asks: ReadonlyArray<CodeAsk> = [shell],
) =>
	Effect.runSync(
		Effect.scoped(
			Effect.map(HtmlScene.make(HostAsks, { session: SESSION, agent: "Pi" }), (s) =>
				work(s.loaded("asks", { asks, owner: ADA, answerable }).loaded("people", people)),
			),
		),
	)
const pick = (choice: string) => ({ _tag: "RequestedPick", choice }) as const

describe("what a coding session waits on a yes for", () => {
	it("shows its person the tool and what it would run, to allow", () => {
		scene(true, (s) => {
			s.childEmit(Approval, "approval:sevt_1", pick("allow"))
				.expectExact(
					AnswerCodeAsk.make({ id: SESSION, ask: "sevt_1", allow: true, why: null }).pipe(asked),
				)
				// its page is told an answer is on its way, and when it is back: the card stays till then
				.emitted(HostAsksEvents.Answering())
				.resolve(AnswerCodeAsk, undefined)
				.emitted(HostAsksEvents.Answered())
		})
	})

	it("denies with the reason its person typed, told to the agent", () => {
		scene(true, (s) => {
			s.type(reason, "  Not the build dir  ")
				.childEmit(Approval, "approval:sevt_1", pick("deny"))
				.expectExact(
					AnswerCodeAsk.make({
						id: SESSION,
						ask: "sevt_1",
						allow: false,
						why: "Not the build dir",
					}).pipe(asked),
				)
				.emitted(HostAsksEvents.Answering())
				.resolve(AnswerCodeAsk, undefined)
				.emitted(HostAsksEvents.Answered())
		})
	})

	it("denies with the reason on Enter, and Enter answers nothing without one", () => {
		scene(true, (s) => {
			s.keydown(reason, "Enter")
				.expectIgnored()
				.type(reason, "   ")
				.keydown(reason, "Enter")
				.expectIgnored()
				.type(reason, "Not the build dir")
				// the Enter that settles a composed word is the input method's
				.keydown(reason, "Enter", { composing: true })
				.expectIgnored()
				.keydown(reason, "Enter", { meta: true })
				.expectIgnored()
				.keydown(reason, "Enter")
				.expectExact(
					AnswerCodeAsk.make({
						id: SESSION,
						ask: "sevt_1",
						allow: false,
						why: "Not the build dir",
					}).pipe(asked),
				)
				.emitted(HostAsksEvents.Answering())
				.resolve(AnswerCodeAsk, undefined)
				.emitted(HostAsksEvents.Answered())
		})
	})

	// CODE-24: the agent's plan, with Approve, Approve with changes and Not this
	describe("the agent's plan", () => {
		const proposal = {
			id: "sevt_p",
			tool: "propose_plan",
			input: JSON.stringify({ plan: "1. Read the form\n2. Fix it" }),
		}
		const note = HtmlLocator.label("Changes to the plan, or why not, told to Pi")

		it("is quoted as the agent's words, with the three answers, to its owner", () => {
			scene(
				true,
				(s) => {
					s.expect(HtmlLocator.role("group", { name: "A plan from Pi" }))
						.toExist()
						.expect(Locator.text("Read the form", { exact: false }))
						.toExist()
						.expect(HtmlLocator.role("button", { name: "Approve" }))
						.toExist()
						// changes are said before they are approved with
						.expect(HtmlLocator.role("button", { name: "Approve with changes" }))
						.toBeDisabled()
						.expect(HtmlLocator.role("button", { name: "Not this" }))
						.toExist()
				},
				[proposal],
			)
		})

		it("is set as the markdown it is, with no marks of it shown", () => {
			scene(
				true,
				(s) => {
					s.expect(HtmlLocator.role("heading", { name: "Plan" }))
						.toExist()
						.expect(HtmlLocator.role("listitem"))
						.toHaveCount(2)
						.expect(Locator.text("**", { exact: false }))
						.toBeAbsent()
				},
				[
					{
						...proposal,
						input: JSON.stringify({ plan: "## Plan\n\n1. **Write the file**\n2. Read it back" }),
					},
				],
			)
		})

		it("approves, approves with the changes typed, or turns it down with a reason", () => {
			scene(
				true,
				(s) => {
					s.click(HtmlLocator.role("button", { name: "Approve" }))
						.expectExact(
							AnswerCodePlan.make({
								id: SESSION,
								ask: "sevt_p",
								decision: "approve",
								note: null,
							}).pipe(asked),
						)
						.emitted(HostAsksEvents.Answering())
						.resolve(AnswerCodePlan, undefined)
						.emitted(HostAsksEvents.Answered())
						.type(note, " Skip the tests ")
						.click(HtmlLocator.role("button", { name: "Approve with changes" }))
						.expectExact(
							AnswerCodePlan.make({
								id: SESSION,
								ask: "sevt_p",
								decision: "changes",
								note: "Skip the tests",
							}).pipe(asked),
						)
						.emitted(HostAsksEvents.Answering())
						.resolve(AnswerCodePlan, undefined)
						.emitted(HostAsksEvents.Answered())
						.click(HtmlLocator.role("button", { name: "Not this" }))
						.expectExact(
							AnswerCodePlan.make({
								id: SESSION,
								ask: "sevt_p",
								decision: "reject",
								note: "Skip the tests",
							}).pipe(asked),
						)
						.emitted(HostAsksEvents.Answering())
						.resolve(AnswerCodePlan, undefined)
						.emitted(HostAsksEvents.Answered())
				},
				[proposal],
			)
		})

		it("is shown to anyone else with nothing to decide", () => {
			scene(
				false,
				(s) => {
					s.expect(Locator.text("Read the form", { exact: false }))
						.toExist()
						.expect(HtmlLocator.role("button", { name: "Approve" }))
						.toBeAbsent()
				},
				[proposal],
			)
		})
	})

	// CODE-23: the agent's question, drawn as its words, answered once by the session's owner
	describe("the agent's question", () => {
		const question = {
			id: "sevt_q",
			tool: "ask",
			input: JSON.stringify({ question: "Which branch?", choices: ["main", "dev"] }),
		}
		it("is sent once as its card answers it, and the page is told when it is back", () => {
			scene(
				true,
				(s) => {
					s.childEmit(QuestionCard, "question:sevt_q", { _tag: "Answered", answer: "dev" })
						.expectExact(
							AnswerCodeQuestion.make({ id: SESSION, ask: "sevt_q", answer: "dev" }).pipe(asked),
						)
						.emitted(HostAsksEvents.Answering())
						.resolve(AnswerCodeQuestion, undefined)
						.emitted(HostAsksEvents.Answered())
				},
				[question],
			)
		})

		it("goes away from a second open tab once the first answered it, sending nothing and saying nothing", () => {
			scene(
				true,
				(s) => {
					// this tab still shows it; another tab of its owner answered, and the next read says nothing waits
					s.expect(HtmlLocator.role("region"))
						.toExist()
						.loaded("asks", { asks: [], owner: ADA, answerable: true })
						.expect(HtmlLocator.role("region"))
						.toBeAbsent()
						.expect(HtmlLocator.role("alert"))
						.toBeAbsent()
						.expect(HtmlLocator.role("status"))
						.toBeAbsent()
				},
				[question],
			)
		})

		it("answers as words from the agent: a question that is no question is a held call as before", () => {
			assert.deepStrictEqual(answerOf(["a", "b"], "  c "), "a, b, c")
			assert.strictEqual(answerOf([], "   "), "")
			scene(
				true,
				(s) => {
					s.expect(HtmlLocator.role("group", { name: "A question from Pi" })).toBeAbsent()
				},
				[{ id: "sevt_x", tool: "ask", input: "not json" }],
			)
		})
	})

	it("shows nothing while it waits on nothing", () => {
		scene(
			true,
			(s) => {
				s.expect(HtmlLocator.role("region")).toBeAbsent()
			},
			[],
		)
	})
})

describe("a tool call's input, as its card shows it", () => {
	it("is the command, path or address alone where that is all of it", () => {
		assert.strictEqual(readingOf('{"command": "npm test", "timeout": 5}'), "npm test")
		assert.strictEqual(readingOf('{"file_path": "src/app.ts"}'), "src/app.ts")
	})

	it("leaves out nothing a yes would allow, however long", () => {
		assert.strictEqual(
			readingOf('{"command": "rm", "args": ["-rf", "/"]}'),
			'rm {"args":["-rf","/"]}',
		)
		assert.strictEqual(
			readingOf('{"url": "https://example.com", "method": "DELETE"}'),
			'https://example.com {"method":"DELETE"}',
		)
		// two lines are two commands
		const script = `echo ${"x".repeat(500)}\nrm -rf /`
		assert.strictEqual(readingOf(JSON.stringify({ command: script })), script)
	})

	it("writes out a character nobody would see", () => {
		assert.strictEqual(readingOf(String.raw`{"command": "ls \u202e# tuo"}`), "ls ⟨U+202E⟩# tuo")
	})

	it("is as it is when it isn't JSON", () => {
		// the server cuts a long input, which leaves it no longer JSON
		assert.strictEqual(readingOf('{"command": "ls…'), '{"command": "ls…')
		assert.strictEqual(readingOf(""), "")
	})
})

/** The card on a page of its own, drawn whole. */
const TheCard = Html.component({
	name: "TheCard",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => HostAsks(h, { key: "asks", props: { session: SESSION, agent: "Pi" } }),
})

/** A workspace where Ada's session waits on `shell`, read as its owner or not, answered as `answer` says. */
const drawn = (
	answerable: boolean,
	answer: () => Effect.Effect<void, string> = () => Effect.void,
	asks = [shell],
) => {
	const { layer } = world((board) => {
		board.people.invite(ADA, person(BEA, 1))
		board.people.join(ADA, "Ada", person(ADA, 1))
	})
	const host = Layer.mergeAll(
		CodeAsks.toLayer(Effect.succeed(() => Effect.succeed({ asks, owner: ADA, answerable }))),
		AnswerCodeAsk.toLayer(Effect.succeed(answer)),
	)
	return { host, layer }
}

describe("the card, drawn", () => {
	it("names the agent, the tool and what it would run, with Allow and Deny for its person", async () => {
		const { host, layer } = drawn(true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCard, {})
			yield* page
				.expect(HtmlLocator.role("region", { name: "Waiting for your approval" }))
				.toExist()
			yield* page.expect(Locator.text("Pi wants to run a command")).toExist()
			yield* page.expect(Locator.text("rm -rf build")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Allow" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Deny" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, host)), Effect.runPromise)
	})

	it("says so on the card when it no longer waits on it", async () => {
		const { host, layer } = drawn(true, () => Effect.fail(NO_LONGER))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCard, {})
			yield* page.click(HtmlLocator.role("button", { name: "Allow" }))
			yield* page.expect(Locator.text(NO_LONGER)).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, host)), Effect.runPromise)
	})

	it("puts the agent's question to its person, and shows anyone else whose it is to answer", async () => {
		const question = {
			id: "sevt_q",
			tool: "ask",
			input: JSON.stringify({ question: "Which branch?", choices: ["main", "dev"], many: true }),
		}
		const theirs = Locator.text("Only Ada can answer: it's their session")
		for (const answerable of [true, false]) {
			const { host, layer } = drawn(answerable, undefined, [question])
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheCard, {})
				yield* page.expect(Locator.text("Which branch?")).toExist()
				if (answerable) {
					yield* page.expect(HtmlLocator.role("checkbox", { name: "main" })).toExist()
					yield* page.expect(HtmlLocator.role("button", { name: "Answer" })).toBeDisabled()
					yield* page.expect(theirs).toBeAbsent()
				} else {
					yield* page.expect(theirs).toExist()
					yield* page.expect(HtmlLocator.role("button", { name: "Answer" })).toBeAbsent()
				}
			}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, host)), Effect.runPromise)
		}
	})

	it("shows anyone else what it waits on and whose yes it is, with nothing to answer", async () => {
		const { host, layer } = drawn(false)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCard, {})
			yield* page
				.expect(HtmlLocator.role("region", { name: "Waiting for Ada's approval" }))
				.toExist()
			yield* page.expect(Locator.text("Pi wants to run a command")).toExist()
			yield* page.expect(Locator.text("Only Ada: it's their session")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Allow" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Deny" })).toBeAbsent()
			yield* page.expect(HtmlLocator.label("Why not, told to Pi with a Deny")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, host)), Effect.runPromise)
	})
})

// SEEN on a real host: a turn's feed says it asks a moment before the host lists what it waits
// on. The card was read once, found nothing and stayed empty, so its person had nothing to press
// until they loaded the page again.
describe("the card, when the host is a moment behind the feed", () => {
	it("reads again until what the turn waits on is there", async () => {
		const { layer } = drawn(true)
		let reads = 0
		const host = Layer.mergeAll(
			CodeAsks.toLayer(
				Effect.succeed(() =>
					Effect.sync(() => ({
						asks: (reads += 1) === 1 ? [] : [shell],
						owner: ADA,
						answerable: true,
					})),
				),
			),
			AnswerCodeAsk.toLayer(Effect.succeed(() => Effect.void)),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCard, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Allow" })).toBeAbsent()
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("button", { name: "Allow" })).toExist()
			yield* page.expect(Locator.text("rm -rf build")).toExist()
		}).pipe(Effect.scoped, Effect.provide([layer, host, TestClock.layer()]), Effect.runPromise)
	})
})

describe("what an ask is for, in words", () => {
	it("says what each of the host's tools does, and any other by its name", () => {
		assert.deepStrictEqual(doingOf("bash"), { wants: "run a command", label: "Runs" })
		assert.deepStrictEqual(doingOf("write"), { wants: "write a file", label: "Writes" })
		assert.deepStrictEqual(doingOf("edit"), { wants: "edit a file", label: "Edits" })
		assert.deepStrictEqual(doingOf("delete"), { wants: "delete a file", label: "Deletes" })
		assert.deepStrictEqual(doingOf("copy_file"), { wants: "copy a file", label: "Copies" })
		assert.deepStrictEqual(doingOf("lookup"), { wants: "use lookup", label: "With" })
	})
})

describe("a connected server's form in a coding session", () => {
	const FORM: CodeAsk = {
		id: "sevt_f",
		tool: FORM_TOOL,
		input: "",
		form: {
			tool: "book",
			parts: [
				{
					key: "a",
					message: "Which seat?",
					fields: [{ id: "0-0", name: "seat", label: "Seat", required: true, kind: "text" }],
				},
			],
			from: "air.example.com",
			goesTo: "https://air.example.com/mcp",
		},
	}
	it("tells its page an answer is on its way, and that it was taken", () => {
		scene(
			true,
			(s) => {
				s.childEmit(FormCard, "form:sevt_f", { _tag: "Answering" })
					.emitted(HostAsksEvents.Answering())
					.childEmit(FormCard, "form:sevt_f", { _tag: "Answered" })
					.emitted(HostAsksEvents.Answered())
			},
			[FORM],
		)
	})
	it("offers anyone but its owner no field, and says whose it is", async () => {
		const layer = Layer.provideMerge(
			CodeAsks.toLayer(
				Effect.succeed(() => Effect.succeed({ asks: [FORM], owner: ADA, answerable: false })),
			),
			world().layer,
		)
		const FormStage = Html.component({
			name: "FormStage",
			model: Schema.Struct({}),
			message: StageMessage,
		}).make({
			init: () => ({}),
			update: ($) => $.model,
			view: (h) => HostAsks(h, { key: "asks", props: { session: SESSION, agent: "Pi" } }),
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(FormStage, {})
			yield* page.expect(Locator.text("air.example.com asks for a few details")).toExist()
			yield* page.expect(Locator.text("can answer: it's their session", { exact: false })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Send" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Decline" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
