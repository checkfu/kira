import type { RunShown } from "@kira/board/RunWords"
import { Effect, Layer, Option, Queue, Schema, Stream } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { pickedWords, pickIn, Picking } from "../src/SessionPick.ts"
import type { PickHeard } from "../src/SessionPick.ts"
import { PreviewEvents, PreviewPanel, previewPath, wentTo } from "../src/SessionPreview.ts"
import { CodeRunOf, RunLogOf } from "../src/SessionRun.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

// The app a session runs, framed beside its conversation. Nothing answers here: what is checked is
// where the frame is pointed.

/** What the message box was given. */
const given: Array<string> = []

const Stage = Html.component({
	name: "Stage",
	props: Schema.Struct({ up: Schema.optionalKey(Schema.Boolean) }),
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				PreviewPanel(h, {
					key: "p",
					props: {
						id: "code_one",
						machine: "Studio",
						up: h.props.up ?? true,
						writes: true,
					},
					onEmit: (event) =>
						PreviewEvents.match(event, {
							Picked: ({ text }) => {
								given.push(text)
								return undefined
							},
						}),
				}),
		}),
})

const GOING: RunShown = {
	script: "bun dev",
	run: { id: "run_one", stopping: false, state: { _tag: "Going", port: 39_400 }, shared: false },
	instead: null,
	yours: true,
	away: false,
}
const layerOf = (
	ports: ReadonlyArray<number>,
	shown = GOING,
	/** where it answers after that */
	later: Stream.Stream<ReadonlyArray<number>> = Stream.never,
) =>
	Layer.mergeAll(
		world().layer,
		CodeRunOf.toLayer(Effect.succeed(() => Effect.succeed(shown))),
		RunLogOf.toLayer(
			Effect.succeed(() =>
				Stream.concat(Stream.succeed(ports), later).pipe(
					Stream.map((open) => ({
						from: 0,
						lines: [],
						going: true,
						ports: open.map((port) => ({ port, kept: port >= 39_400 && port < 39_410 })),
						gone: false,
						trouble: null,
					})),
				),
			),
		),
	)
/** What someone else's page is told of it. */
const theirs = (shared: boolean) => ({
	...GOING,
	run: GOING.run === null ? null : { ...GOING.run, shared },
	yours: false,
	away: true,
})
const button = (name: string) => HtmlLocator.role("button", { name })
const frame = Locator.tag("iframe")
const path = HtmlLocator.role("textbox", { name: "Path" })

describe("the app a session runs, beside its conversation", () => {
	it("opens a path from its bar, goes back and forward, and stays on localhost", async () => {
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.expect(frame).toHaveAttribute("src", "http://localhost:39400/")
			yield* play.expect(button("Back")).toBeDisabled()
			yield* play.type(path, "/login?next=1")
			yield* play.submit(Locator.tag("form"))
			yield* play.expect(frame).toHaveAttribute("src", "http://localhost:39400/login?next=1")
			yield* play.click(button("Back"))
			yield* play.expect(frame).toHaveAttribute("src", "http://localhost:39400/")
			yield* play.click(button("Forward"))
			yield* play.type(path, "https://example.com/")
			yield* play.submit(Locator.tag("form"))
			yield* play.expect(frame).toHaveAttribute("src", "http://localhost:39400/login?next=1")
			yield* play
				.expect(Locator.text("Only this app's own addresses open here, as on localhost:39400."))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layerOf([39_400])), Effect.runPromise)
	})

	it("shows another port once it is picked, from its first page", async () => {
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.click(HtmlLocator.role("radio", { name: "5173" }))
			yield* play.expect(frame).toHaveAttribute("src", "http://localhost:5173/")
		}).pipe(Effect.scoped, Effect.provide(layerOf([39_400, 5173])), Effect.runPromise)
	})

	it("shows it through kira where it has a domain, and another port only at a press", async () => {
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			const through = "/api/code/sessions/code_one/run/run_one/preview?port="
			yield* play.expect(frame).toHaveAttribute("src", `${through}39400&to=%2F`)
			yield* play.click(HtmlLocator.role("radio", { name: "5173" }))
			yield* play.expect(frame).toBeAbsent()
			yield* play.expect(button("Pick")).toBeAbsent()
			yield* play.click(button("Show port 5173"))
			yield* play.expect(frame).toHaveAttribute("src", `${through}5173&to=%2F&picked=yes`)
			yield* play.click(HtmlLocator.role("radio", { name: "This computer" }))
			yield* play.expect(frame).toHaveAttribute("src", "http://localhost:5173/")
			yield* play.expect(button("Pick")).toExist()
			yield* play.click(HtmlLocator.role("radio", { name: "39400" }))
			yield* play.expect(frame).toHaveAttribute("src", "http://localhost:39400/")
		}).pipe(
			Effect.scoped,
			Effect.provide(layerOf([5173, 39_400], { ...GOING, away: true })),
			Effect.runPromise,
		)
	})

	it("shows someone else the port kept for it, once it is shared, and nothing before", async () => {
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.expect(Locator.text("This isn't shared with you")).toExist()
			yield* play.expect(frame).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layerOf([], theirs(false))), Effect.runPromise)
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.expect(frame).toExist()
			yield* play.expect(button("Stop sharing")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layerOf([], theirs(true))), Effect.runPromise)
	})

	it("has someone else pick of more than one port that answers, and says where none does yet", async () => {
		const answering = (answers: ReadonlyArray<number>) => {
			const told = theirs(true)
			return { ...told, run: told.run === null ? null : { ...told.run, answers } }
		}
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.expect(frame).toHaveAttribute("src", /port=39401&/u)
			yield* play.click(HtmlLocator.role("radio", { name: "39403" }))
			yield* play.expect(frame).toHaveAttribute("src", /port=39403&to=%2F$/u)
		}).pipe(
			Effect.scoped,
			Effect.provide(layerOf([], answering([39_401, 39_403]))),
			Effect.runPromise,
		)
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.expect(Locator.text("It answers on no port yet")).toExist()
			yield* play.expect(frame).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layerOf([], answering([]))), Effect.runPromise)
	})

	it("shows someone else nothing at their own localhost, nor while its machine is offline", async () => {
		// their own localhost is not the app, though it was shared while kira had a domain for it
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.expect(Locator.text("This isn't shared with you")).toExist()
			yield* play.expect(frame).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(layerOf([], { ...theirs(true), away: false })),
			Effect.runPromise,
		)
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, { up: false })
			yield* play.expect(Locator.text("Studio is offline")).toExist()
			yield* play.expect(frame).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layerOf([], theirs(true))), Effect.runPromise)
	})

	it("tells its owner that members are not shown a port that was not kept for the session", async () => {
		const shared = {
			...GOING,
			run: GOING.run === null ? null : { ...GOING.run, shared: true },
			away: true,
		}
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play
				.expect(Locator.text("Members can open this while it runs", { exact: false }))
				.toExist()
			yield* play.click(HtmlLocator.role("radio", { name: "5173" }))
			yield* play
				.expect(
					Locator.text("Members are shown only the ports kept for this session", { exact: false }),
				)
				.toExist()
			yield* play
				.expect(Locator.text("Members can open this while it runs", { exact: false }))
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layerOf([5173, 39_400], shared)), Effect.runPromise)
	})

	it("frames nothing until the app answers, or once it has stopped", async () => {
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.expect(Locator.text("It answers on no port yet")).toExist()
			yield* play.expect(frame).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layerOf([])), Effect.runPromise)
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.expect(Locator.text("The app isn't running")).toExist()
			yield* play.expect(frame).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(layerOf([39_400], { ...GOING, run: null })),
			Effect.runPromise,
		)
	})

	it("doesn't say the app isn't running where that couldn't be read", async () => {
		const unread = CodeRunOf.toLayer(
			Effect.succeed(() => Effect.fail("Its machine did not answer in time.")),
		)
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.expect(Locator.text("Its machine did not answer in time.")).toExist()
			yield* play.expect(Locator.text("The app isn't running")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([layerOf([39_400]), unread]), Effect.runPromise)
	})
})

const SAVE = {
	selector: "main > button#save",
	tag: "button",
	html: '<button id="save">Save</button>',
	text: "Save",
	styles: [["color", "rgb(0, 0, 0)"]],
	source: "src/Save.tsx:12",
	path: "/settings",
} as const

describe("pointing at an element of the app", () => {
	it("frames the app where it is shown to pick from, and gives the box one pick a press", async () => {
		given.length = 0
		let heard: Queue.Queue<PickHeard> | undefined
		const asked: Array<number> = []
		const picks = Layer.succeed(Picking, {
			pick: ({ port }) =>
				Stream.unwrap(
					Effect.map(Queue.unbounded<PickHeard>(), (queue) => {
						asked.push(port)
						heard = queue
						return Stream.fromQueue(queue)
					}),
				),
		})
		const says = (said: PickHeard) =>
			Effect.sync(() => void (heard !== undefined && Queue.offerUnsafe(heard, said)))
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.click(button("Pick"))
			yield* play.expect(frame).toHaveAttribute("src", "http://localhost:39400/")
			yield* says({ _tag: "Shown", port: 50_001 })
			yield* play.expect(frame).toHaveAttribute("src", "http://localhost:50001/")
			yield* says({ _tag: "Picked", picked: SAVE })
			yield* play.expect(frame).toHaveAttribute("src", "http://localhost:39400/")
			yield* play.expect(Locator.text("Last pick · button “Save”", { exact: false })).toExist()
			assert.deepStrictEqual(asked, [39_400])
			assert.deepStrictEqual(given, [pickedWords(SAVE, 39_400)])
			yield* play.click(HtmlLocator.role("radio", { name: "39401" }))
			yield* play.expect(Locator.text("button “Save”", { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([layerOf([39_400, 39_401]), picks]), Effect.runPromise)
	})

	it("frames it through kira where it is shown so, still at the app's own address", async () => {
		const asked: Array<boolean> = []
		const picks = Layer.succeed(Picking, {
			pick: ({ away }) => {
				asked.push(away)
				return Stream.concat(
					Stream.succeed<PickHeard>({ _tag: "Shown", port: 50_001 }),
					Stream.never,
				)
			},
		})
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			const through = "/api/code/sessions/code_one/run/run_one/preview?port=39400&to=%2F"
			yield* play.expect(frame).toHaveAttribute("src", through)
			yield* play.click(button("Pick"))
			yield* play.expect(frame).toHaveAttribute("src", `${through}&pick=50001`)
			yield* play.click(HtmlLocator.role("radio", { name: "This computer" }))
			yield* play.expect(frame).toHaveAttribute("src", "http://localhost:39400/")
			assert.deepStrictEqual(asked, [true])
		}).pipe(
			Effect.scoped,
			Effect.provide([layerOf([39_400], { ...GOING, away: true }), picks]),
			Effect.runPromise,
		)
	})

	it("is off once the app it was pressed for is not the one shown, and one press turns it on again", async () => {
		const asked: Array<number> = []
		const picks = Layer.succeed(Picking, {
			pick: ({ port }) => {
				asked.push(port)
				return Stream.concat(
					Stream.succeed<PickHeard>({ _tag: "Shown", port: port + 10_000 }),
					Stream.never,
				)
			},
		})
		// made as the page reads it: a play waits for what the page's own fibers do, and no other's
		let moved: Queue.Queue<ReadonlyArray<number>> | undefined
		const later = Stream.unwrap(
			Effect.map(Queue.unbounded<ReadonlyArray<number>>(), (queue) => {
				moved = queue
				return Stream.fromQueue(queue)
			}),
		)
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.click(button("Pick"))
			yield* play.expect(frame).toHaveAttribute("src", "http://localhost:49400/")
			yield* play.expect(button("Pick")).toHaveAttribute("aria-pressed", "true")
			yield* Effect.sync(() => void (moved !== undefined && Queue.offerUnsafe(moved, [39_401])))
			yield* play.expect(frame).toHaveAttribute("src", "http://localhost:39401/")
			yield* play.expect(button("Pick")).toHaveAttribute("aria-pressed", "false")
			yield* play.click(button("Pick"))
			yield* play.expect(frame).toHaveAttribute("src", "http://localhost:49401/")
			assert.deepStrictEqual(asked, [39_400, 39_401])
		}).pipe(
			Effect.scoped,
			Effect.provide([layerOf([39_400], GOING, later), picks]),
			Effect.runPromise,
		)
	})

	it("hears it only from where the app is shown, with the token of that press, and whole", () => {
		const from = { port: 50_001, token: "t1", origin: null }
		const data = { kira: "picked", token: "t1", picked: SAVE }
		const origin = "http://localhost:50001"
		assert.isTrue(Option.isSome(pickIn({ origin, data }, from)))
		assert.isTrue(Option.isSome(pickIn({ origin, data: { ...data, picked: null } }, from)))
		for (const [why, other] of [
			["another address", { origin: "http://localhost:39400", data }],
			["another token", { origin, data: { ...data, token: "t0" } }],
			["another shape", { origin, data: { ...data, picked: { tag: "button" } } }],
			["too much", { origin, data: { ...data, picked: { ...SAVE, html: "x".repeat(5000) } } }],
			["a word of the app's own", { origin, data: "hello" }],
		] as const) {
			assert.isTrue(Option.isNone(pickIn(other, from)), why)
		}
		// through kira it is the app's own address there, and nothing on this computer
		const through = { ...from, origin: "https://39400-a.previews.example" }
		assert.isTrue(Option.isSome(pickIn({ origin: through.origin, data }, through)))
		assert.isTrue(Option.isNone(pickIn({ origin, data }, through)))
	})
})

it("reads an address in the bar as a path of this port, or as somewhere else", () => {
	for (const [typed, read] of [
		["", "/"],
		["login", "/login"],
		["/a?b=c#d", "/a?b=c#d"],
		["localhost:39400/x", "/x"],
		["http://localhost:39400/x", "/x"],
		["localhost:5173/x", undefined],
		["//evil.example/x", undefined],
		[String.raw`/\evil.example/x`, undefined],
		["javascript:alert(1)", undefined],
	] as const) {
		assert.strictEqual(previewPath(typed, 39_400), read, typed)
	}
})

it("lets go of what was ahead when the bar goes somewhere new", () => {
	const looked = {
		port: null,
		trail: ["/", "/a", "/b"],
		at: 1,
		width: "fit",
		here: false,
	} as const
	assert.deepInclude(wentTo(looked, "/c"), {
		trail: ["/", "/a", "/c"],
		at: 2,
	})
})
