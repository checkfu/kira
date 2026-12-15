import { refusal } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Deferred, Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import type { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { Composer } from "../src/ui/uicontext/components/Composer.ts"
import {
	accepted,
	Outcome,
	pending,
	refused,
} from "../src/ui/uicontext/components/domain/Outcome.ts"
import { BEA } from "./world.ts"
import type { Board } from "./boardApp.ts"
import {
	appLayer,
	CHAT,
	DIRECT,
	failuresIn,
	main,
	opened,
	seeded,
	standInBrowser,
} from "./boardApp.ts"

// Messages written faster than they are taken: Enter (or Send) while one is on its way puts the
// box's words in a queue and empties the box at once. Once the one on its way is taken the next
// queued one goes, in order, one at a time. A refusal brings the refused words and every one
// queued behind them back to the box, in order, joined by blank lines: nothing is lost, nothing is
// sent out of order, and nothing is sent twice. The Composer's own scenes first, then each page
// with a message box, the whole app over a board.

// ---- the Composer alone ----

const Asked = UiSchema.TaggedEnum({
	Sent: { request: Schema.String, text: Schema.String, files: Schema.Array(Schema.String) },
	Answered: { refusal: Schema.NullOr(Schema.String) },
})

/** One send as the place got it: its words, and its files' names. */
const SentLine = Schema.Struct({ text: Schema.String, files: Schema.Array(Schema.String) })

/**
 * A place that sends what its box sends, one answer per press of an answer button (to the send on
 * its way), and lists every send it got, in the order it got them.
 */
const Stage = Html.component({
	name: "Stage",
	model: Schema.Struct({
		request: Schema.String,
		outcome: Schema.NullOr(Outcome),
		got: Schema.Array(SentLine),
	}),
	message: Asked,
}).make({
	init: () => ({ request: "", outcome: null, got: [] }),
	update: ($, message) =>
		Asked.match(message, {
			Sent: ({ request, text, files }) =>
				$.evolve({ request, outcome: pending(request), got: (got) => [...got, { text, files }] }),
			Answered: ({ refusal: why }) =>
				$.evolve({
					outcome: why === null ? accepted($.model.request) : refused($.model.request, why),
				}),
		}),
	view: (h, model) =>
		h.div.children(
			Composer(h, {
				key: "box",
				props: { label: "Message the channel", outcome: model.outcome, attachments: true },
				onEmit: (event) =>
					event._tag === "Sent"
						? Asked.Sent({
								request: event.request ?? "",
								text: event.text,
								files: (event.files ?? []).map((file) => file.name),
							})
						: undefined,
			}),
			h.button
				.key("accept")
				.attrs({ type: "button" })
				.on("click", Asked.Answered({ refusal: null }))
				.children("Answer: taken"),
			h.button
				.key("refuse")
				.attrs({ type: "button" })
				.on("click", Asked.Answered({ refusal: "The channel is archived." }))
				.children("Answer: refused"),
			h.ol
				.attrs({ "aria-label": "Got" })
				.children(
					model.got.map((line, index) =>
						h.li
							.key(String(index))
							.children(
								line.files.length === 0 ? line.text : `${line.text} [${line.files.join(", ")}]`,
							),
					),
				),
		),
})

const box = HtmlLocator.role("textbox", { name: "Message the channel" })
const takeIt = HtmlLocator.role("button", { name: "Answer: taken" })
const refuseIt = HtmlLocator.role("button", { name: "Answer: refused" })
const got = Locator.inside(HtmlLocator.role("list", { name: "Got" }), HtmlLocator.role("listitem"))

/** The sends the place got, in order, as their lines read. */
const gotLines = <Model, Msg, Events, Props>(page: HtmlPlay.HtmlPlay<Model, Msg, Events, Props>) =>
	page.root.all(got).map((node) => Locator.textOf(node))

/** Writes `words` in the box and presses Enter. */
const enter = <Model, Msg, Events, Props>(
	page: HtmlPlay.HtmlPlay<Model, Msg, Events, Props>,
	words: string,
) =>
	Effect.gen(function* () {
		yield* page.type(box, words)
		yield* page.keydown(box, "Enter")
		yield* TestHost.settle
	})

const answer = <Model, Msg, Events, Props>(
	page: HtmlPlay.HtmlPlay<Model, Msg, Events, Props>,
	button: typeof takeIt,
) => Effect.andThen(page.click(button), TestHost.settle)

describe("the message box, with messages written faster than they are taken", () => {
	it("empties at once for each, shows each as on its way, and sends them once each in order", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* enter(page, "one")
			yield* enter(page, "two")
			yield* enter(page, "three")
			yield* page.expect(box).toHaveValue("")
			// one on its way, two waiting behind it, each shown as the first is
			assert.deepStrictEqual(gotLines(page), ["one"])
			yield* page.expect(Locator.text("one")).toExist()
			yield* page.expect(Locator.text("two")).toExist()
			yield* page.expect(Locator.text("three")).toExist()
			yield* answer(page, takeIt)
			assert.deepStrictEqual(gotLines(page), ["one", "two"])
			yield* answer(page, takeIt)
			assert.deepStrictEqual(gotLines(page), ["one", "two", "three"])
			yield* answer(page, takeIt)
			assert.deepStrictEqual(gotLines(page), ["one", "two", "three"])
			yield* page.expect(Locator.text("Sending…")).toBeAbsent()
			yield* page.expect(box).toHaveValue("")
		}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise)
	})

	it("Send is ready while one is on its way: it queues, as Enter does", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			const send = HtmlLocator.role("button", { name: "Send" })
			yield* enter(page, "one")
			yield* page.type(box, "two")
			yield* TestHost.settle
			yield* page
				.expect(send)
				.toHaveAttributes({ "aria-busy": false, "aria-disabled": false, "data-look": "filled" })
			yield* page.click(send)
			yield* TestHost.settle
			yield* page.expect(box).toHaveValue("")
			yield* answer(page, takeIt)
			assert.deepStrictEqual(gotLines(page), ["one", "two"])
		}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise)
	})

	it("refused first: all three come back to the empty box, in order, and none was sent again", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* enter(page, "one")
			yield* enter(page, "two")
			yield* enter(page, "three")
			yield* answer(page, refuseIt)
			yield* page.expect(box).toHaveValue("one\n\ntwo\n\nthree")
			yield* page.expect(Locator.text("The channel is archived.")).toExist()
			yield* page.expect(Locator.text("Sending…")).toBeAbsent()
			assert.deepStrictEqual(gotLines(page), ["one"])
		}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise)
	})

	it("refused second: the first stays sent, and the second and third come back", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* enter(page, "one")
			yield* enter(page, "two")
			yield* enter(page, "three")
			yield* answer(page, takeIt)
			yield* answer(page, refuseIt)
			yield* page.expect(box).toHaveValue("two\n\nthree")
			assert.deepStrictEqual(gotLines(page), ["one", "two"])
		}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise)
	})

	it("refused with new words written: all of them are offered, and Put it back puts them first", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* enter(page, "one")
			yield* enter(page, "two")
			yield* page.type(box, "draft")
			yield* answer(page, refuseIt)
			yield* page.expect(box).toHaveValue("draft")
			yield* page.expect(Locator.text("Couldn't send: The channel is archived.")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Put it back" }))
			yield* TestHost.settle
			yield* page.expect(box).toHaveValue("one\n\ntwo\ndraft")
			assert.deepStrictEqual(gotLines(page), ["one"])
		}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise)
	})

	it("each queued message keeps its own attachments, sent with it and put back with it", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			const attach = (name: string) =>
				page.change(HtmlLocator.label("Attach files"), {
					files: [new File([name], name, { type: "text/plain" })],
				})
			yield* attach("a.txt")
			yield* enter(page, "one")
			yield* attach("b.txt")
			yield* enter(page, "two")
			yield* enter(page, "three")
			yield* attach("c.txt")
			yield* page.keydown(box, "Enter")
			yield* TestHost.settle
			yield* answer(page, takeIt)
			yield* answer(page, takeIt)
			assert.deepStrictEqual(gotLines(page), ["one [a.txt]", "two [b.txt]", "three"])
			// the third is on its way, the files-only fourth behind it: refused, both come back to the
			// box, the fourth's file with it, and neither was sent again
			yield* answer(page, refuseIt)
			yield* page.expect(box).toHaveValue("three")
			yield* page.expect(Locator.text("c.txt", { exact: false })).toExist()
			assert.deepStrictEqual(gotLines(page), ["one [a.txt]", "two [b.txt]", "three"])
		}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise)
	})
})

// ---- every page with a message box ----

/** A coding session run on the agents' host, started and running. */
const HOSTED = "code_hosted"

/** Where a send lands: a thread on the board (its home's type and id), or the agents' host. */
type Lands =
	| {
			readonly _tag: "Board"
			readonly homeType: "channel" | "issue" | "project" | "row" | "doc"
			readonly home: string
	  }
	| { readonly _tag: "Host" }

/** Each page with a message box: its address, its box's name, where a send lands, and what more it needs. */
const PAGES: ReadonlyArray<
	readonly [name: string, at: string, box: string, lands: Lands, more: (board: Board) => void]
> = [
	[
		"a channel",
		"/chat/c1",
		"Message the channel",
		{ _tag: "Board", homeType: "channel", home: "c1" },
		() => undefined,
	],
	[
		"a direct conversation",
		`/chat/${DIRECT}`,
		"Message Sam",
		{ _tag: "Board", homeType: "channel", home: DIRECT },
		() => undefined,
	],
	[
		"an issue's thread",
		"/issue/KIR-1",
		"Write in the thread",
		{ _tag: "Board", homeType: "issue", home: "issue_a" },
		() => undefined,
	],
	[
		"a project's thread",
		"/project/p1",
		"Write in the thread",
		{ _tag: "Board", homeType: "project", home: "p1" },
		() => undefined,
	],
	[
		"a row's thread",
		"/row/r1",
		"Write in the thread",
		{ _tag: "Board", homeType: "row", home: "r1" },
		() => undefined,
	],
	[
		"a doc's comments",
		"/doc/d1",
		"Write in the thread",
		{ _tag: "Board", homeType: "doc", home: "d1" },
		// a doc shows its comments once it has one
		(board) =>
			void board.messages.post(
				{ id: "m_doc", homeType: "doc", home: "d1", body: "Looks right" },
				person(BEA, 30),
				"k-m-doc",
			),
	],
	[
		"a bot's chat",
		`/bots/chats/${CHAT}`,
		"Message Max",
		{ _tag: "Host" },
		(board) => {
			board.hosted.attach(CHAT, "run_1", 30)
			board.hosted.stood(CHAT, "idle", 31)
		},
	],
	[
		"a coding session on the agents' host",
		`/code/${HOSTED}`,
		"Message the agent",
		{ _tag: "Host" },
		(board) => {
			const bea = person(BEA, Date.now())
			board.code.host(
				{ id: HOSTED, title: "Tidy up", prompt: "Tidy up", model: "model-one" },
				bea,
				"k-h1",
			)
			board.code.attach(HOSTED, "run_h1", bea, "k-h2")
		},
	],
]

const WHY = "Not taken just now."

/** Sends held at the network's edge, each until the test answers it by its place in line. */
const heldSends = () => {
	const answers: Array<Deferred.Deferred<void, ReturnType<typeof refusal>>> = []
	const answerAt = (index: number) => {
		const known = answers[index]
		if (known !== undefined) {
			return known
		}
		const made = Deferred.makeUnsafe<void, ReturnType<typeof refusal>>()
		answers[index] = made
		return made
	}
	const asked = { times: 0 }
	return {
		asked,
		held: Effect.suspend(() => {
			const index = asked.times
			asked.times += 1
			return Deferred.await(answerAt(index))
		}),
		take: (index: number) => Deferred.succeed(answerAt(index), undefined),
		refuse: (index: number) => Deferred.fail(answerAt(index), refusal("Unavailable", WHY)),
	}
}

/** Waits out an answer that comes back through promises, settling after each turn. */
const answered = Effect.repeat(
	Effect.andThen(
		Effect.promise(
			() =>
				new Promise<void>((done) => {
					setTimeout(done, 0)
				}),
		),
		TestHost.settle,
	),
	{ times: 9 },
)

/** The page's message box of that name: a combobox where it offers mentions, a text box where not. */
const boxNamed = (name: string) =>
	Locator.inside(
		main,
		Locator.make(`the box "${name}"`, (at) => [
			...Locator.all(at, HtmlLocator.role("combobox", { name })),
			...Locator.all(at, HtmlLocator.role("textbox", { name })),
		]),
	)

/** Words no page draws by itself. */
const WORDS = ["quokka", "pangolin", "axolotl"] as const

/** What landed of these words, in order: on the board's thread, or as the host heard them. */
const landed = (board: Board, lands: Lands, heard: ReadonlyArray<string>) =>
	(lands._tag === "Board"
		? board.messages.thread(lands.homeType, lands.home).map((m) => m.body)
		: heard
	).filter((words) => WORDS.some((word) => word === words))

/** The whole app's page, as `opened` gives it. */
type Page = Effect.Success<typeof opened>

const run = <E>(
	at: string,
	board: Board,
	send: ReturnType<typeof heldSends>,
	heard: Array<string>,
	body: (page: Page) => Effect.Effect<void, E, Router.Router | TestHost.TestHost>,
) =>
	Effect.gen(function* () {
		const page = yield* opened
		yield* body(page)
		const { log } = yield* TestHost.TestHost
		assert.strictEqual(failuresIn(log.entries()), "", `${at}: something failed`)
	}).pipe(
		Effect.scoped,
		Effect.provide(appLayer(at, { board, held: send.held, heard })),
		Effect.runPromise,
	)

/** Writes the three, each sent with Enter at once after the one before. */
const writeThree = (page: Page, name: string) =>
	Effect.gen(function* () {
		yield* page.focus(boxNamed(name))
		for (const words of WORDS) {
			yield* page.type(boxNamed(name), words)
			yield* page.keydown(boxNamed(name), "Enter")
			yield* TestHost.settle
		}
	})

beforeEach(standInBrowser)
afterEach(() => {
	vi.unstubAllGlobals()
})

describe("three messages sent fast, on every page with a message box", () => {
	for (const [name, at, box, lands, more] of PAGES) {
		it(`${name} at ${at}: each arrives once, in order, one on its way at a time`, async () => {
			const board = seeded()
			more(board)
			const send = heldSends()
			const heard: Array<string> = []
			await run(at, board, send, heard, (page) =>
				Effect.gen(function* () {
					yield* writeThree(page, box)
					yield* page.expect(boxNamed(box)).toHaveValue("")
					assert.strictEqual(send.asked.times, 1, "one on its way")
					for (const index of [0, 1, 2]) {
						yield* send.take(index)
						yield* answered
					}
					assert.strictEqual(send.asked.times, 3, "each sent once")
					assert.deepStrictEqual(landed(board, lands, heard), [...WORDS])
					yield* page.expect(boxNamed(box)).toHaveValue("")
				}),
			)
		})

		it(`${name} at ${at}: the first refused, all three come back to the box in order`, async () => {
			const board = seeded()
			more(board)
			const send = heldSends()
			const heard: Array<string> = []
			await run(at, board, send, heard, (page) =>
				Effect.gen(function* () {
					yield* writeThree(page, box)
					yield* send.refuse(0)
					yield* answered
					yield* page.expect(boxNamed(box)).toHaveValue(WORDS.join("\n\n"))
					yield* page.expect(Locator.inside(main, Locator.text(WHY, { exact: false }))).toExist()
					assert.strictEqual(send.asked.times, 1, "none sent after the refusal")
				}),
			)
		})

		it(`${name} at ${at}: the second refused, the first stays sent and two come back`, async () => {
			const board = seeded()
			more(board)
			const send = heldSends()
			const heard: Array<string> = []
			await run(at, board, send, heard, (page) =>
				Effect.gen(function* () {
					yield* writeThree(page, box)
					yield* send.take(0)
					yield* answered
					yield* send.refuse(1)
					yield* answered
					yield* page.expect(boxNamed(box)).toHaveValue(WORDS.slice(1).join("\n\n"))
					assert.strictEqual(send.asked.times, 2, "the third was never sent")
					if (lands._tag === "Board") {
						assert.deepStrictEqual(landed(board, lands, heard), [WORDS[0]])
					}
				}),
			)
		})
	}
})
