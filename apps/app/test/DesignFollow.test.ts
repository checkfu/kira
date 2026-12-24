import { FIRST_PAGE } from "@kira/board/Designs"
import { SAID_LIMIT } from "@kira/board/LiveLine"
import { person } from "@kira/board/Values"
import { Deferred, Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import type { Play } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DesignPage } from "../src/design/DesignPage.ts"
import {
	Following,
	fitting,
	followedNow,
	ledTo,
	ledToFrame,
	pointsHeard,
	stillHere,
	viewSaid,
} from "../src/design/Follow.ts"
import { FIRST_VIEW } from "../src/design/Stage.ts"
import { Track } from "../src/design/StageTrack.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Going where someone else on the design goes, and a few words said at the pointer.

const ADA = "ada@example.com"
const STAGE = { width: 1000, height: 600 }

const File = Html.component({
	name: "File",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						Toaster(h, { children: [DesignPage(h, { key: "page", props: { id: "f" } })] }),
				}),
		}),
})

const seeded = (edits: Effect.Effect<void> | null = null) =>
	world(
		(board) => {
			board.docs.create({ id: "f", kind: "design", title: "Home screen" }, person(BEA, 2), "k1")
			board.designs.edit(
				"f",
				0,
				[
					{
						id: "o1",
						_tag: "AddLayer",
						layer: "card",
						kind: "frame",
						home: { page: FIRST_PAGE },
						place: "i",
						name: "Card",
					},
				],
				person(BEA, 4),
			)
		},
		[],
		undefined,
		null,
		[],
		null,
		edits,
	)

type Seeded = ReturnType<typeof seeded>
const start = () => HtmlPlay.make(File, {})

/** The design open here and to Ada, the stage measured. */
const together = (
	seed: Seeded,
	work: (
		page: Effect.Success<ReturnType<typeof start>>,
		ada: (
			at: unknown,
		) => Effect.Effect<unknown, Effect.Error<typeof TestHost.settle>, TestHost.TestHost>,
	) => Effect.Effect<void, Play.StepError, TestHost.TestHost>,
) =>
	Effect.gen(function* () {
		const page = yield* start()
		yield* page.expect(HtmlLocator.role("button", { name: "Card" })).toExist()
		yield* page.mounted(Track, { _tag: "Viewed", ...STAGE, all: null })
		yield* seed.here("f", [ADA, BEA])
		yield* TestHost.settle
		yield* work(page, (at) =>
			seed.points("f", { from: ADA, tab: 1, at }).pipe(Effect.andThen(TestHost.settle)),
		)
	}).pipe(Effect.scoped, Effect.provide(seed.layer), Effect.runPromise)

const point = { page: FIRST_PAGE, x: 10, y: 20, layer: null }
/** What this page last told the others. */
const told = (seed: Seeded) => seed.sent.at(-1)?.at

describe("where someone leads", () => {
	it("is all of what they see, about the same middle, at this stage's own size", () => {
		const points = pointsHeard([], { from: ADA, tab: 1 }, { ...point, view: [100, 50, 2000, 600] })
		assert.deepStrictEqual(ledTo(points, ADA, STAGE), {
			page: FIRST_PAGE,
			camera: { x: 100, y: -250, zoom: 0.5 },
		})
		assert.isUndefined(ledTo(points, BEA, STAGE))
		assert.isUndefined(ledTo(points, ADA, null))
	})

	it("stands while a page leaves it out, until that page shows another of the design's", () => {
		const seen = { ...point, view: [0, 0, 10, 10] as const }
		const points = pointsHeard([], { from: ADA, tab: 1 }, seen)
		assert.deepStrictEqual(
			pointsHeard(points, { from: ADA, tab: 1 }, point)[0]?.view,
			[0, 0, 10, 10],
		)
		assert.isUndefined(
			pointsHeard(points, { from: ADA, tab: 1 }, { ...point, page: "two" })[0]?.view,
		)
		assert.deepStrictEqual(pointsHeard(points, { from: ADA, tab: 1 }, null), [])
	})

	it("is followed only while the view is where it was led", () => {
		const camera = { x: 1, y: 2, zoom: 1 }
		const following = Following.Person({ person: ADA, page: "one", camera })
		assert.strictEqual(followedNow(following, { page: "one", camera }), following)
		assert.isNull(followedNow(following, { page: "two", camera }))
		assert.isNull(followedNow(following, { page: "one", camera: { ...camera, x: 3 } }))
		assert.isNull(followedNow(null, { page: "one", camera }))
	})

	it("is told within one message's room: what is shown goes first, the point never", () => {
		const view = viewSaid({ x: 0.123, y: 0, zoom: 1 }, STAGE) ?? [0, 0, 0, 0]
		assert.deepStrictEqual(view, [0.1, 0, 1000, 600])
		const gesture = { layer: "card", styles: { width: "x".repeat(120) } }
		const full = { ...point, view, words: "hello", gesture }
		assert.strictEqual(fitting(full), full)
		const long = { ...full, words: "w".repeat(60) }
		assert.isUndefined(fitting(long).view)
		assert.deepStrictEqual(fitting(long).gesture, gesture)
		const longest = fitting({
			...full,
			gesture: { layer: "card", styles: { width: "x".repeat(400) } },
		})
		assert.isNull(longest.gesture)
		assert.strictEqual(longest.words, "hello")
		assert.isAtMost(JSON.stringify({ at: longest }).length, SAID_LIMIT)
	})
})

describe("where a bot at work leads", () => {
	const camera = { x: 0, y: 0, zoom: 1 }
	const following = Following.Bot({ bot: "agent_1", frame: null, page: "one", camera })
	const box = { x: 1200, y: 100, width: 400, height: 300 }

	it("is all of the frame it is in, once, until that is another or has outgrown the view", () => {
		const to = ledToFrame(following, { frame: "card", box }, STAGE)
		assert.deepStrictEqual(to, { x: 900, y: -50, zoom: 1 })
		const there = { ...following, frame: "card", camera: to ?? camera }
		const inView = { ...box, x: 300, y: 150 }
		assert.isUndefined(ledToFrame(there, { frame: "card", box: inView }, STAGE))
		assert.isDefined(ledToFrame(there, { frame: "other", box: inView }, STAGE))
		const grown = ledToFrame(there, { frame: "card", box: { ...inView, height: 1008 } }, STAGE)
		assert.strictEqual(grown?.zoom, 0.5)
	})

	it("ends with the bot's work, and a person's with their leaving", () => {
		assert.strictEqual(stillHere(following, [], [{ bot: "agent_1" }]), following)
		assert.isNull(stillHere(following, ["agent_1"], []))
		const person = Following.Person({ person: ADA, page: "one", camera })
		assert.strictEqual(stillHere(person, [ADA], []), person)
		assert.isNull(stillHere(person, [BEA], [{ bot: ADA }]))
	})
})

describe("following a bot at work", () => {
	const follow = HtmlLocator.role("button", { name: "Follow Claude, working" })
	const canvas = HtmlLocator.role("application", { name: "Canvas" })
	const bot = { here: "f", bot: "agent_1", name: "Claude", mark: "blob-orange", done: false }
	const wheel = { _tag: "ScrolledWheel", x: 0, y: 0, dx: 10, dy: 0, zoom: false } as const
	const led = (frame: string, width: number) =>
		({ _tag: "MeasuredLed", frame, box: { x: 2000, y: 0, width, height: 100 } }) as const

	it("goes to the frame it is in, then to a new one on another page once that is read", async () => {
		const seed = seeded()
		await together(seed, (page) =>
			Effect.gen(function* () {
				yield* seed.work({ ...bot, layers: ["card"] })
				yield* TestHost.settle
				yield* page.click(follow)
				yield* page.expect(follow).toHaveAttribute("aria-pressed", "true")
				yield* page.expect(canvas).toHaveAttribute("data-led", "card")
				yield* page.mounted(Track, led("card", 1808))
				yield* page.expect(HtmlLocator.role("button", { name: /50%/u })).toExist()
				yield* page.expect(follow).toHaveAttribute("aria-pressed", "true")
				yield* seed.work({ ...bot, layers: ["fresh"] })
				yield* TestHost.settle
				seed.board.designs.edit(
					"f",
					0,
					[
						{ id: "p2", _tag: "AddPage", page: "two", name: "Page 2", place: "z" },
						{
							id: "p3",
							_tag: "AddLayer",
							layer: "fresh",
							kind: "frame",
							home: { page: "two" },
							place: "i",
							name: "Fresh",
						},
					],
					person(ADA, 6),
				)
				yield* seed.nudge("f")
				yield* TestHost.settle
				yield* page.expect(HtmlLocator.role("button", { name: "Card" })).toBeAbsent()
				yield* page.expect(canvas).toHaveAttribute("data-led", "fresh")
				yield* page.expect(follow).toHaveAttribute("aria-pressed", "true")
			}),
		)
	})

	it("stops when the view is moved, at Escape, and when the bot is done", async () => {
		const seed = seeded()
		await together(seed, (page) =>
			Effect.gen(function* () {
				yield* seed.work({ ...bot, layers: ["card"] })
				yield* TestHost.settle
				yield* page.click(follow)
				yield* page.mounted(Track, wheel)
				yield* page.expect(follow).toHaveAttribute("aria-pressed", "false")
				yield* page.mounted(Track, led("card", 1808))
				yield* page.expect(HtmlLocator.role("button", { name: /100%/u })).toExist()
				yield* page.click(follow)
				yield* page.press("Escape")
				yield* page.expect(follow).toHaveAttribute("aria-pressed", "false")
				yield* page.click(follow)
				yield* seed.work({ ...bot, layers: [], done: true })
				yield* TestHost.settle
				yield* page.expect(follow).toBeAbsent()
				// back at work, it is not followed again unasked
				yield* seed.work({ ...bot, layers: ["card"] })
				yield* TestHost.settle
				yield* page.expect(follow).toHaveAttribute("aria-pressed", "false")
			}),
		)
	})
})

describe("following someone on a design", () => {
	const follow = HtmlLocator.role("button", { name: `Follow ${ADA}` })
	const card = HtmlLocator.role("button", { name: "Card" })

	it("goes where they go, until the view is moved", async () => {
		const seed = seeded()
		await together(seed, (page, ada) =>
			Effect.gen(function* () {
				yield* ada({ ...point, view: [100, 50, 2000, 600] })
				yield* page.click(follow)
				yield* page.expect(follow).toHaveAttribute("aria-pressed", "true")
				yield* page.expect(HtmlLocator.role("button", { name: /50%/u })).toExist()
				yield* ada({ ...point, view: [0, 0, 4000, 600] })
				yield* page.expect(HtmlLocator.role("button", { name: /25%/u })).toExist()
				yield* page.mounted(Track, {
					_tag: "ScrolledWheel",
					x: 0,
					y: 0,
					dx: 10,
					dy: 0,
					zoom: false,
				})
				yield* page.expect(follow).toHaveAttribute("aria-pressed", "false")
				yield* ada({ ...point, view: [0, 0, 1000, 600] })
				yield* page.expect(HtmlLocator.role("button", { name: /25%/u })).toExist()
			}),
		)
	})

	// KIR-639: the page and the news that they went to it come apart, in either order
	const added = (seed: Seeded) =>
		seed.board.designs.edit(
			"f",
			0,
			[{ id: "p2", _tag: "AddPage", page: "two", name: "Page 2", place: "z" }],
			person(ADA, 6),
		)
	const onTwo = { ...point, page: "two", view: [0, 0, 4000, 600] }

	it("goes with them to a page they just added, read here after the news that they moved", async () => {
		const seed = seeded()
		await together(seed, (page, ada) =>
			Effect.gen(function* () {
				yield* ada({ ...point, view: [0, 0, 1000, 600] })
				yield* page.click(follow)
				yield* ada(onTwo)
				yield* page.expect(card).toExist()
				yield* page.expect(follow).toHaveAttribute("aria-pressed", "true")
				added(seed)
				yield* seed.nudge("f")
				yield* TestHost.settle
				yield* page.expect(card).toBeAbsent()
				yield* page.expect(HtmlLocator.role("button", { name: /25%/u })).toExist()
				yield* page.expect(follow).toHaveAttribute("aria-pressed", "true")
			}),
		)
	})

	it("goes with them to a page they just added, read here before that news", async () => {
		const seed = seeded()
		await together(seed, (page, ada) =>
			Effect.gen(function* () {
				yield* ada({ ...point, view: [0, 0, 1000, 600] })
				yield* page.click(follow)
				added(seed)
				yield* seed.nudge("f")
				yield* TestHost.settle
				yield* page.expect(card).toExist()
				yield* ada(onTwo)
				yield* page.expect(card).toBeAbsent()
				yield* page.expect(follow).toHaveAttribute("aria-pressed", "true")
			}),
		)
	})

	it("leaves one who moved the view where they are when that page is read", async () => {
		const seed = seeded()
		await together(seed, (page, ada) =>
			Effect.gen(function* () {
				yield* ada({ ...point, view: [0, 0, 1000, 600] })
				yield* page.click(follow)
				yield* ada(onTwo)
				yield* page.mounted(Track, {
					_tag: "ScrolledWheel",
					x: 0,
					y: 0,
					dx: 10,
					dy: 0,
					zoom: false,
				})
				added(seed)
				yield* seed.nudge("f")
				yield* TestHost.settle
				yield* page.expect(card).toExist()
			}),
		)
	})

	it("tells the others of a page added here, once it is the one shown", async () => {
		// the page is made at once, and the canvas read after it is slow to answer
		const answered = Deferred.makeUnsafe<void>()
		const asks = { pressed: false, after: 0 }
		const seed = seeded(
			Effect.suspend(() => {
				asks.after += asks.pressed ? 1 : 0
				return asks.after > 1 ? Deferred.await(answered) : Effect.void
			}),
		)
		await together(seed, (page) =>
			Effect.gen(function* () {
				asks.pressed = true
				yield* page.click(HtmlLocator.role("button", { name: "Add a page" }))
				yield* page.expect(card).toExist()
				yield* Deferred.succeed(answered, undefined)
				yield* TestHost.settle
				yield* page.expect(card).toBeAbsent()
				const pages = [...seed.board.designs.canvas("f").pages.keys()]
				assert.strictEqual(pages.length, 2)
				assert.deepInclude(told(seed), { page: pages.find((id) => id !== FIRST_PAGE) })
			}),
		)
	})

	it("stops at Escape, with what is picked left picked", async () => {
		const seed = seeded()
		await together(seed, (page) =>
			Effect.gen(function* () {
				yield* page.click(card)
				yield* page.click(follow)
				yield* page.expect(follow).toHaveAttribute("aria-pressed", "true")
				yield* page.mounted(Track, {
					_tag: "PressedStageKey",
					key: "Escape",
					code: "Escape",
					mod: false,
					shift: false,
					alt: false,
				})
				yield* page.expect(follow).toHaveAttribute("aria-pressed", "false")
				yield* page.expect(HtmlLocator.label("Name")).toHaveValue("Card")
			}),
		)
	})

	it("tells the others what this page shows, and not while someone leads it", async () => {
		const seed = seeded()
		await together(seed, (page, ada) =>
			Effect.gen(function* () {
				assert.deepInclude(told(seed), { page: FIRST_PAGE, x: null })
				assert.property(told(seed), "view")
				yield* ada({ ...point, view: [100, 50, 2000, 600] })
				yield* page.click(follow)
				assert.isNull(told(seed))
			}),
		)
	})
})

describe("a few words at the pointer", () => {
	const field = HtmlLocator.label("Say something at your pointer")

	it("are told as they are typed, and gone at Escape", async () => {
		const seed = seeded()
		await together(seed, (page) =>
			Effect.gen(function* () {
				yield* page.press("/")
				yield* page.type(field, "Look here")
				// the pointer is off the stage: they are said in its middle
				assert.deepInclude(told(seed), {
					words: "Look here",
					x: FIRST_VIEW.x + 500,
					y: FIRST_VIEW.y + 300,
				})
				yield* page.keydown(field, "Escape")
				yield* page.expect(field).toBeAbsent()
				assert.notProperty(told(seed), "words")
			}),
		)
	})

	it("show beside someone else's pointer, and go with it when pointers are hidden", async () => {
		const seed = seeded()
		await together(seed, (page, ada) =>
			Effect.gen(function* () {
				yield* ada({ ...point, words: "Over here" })
				yield* page.expect(Locator.text("Over here")).toExist()
				yield* page.mounted(Track, {
					_tag: "PressedStageKey",
					key: "M",
					code: "KeyM",
					mod: false,
					shift: true,
					alt: false,
				})
				yield* page.expect(Locator.text("Over here")).toBeAbsent()
			}),
		)
	})
})
