import { refusal } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Deferred, Effect } from "effect"
import { Router } from "effect/ui"
import type { HtmlPlay } from "effect/ui/html/testing"
import { HtmlLocator } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { BEA } from "./world.ts"
import type { Board } from "./WholeApp.ts"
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
} from "./WholeApp.ts"

// A message sent, and the next one begun while the first is on its way: in every page with a
// composer, the box is cleared and open to write in as soon as Send is pressed, and what is typed
// meanwhile is kept, whether the first is then taken or refused. The send is held at the network's
// edge (`Held` in WholeApp.ts): the board's MessagePost for a thread on the board, the server's
// words-to-the-host for a bot's chat or a coding session.

/** A coding session run on the agents' host (not a person's machine), started and running. */
const HOSTED = "code_hosted"

/** Who fixes it, and what fails today. */
const BOARD_AGENT =
	"Board agent: the box is not cleared while a send is on its way, and what is typed is dropped"

/** Where the words went: a thread on the board, or the agents' host (a bot's chat, a session). */
type Lands = "board" | "host"

/**
 * Each page with a composer, its box's name, where a send lands, what more the page needs on
 * the board, and who fixes it while it fails today. Today the box keeps the words and is read-only
 * until the answer comes, so what is typed meanwhile is dropped: the Board agent's Composer fix.
 */
const PAGES: ReadonlyArray<
	readonly [
		name: string,
		at: string,
		box: string,
		lands: Lands,
		more: (board: Board) => void,
		fails?: string,
	]
> = [
	["a channel", "/chat/c1", "Message the channel", "board", () => undefined, BOARD_AGENT],
	[
		"a direct conversation",
		`/chat/${DIRECT}`,
		"Message Sam",
		"board",
		() => undefined,
		BOARD_AGENT,
	],
	[
		"an issue's thread",
		"/issue/KIR-1",
		"Write in the thread",
		"board",
		() => undefined,
		BOARD_AGENT,
	],
	[
		"a project's thread",
		"/project/p1",
		"Write in the thread",
		"board",
		() => undefined,
		BOARD_AGENT,
	],
	["a row's thread", "/row/r1", "Write in the thread", "board", () => undefined, BOARD_AGENT],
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
		BOARD_AGENT,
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
		BOARD_AGENT,
	],
]

/** A send's answer, held until the test lets it go: taken, or refused as the board refuses. */
const heldSend = () => {
	const answer = Deferred.makeUnsafe<void, ReturnType<typeof refusal>>()
	return {
		held: Deferred.await(answer),
		take: Deferred.succeed(answer, undefined),
		refuse: Deferred.fail(answer, refusal("Unavailable")),
	}
}

/**
 * Waits out an answer that comes back through promises (the server's: its body read, then its
 * answer), settling the page after each turn of the browser's task queue: a few turns, enough for
 * the server's stand-in to read a request and answer it.
 */
const answered = Effect.repeat(
	Effect.andThen(
		Effect.promise(() => new Promise((done) => setTimeout(done, 0))),
		TestHost.settle,
	),
	{ times: 9 },
)

/**
 * The composer's box of that name in the page: a combobox where it offers people to mention (a
 * thread on the board), a plain text box where it does not (a bot's chat, a coding session).
 */
const boxNamed = (box: string) =>
	Locator.inside(
		main,
		Locator.make(`the box "${box}"`, (at) => [
			...HtmlLocator.queryAllByRole(at, "combobox", { name: box }),
			...HtmlLocator.queryAllByRole(at, "textbox", { name: box }),
		]),
	)

/** The box itself, as drawn now. */
const theBox = (root: TestHost.TestElement, box: string) => {
	const found = Locator.all(root, boxNamed(box))
	assert.lengthOf(found, 1, `one box named "${box}" in the page`)
	return found[0] as TestHost.TestElement
}

/**
 * The two messages: words no page draws by itself, so finding one on the page is finding it (a
 * plain "next" is in the keys sheet's "Move to the next region").
 */
const FIRST = "quokka"
const SECOND = "pangolin"

/** Sends the first message from the box with Send, and leaves the answer held. */
const sendFirst = (page: HtmlPlay.HtmlPlay<unknown, unknown, unknown, unknown>, box: string) =>
	Effect.gen(function* () {
		yield* page.focus(boxNamed(box))
		yield* page.type(boxNamed(box), FIRST)
		yield* page.click(Locator.inside(main, HtmlLocator.role("button", { name: "Send" })))
		yield* TestHost.settle
	})

/** Everything a person can read of the page: its words, and what each field holds. */
const readable = (root: TestHost.TestElement) =>
	[
		Locator.textOf(root),
		...Locator.all(
			root,
			Locator.make("a field", (at) => Locator.elements(at)),
		).flatMap((node) => {
			const value = node._tag === "Element" ? HtmlLocator.value(node) : undefined
			return value === undefined ? [] : [value]
		}),
	].join("\n")

beforeEach(standInBrowser)
afterEach(() => {
	vi.unstubAllGlobals()
})

describe("a message begun while another is sending is kept", () => {
	for (const [name, at, box, lands, more, owner] of PAGES) {
		const test = owner === undefined ? it : it.fails
		test(`${name} at ${at}${owner === undefined ? "" : ` (fails today: ${owner})`}`, async () => {
			const board = seeded()
			more(board)
			const send = heldSend()
			const said: Array<string> = []
			await Effect.gen(function* () {
				const page = yield* opened
				const root = page.root.container
				const router = yield* Router.Router
				yield* sendFirst(page, box)
				// on its way: the box is empty and open to write in
				const sending = theBox(root, box)
				assert.strictEqual(HtmlLocator.value(sending) ?? "", "", "the box is cleared at Send")
				assert.notProperty(sending.attrs, "readonly", "the box is open to write in")
				assert.notProperty(sending.attrs, "disabled", "the box is open to write in")
				const before = {
					url: router.location().url,
					open: overlays(root).length,
					pulse: board.pulse(),
				}
				yield* page.type(boxNamed(box), SECOND)
				yield* TestHost.settle
				assert.strictEqual(HtmlLocator.value(theBox(root, box)), SECOND, "what is typed is kept")
				assert.deepStrictEqual(
					{ url: router.location().url, open: overlays(root).length, pulse: board.pulse() },
					before,
					"typing ran nothing else",
				)
				// taken: the first is sent, and the next is still in the box
				yield* send.take
				yield* answered
				assert.strictEqual(HtmlLocator.value(theBox(root, box)), SECOND, "the next is still there")
				if (lands === "board") {
					yield* page.expect(Locator.inside(main, Locator.text(FIRST))).toExist()
				} else {
					assert.deepStrictEqual(said, [FIRST])
				}
				const { log } = yield* TestHost.TestHost
				assert.strictEqual(failuresIn(log.entries()), "")
			}).pipe(
				Effect.scoped,
				Effect.provide(appLayer(at, { board, held: send.held, heard: said })),
				Effect.runPromise,
			)
		})
	}
})

describe("a message refused while the next is begun loses neither", () => {
	it.fails(`in a channel (fails today: ${BOARD_AGENT})`, async () => {
		const board = seeded()
		const send = heldSend()
		await Effect.gen(function* () {
			const page = yield* opened
			const root = page.root.container
			yield* sendFirst(page, "Message the channel")
			yield* page.type(boxNamed("Message the channel"), SECOND)
			yield* TestHost.settle
			yield* send.refuse
			yield* answered
			// each is in the box, or offered back where it can be seen: wherever the fix puts it
			const shown = readable(root)
			assert.include(shown, FIRST, "the refused message is not lost")
			assert.include(shown, SECOND, "the message begun is not lost")
		}).pipe(
			Effect.scoped,
			Effect.provide(appLayer("/chat/c1", { board, held: send.held })),
			Effect.runPromise,
		)
	})
})
