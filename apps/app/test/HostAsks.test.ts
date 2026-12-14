import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Command } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { AnswerCodeAsk, CodeAsks } from "../src/CodeRun.ts"
import { doingOf, HostAsks, HostAsksEvents, READING_LENGTH, readingOf } from "../src/HostAsks.ts"
import { Approval } from "../src/ui/uicontext/components/Approval.ts"
import { BEA, StageMessage, world } from "./world.ts"

const SESSION = `code_${"a".repeat(32)}`
const ADA = "ada@example.com"
const people = [
	{ email: ADA, name: "Ada", state: "active", joinedAt: 1, invitedBy: null, invitedAt: null },
	{
		email: "ben@example.com",
		name: "Ben",
		state: "active",
		joinedAt: 1,
		invitedBy: ADA,
		invitedAt: 1,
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
	asks = [shell],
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

describe("a tool call's input, in a line", () => {
	it("reads the command, path or address it was given", () => {
		assert.strictEqual(
			readingOf(String.raw`{"command": "npm   test\n -- --run"}`),
			"npm test -- --run",
		)
		assert.strictEqual(readingOf('{"file_path": "src/app.ts", "content": "x"}'), "src/app.ts")
		assert.strictEqual(readingOf('{"url": "https://example.com"}'), "https://example.com")
	})

	it("reads anything else as compact JSON, or as it is when it isn't JSON", () => {
		assert.strictEqual(readingOf('{\n  "title": "Go"\n}'), '{"title":"Go"}')
		// the server cuts a long input, which leaves it no longer JSON
		assert.strictEqual(readingOf('{"command": "ls…'), '{"command": "ls…')
		assert.strictEqual(readingOf(""), "")
	})

	it("is cut to a length", () => {
		const long = readingOf(JSON.stringify({ command: "x".repeat(500) }))
		assert.strictEqual(long.length, READING_LENGTH)
		assert.isTrue(long.endsWith("…"))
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
) => {
	const { layer } = world((board) => {
		board.people.invite(ADA, person(BEA, 1))
		board.people.join(ADA, "Ada", person(ADA, 1))
	})
	const host = Layer.mergeAll(
		CodeAsks.toLayer(
			Effect.succeed(() => Effect.succeed({ asks: [shell], owner: ADA, answerable })),
		),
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
			yield* TestHost.settle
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
