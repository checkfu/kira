import { refusal } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Deferred, Effect } from "effect"
import { Router } from "effect/ui"
import type { HtmlPlay } from "effect/ui/html/testing"
import { HtmlLocator } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { BEA } from "./world.ts"
import type { Board } from "./boardApp.ts"
import {
	appLayer,
	CHAT,
	DIRECT,
	failuresIn,
	main,
	opened,
	overlays,
	seeded,
	standInBrowser,
} from "./boardApp.ts"

// A message sent, and the next one begun while the first is on its way, in every page with a
// message box, the whole app over a board: the box is empty and takes the next words the moment
// Send is pressed, the sent words show as on their way, and neither is lost whether the first is
// then taken or refused. One send is on its way at a time. The Composer's own scenes are
// ComposerSendsAtOnce.test.ts; these say each page wires it through. The send is held at the
// network's edge (`Held` in boardApp.ts): the board's MessagePost for a thread on the board, the
// server's words-to-the-host for a bot's chat or a coding session.

/** A coding session run on the agents' host (not a person's machine), started and running. */
const HOSTED = "code_hosted"

/** Where the words go: a thread on the board, or the agents' host (a bot's chat, a session). */
type Lands = "board" | "host"

/** Each page with a message box: its address, its box's name, where a send lands, and what more it needs. */
const PAGES: ReadonlyArray<
	readonly [name: string, at: string, box: string, lands: Lands, more: (board: Board) => void]
> = [
	["a channel", "/chat/c1", "Message the channel", "board", () => undefined],
	["a direct conversation", `/chat/${DIRECT}`, "Message Sam", "board", () => undefined],
	["an issue's thread", "/issue/KIR-1", "Write in the thread", "board", () => undefined],
	["a project's thread", "/project/p1", "Write in the thread", "board", () => undefined],
	["a row's thread", "/row/r1", "Write in the thread", "board", () => undefined],
	[
		"a doc's comments",
		"/doc/d1",
		"Write in the thread",
		"board",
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
		"host",
		(board) => {
			board.hosted.attach(CHAT, "run_1", 30)
			// its bot is waiting for its person: a message is sent, not queued behind a turn
			board.hosted.stood(CHAT, "idle", 31)
		},
	],
	[
		"a coding session on the agents' host",
		`/code/${HOSTED}`,
		"Message the agent",
		"host",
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

/** Why a send is refused here: the board's words and the server's alike. */
const WHY = "Not taken just now."

/** A send's answer, held until the test lets it go: taken, or refused; and how many were sent. */
const heldSend = () => {
	const answer = Deferred.makeUnsafe<void, ReturnType<typeof refusal>>()
	const asked = { times: 0 }
	return {
		asked,
		held: Effect.suspend(() => {
			asked.times += 1
			return Deferred.await(answer)
		}),
		take: Deferred.succeed(answer, undefined),
		refuse: Deferred.fail(answer, refusal("Unavailable", WHY)),
	}
}

/**
 * Waits out an answer that comes back through promises (the server's: its body read, then its
 * answer), settling the page after each turn of the browser's task queue: a few turns, enough for
 * the server's stand-in to read a request and answer it.
 */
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

/**
 * The page's message box of that name: a combobox where it offers people to mention (a thread on
 * the board), a plain text box where it does not (a bot's chat, a coding session).
 */
const boxNamed = (box: string) =>
	Locator.inside(
		main,
		Locator.make(`the box "${box}"`, (at) => [
			...Locator.all(at, HtmlLocator.role("combobox", { name: box })),
			...Locator.all(at, HtmlLocator.role("textbox", { name: box })),
		]),
	)

/**
 * The two messages: words no page draws by itself, so finding one on the page is finding it (a
 * plain "next" is in the keys sheet's "Move to the next region").
 */
const FIRST = "quokka"
const SECOND = "pangolin"

/** The sent words' line, while they are on their way. */
const onItsWay = Locator.inside(main, Locator.text("Sending…"))

const sendButton = Locator.inside(main, HtmlLocator.role("button", { name: "Send" }))

/** Sends the first message from the box with Send, and leaves the answer held. */
const sendFirst = <Model, Msg, Events, Props>(
	page: HtmlPlay.HtmlPlay<Model, Msg, Events, Props>,
	box: string,
) =>
	Effect.gen(function* () {
		yield* page.focus(boxNamed(box))
		yield* page.type(boxNamed(box), FIRST)
		yield* page.click(sendButton)
		yield* TestHost.settle
	})

/** Writes the next message while the first is on its way. */
const writeSecond = <Model, Msg, Events, Props>(
	page: HtmlPlay.HtmlPlay<Model, Msg, Events, Props>,
	box: string,
) => Effect.andThen(page.type(boxNamed(box), SECOND), TestHost.settle)

/** The whole app's page, as `opened` gives it. */
type Page = Effect.Success<typeof opened>

/** The page as a test opens it: at `at`, over `board`, its sends held by `send`. */
const run = <E>(
	at: string,
	board: Board,
	send: ReturnType<typeof heldSend>,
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

beforeEach(standInBrowser)
afterEach(() => {
	vi.unstubAllGlobals()
})

describe("a message sent, and the next begun while it is on its way, then taken", () => {
	for (const [name, at, box, lands, more] of PAGES) {
		it(`${name} at ${at}: the box takes the next at once, and keeps it once the first is taken`, async () => {
			const board = seeded()
			more(board)
			const send = heldSend()
			const heard: Array<string> = []
			await run(at, board, send, heard, (page) =>
				Effect.gen(function* () {
					const root = page.root.container
					const router = yield* Router.Router
					yield* sendFirst(page, box)
					// on its way: the box is empty and open, and the sent words show as on their way
					yield* page.expect(boxNamed(box)).toHaveValue("")
					yield* page.expect(onItsWay).toExist()
					yield* page.expect(Locator.inside(main, Locator.text(FIRST, { exact: false }))).toExist()
					const before = {
						url: router.location().url,
						open: overlays(root).length,
						pulse: board.pulse(),
					}
					yield* writeSecond(page, box)
					yield* page.expect(boxNamed(box)).toHaveValue(SECOND)
					assert.deepStrictEqual(
						{ url: router.location().url, open: overlays(root).length, pulse: board.pulse() },
						before,
						"typing ran no page command",
					)
					// taken: the line goes, the first is sent, and the next is still in the box
					yield* send.take
					yield* answered
					yield* page.expect(onItsWay).toBeAbsent()
					yield* page.expect(boxNamed(box)).toHaveValue(SECOND)
					if (lands === "board") {
						yield* page
							.expect(Locator.inside(main, Locator.text(FIRST, { exact: false })))
							.toExist()
					} else {
						assert.deepStrictEqual(heard, [FIRST])
					}
				}),
			)
		})
	}
})

describe("a message refused with the box still empty", () => {
	for (const [name, at, box, , more] of PAGES) {
		it(`${name} at ${at}: the words come back to the box, with why`, async () => {
			const board = seeded()
			more(board)
			const send = heldSend()
			await run(at, board, send, [], (page) =>
				Effect.gen(function* () {
					yield* sendFirst(page, box)
					yield* send.refuse
					yield* answered
					yield* page.expect(boxNamed(box)).toHaveValue(FIRST)
					yield* page.expect(onItsWay).toBeAbsent()
					yield* page.expect(Locator.inside(main, Locator.text(WHY, { exact: false }))).toExist()
				}),
			)
		})
	}
})

describe("a message refused while the next is written", () => {
	for (const [name, at, box, , more] of PAGES) {
		it(`${name} at ${at}: the box keeps the next, and the first is offered back`, async () => {
			const board = seeded()
			more(board)
			const send = heldSend()
			await run(at, board, send, [], (page) =>
				Effect.gen(function* () {
					yield* sendFirst(page, box)
					yield* writeSecond(page, box)
					yield* send.refuse
					yield* answered
					yield* page.expect(boxNamed(box)).toHaveValue(SECOND)
					yield* page.expect(Locator.inside(main, Locator.text(WHY, { exact: false }))).toExist()
					yield* page.expect(Locator.inside(main, Locator.text(FIRST, { exact: false }))).toExist()
					const putBack = Locator.inside(main, HtmlLocator.role("button", { name: "Put it back" }))
					yield* page.click(putBack)
					yield* TestHost.settle
					yield* page.expect(boxNamed(box)).toHaveValue(`${FIRST}\n${SECOND}`)
				}),
			)
		})
	}
})

describe("one message on its way at a time", () => {
	it("in a channel: Send and Enter wait for the answer, then send the next", async () => {
		const box = "Message the channel"
		const send = heldSend()
		await run("/chat/c1", seeded(), send, [], (page) =>
			Effect.gen(function* () {
				yield* sendFirst(page, box)
				yield* writeSecond(page, box)
				yield* page
					.expect(sendButton)
					.toHaveAttributes({ "aria-busy": "true", "aria-disabled": "true" })
				// Enter in the box, and Send pressed, while the first is on its way: nothing more is sent
				yield* Effect.exit(page.keydown(boxNamed(box), "Enter"))
				yield* Effect.exit(page.expectIgnored())
				yield* Effect.exit(page.click(sendButton))
				yield* Effect.exit(page.expectIgnored())
				yield* TestHost.settle
				assert.strictEqual(send.asked.times, 1, "one send on its way")
				yield* page.expect(boxNamed(box)).toHaveValue(SECOND)
				// answered: Send is ready, and sends the next
				yield* send.take
				yield* answered
				yield* page
					.expect(sendButton)
					.toHaveAttributes({ "aria-busy": false, "aria-disabled": false })
				yield* page.click(sendButton)
				yield* answered
				assert.strictEqual(send.asked.times, 2, "the next is sent once the first is answered")
				yield* page.expect(Locator.inside(main, Locator.text(SECOND, { exact: false }))).toExist()
			}),
		)
	})
})
