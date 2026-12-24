import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER, PLAIN_HEADERS } from "@kira/board/Handlers"
import { LOOK_BYTES, LOOK_PATH } from "@kira/board/Looks"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import type * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { TestClock } from "effect/testing"
import { DoorTools, doorHandlers } from "../src/DoorTools.ts"
import { BrowserSilent, makeLookBrowser } from "../src/LookBrowser.ts"
import type { LookBrowser, StillAsked, StillBrowser } from "../src/LookBrowser.ts"
import { makeLooks } from "../src/Looks.ts"
import type { Seat } from "../src/Room.ts"
import { answeredBy, builtOf } from "./Calls.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

const ADA = "ada@example.com"
const EVE = "eve@example.com"
const AGENT = `agent_${"c".repeat(32)}`

/** The start of a PNG of this size: what the server reads of one. */
const png = (width: number, height: number) => {
	const bytes = new Uint8Array(32)
	bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
	const view = new DataView(bytes.buffer)
	view.setUint32(16, width)
	view.setUint32(20, height)
	return bytes
}

/** A board with one design of one frame holding one text, and the pages that have it open. */
const setUp = (seats: ReadonlyArray<string>, still?: LookBrowser) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(EVE, person(ADA, 1))
	board.people.join(EVE, "Eve", person(EVE, 1))
	board.bots.connect(AGENT, "Claude", person(ADA, 2))
	board.issues.file({ id: "t", title: "Ship" }, person(ADA, 3), "t0")
	board.docs.create({ id: "d1", title: "Screens", kind: "design" }, person(ADA, 3), "d1")
	const page = board.designs.html("d1")[0]?.id ?? ""
	board.designs.paste(
		"d1",
		{ page },
		'<div style="width: 390px; padding: 16px"><p>Hello</p></div>',
		person(ADA, 4),
		"p1",
	)
	const frame = board.designs
		.edit("d1", 0, [], person(ADA, 5))
		.layers.find((layer) => layer.kind === "frame")
	const asked: Array<{ readonly seat: Seat; readonly look: string }> = []
	const looks = makeLooks(
		board,
		(here, said, passed) => {
			const at = seats.findIndex((_, tab) => !passed.has(tab))
			const who = seats[at]
			if (who === undefined) {
				return undefined
			}
			const seat = { person: who, here, tab: at }
			asked.push({ seat, look: JSON.parse(said).look })
			return seat
		},
		still,
	)
	const calls = builtOf(looks.calls)
	const send = (method: string, path: string, as: string, body?: Uint8Array<ArrayBuffer>) =>
		Effect.map(
			answeredBy(
				calls,
				new Request(`http://kira${path}`, {
					method,
					headers: { [ACTOR_HEADER]: as },
					...(body === undefined ? {} : { body }),
				}),
			),
			Option.getOrThrow,
		)
	/** What the agent is answered for a `get` of the design. */
	const get = (given: Readonly<Record<string, Schema.Json>>) =>
		Effect.gen(function* () {
			const tools = yield* DoorTools.pipe(
				Effect.provide(doorHandlers(board, PLAIN_HEADERS, false, undefined, undefined, looks)),
			)
			const results = yield* tools.handle("get", { doc: "d1", ...given }).pipe(
				Effect.flatMap(Stream.runCollect),
				Effect.provideService(
					HttpServerRequest.HttpServerRequest,
					HttpServerRequest.fromWeb(
						new Request("http://kira/mcp", {
							headers: { [PLAIN_HEADERS.actor]: ADA, [PLAIN_HEADERS.bot]: AGENT },
						}),
					),
				),
			)
			return [...results].at(-1)
		})
	/** What came of the agent's AttachFile of the frame to its own issue. */
	const attach = (as: string, scale = 1) =>
		Effect.gen(function* () {
			const tools = yield* DoorTools.pipe(
				Effect.provide(
					doorHandlers(board, PLAIN_HEADERS, false, undefined, undefined, looks, () =>
						Effect.succeed(true),
					),
				),
			)
			const drawn = { design: "d1", layer: frame?.id ?? "", as, scale }
			const results = yield* tools
				.handle("act", { command: "AttachFile", input: { issue: "KIR-1", drawn }, key: as })
				.pipe(
					Effect.flatMap(Stream.runCollect),
					Effect.provideService(
						HttpServerRequest.HttpServerRequest,
						HttpServerRequest.fromWeb(
							new Request("http://kira/mcp", {
								headers: { [PLAIN_HEADERS.actor]: ADA, [PLAIN_HEADERS.bot]: AGENT },
							}),
						),
					),
				)
			return JSON.stringify([...results].at(-1)?.result)
		})
	const filed = () => board.files.of("issue", "t").map(({ name, kind }) => ({ name, kind }))
	const see = get({ picture: { layer: frame?.id ?? "", scale: 2 } })
	return { board, get, attach, filed, asked, send, see, frame: frame?.id ?? "" }
}

type Answer = Effect.Success<ReturnType<typeof setUp>["see"]>

/** What an answer says of a design, when it read one. */
const designRead = (answer: Answer) =>
	answer !== undefined && "design" in answer.result ? answer.result.design?.read : undefined

/** The whiteboard's picture an answer shows, when it shows one. */
const boardShown = (answer: Answer) =>
	answer !== undefined && "board" in answer.result ? answer.result.board : undefined

/** Lets the agent's call run until it waits for a page. */
const settle = Effect.forEach(Array.from({ length: 20 }), () => Effect.yieldNow, { discard: true })

describe("an agent's look at a design", () => {
	it.effect(
		"is drawn by a page that has it open: the agent is shown the picture and its size",
		() =>
			Effect.gen(function* () {
				const { asked, send, see, frame } = setUp([ADA])
				const seeing = yield* Effect.forkChild(see)
				yield* settle
				const path = `${LOOK_PATH}${asked[0]?.look}`
				const told = yield* send("GET", path, ADA)
				const wanted = JSON.parse(
					yield* Effect.promise(() => HttpServerResponse.toWeb(told).text()),
				)
				assert.strictEqual(wanted.layer, frame)
				assert.strictEqual(wanted.scale, 2)
				assert.include(wanted.html, "Hello")
				// nobody else's page may read it or answer for it
				assert.strictEqual((yield* send("GET", path, EVE)).status, 404)
				assert.strictEqual((yield* send("PUT", `${path}?scale=2`, EVE, png(1, 1))).status, 404)
				// what is not a picture, or is too much of one, is refused, and the look still waits
				assert.strictEqual(
					(yield* send("PUT", `${path}?scale=2`, ADA, new Uint8Array(40))).status,
					400,
				)
				// a PNG's size is read from its header: a header cut short, or no scale with it, is not a picture
				assert.strictEqual(
					(yield* send("PUT", `${path}?scale=2`, ADA, png(1, 1).slice(0, 12))).status,
					400,
				)
				assert.strictEqual((yield* send("PUT", path, ADA, png(780, 200))).status, 400)
				assert.strictEqual(
					(yield* send("PUT", `${path}?scale=2`, ADA, new Uint8Array(LOOK_BYTES + 1))).status,
					413,
				)
				assert.strictEqual((yield* send("PUT", `${path}?scale=2`, ADA, png(780, 200))).status, 204)
				const answer = yield* Fiber.join(seeing)
				assert.isFalse(answer?.isFailure)
				const [words, shown] = answer?.modelOutput ?? []
				assert.strictEqual(shown?.type === "file" ? shown.mediaType : undefined, "image/png")
				assert.deepStrictEqual(JSON.parse(words?.type === "text" ? words.text : "{}").picture, {
					design: "d1",
					layer: frame,
					name: "",
					width: 780,
					height: 200,
					scale: 2,
					drawnBy: "page",
				})
				// answered: nothing waits for it any more
				assert.strictEqual((yield* send("GET", path, ADA)).status, 404)
			}),
	)

	it.effect("asks the next page when one can't draw it or doesn't answer, then says so", () =>
		Effect.gen(function* () {
			const { asked, send, see } = setUp([ADA, EVE])
			const seeing = yield* Effect.forkChild(see)
			yield* settle
			assert.strictEqual((yield* send("DELETE", `${LOOK_PATH}${asked[0]?.look}`, ADA)).status, 204)
			yield* settle
			assert.deepStrictEqual(
				asked.map(({ seat }) => seat.person),
				[ADA, EVE],
			)
			yield* TestClock.adjust("10 seconds")
			const answer = yield* Fiber.join(seeing)
			assert.isTrue(answer?.isFailure)
			assert.include(JSON.stringify(answer?.result), "couldn't draw it")
		}),
	)

	it.effect("reads what people have selected, with each layer's size as an open page drew it", () =>
		Effect.gen(function* () {
			const { asked, get, send, frame } = setUp([ADA, EVE])
			const reading = yield* Effect.forkChild(get({ read: { what: "selection" } }))
			yield* settle
			// every page is asked at once what is selected in it
			assert.deepStrictEqual(
				asked.map(({ seat }) => seat.person),
				[ADA, EVE],
			)
			const say = (at: number, as: string, told: unknown) =>
				send(
					"PUT",
					`${LOOK_PATH}${asked[at]?.look}`,
					as,
					new TextEncoder().encode(JSON.stringify(told)),
				)
			// a page answers what it was asked, and nothing else
			assert.strictEqual((yield* say(0, ADA, { _tag: "Layout", layers: [] })).status, 400)
			assert.strictEqual((yield* say(0, ADA, { _tag: "Selection", layers: [frame] })).status, 204)
			yield* TestClock.adjust("3 seconds")
			yield* settle
			// then one page is asked where the layer is
			const told = yield* send("GET", `${LOOK_PATH}${asked[2]?.look}`, ADA)
			const wanted = JSON.parse(yield* Effect.promise(() => HttpServerResponse.toWeb(told).text()))
			assert.strictEqual(wanted._tag, "Layout")
			assert.deepStrictEqual(wanted.layers, [frame])
			yield* say(2, ADA, {
				_tag: "Layout",
				layers: [{ id: frame, x: 0, y: 0, width: 390, height: 64, computed: {} }],
			})
			const answer = yield* Fiber.join(reading)
			const said = designRead(answer)
			assert.ok(said?.what === "selection")
			assert.strictEqual(said.people.length, 1)
			assert.strictEqual(said.people[0]?.person, "Ada")
			assert.deepStrictEqual(said.people[0]?.layers[0]?.box, {
				x: 0,
				y: 0,
				width: 390,
				height: 64,
			})
		}),
	)

	it.effect("with nobody there, still says what layers are, and why they have no size", () =>
		Effect.gen(function* () {
			const { get, frame } = setUp([])
			const answer = yield* get({ read: { what: "info", layers: [frame, "nowhere"] } })
			const said = designRead(answer)
			assert.ok(said?.what === "info")
			assert.strictEqual(said.layers[0]?.kind, "frame")
			assert.strictEqual(said.layers[0]?.children.length, 1)
			assert.isUndefined(said.layers[0]?.box)
			assert.deepStrictEqual(said.missing, ["nowhere"])
			assert.include(said.unmeasured ?? "", "Nobody has this design open")
			const wrong = yield* get({ read: { what: "info", layers: [frame], styles: ["colour"] } })
			assert.isTrue(wrong?.isFailure)
			assert.include(JSON.stringify(wrong?.result), "colour")
		}),
	)

	it.effect("says a person must open the design when nobody has it open", () =>
		Effect.gen(function* () {
			const answer = yield* setUp([]).see
			assert.isTrue(answer?.isFailure)
			assert.include(JSON.stringify(answer?.result), "Nobody has this design open")
		}),
	)
})

/** What the browser's page says once it is ready, as its HTML then is. */
const ready = (said: unknown) =>
	`<!DOCTYPE html><html data-look="${btoa(JSON.stringify(said))}"><head></head><body></body></html>`

/** A browser that answers as told, and every page it was given. */
const browserOf = (answer: Partial<StillBrowser>) => {
	const given: Array<StillAsked> = []
	const kept =
		<A extends StillAsked, B>(does: ((asked: A) => Effect.Effect<B, BrowserSilent>) | undefined) =>
		(asked: A) => {
			given.push(asked)
			return does === undefined
				? Effect.fail(new BrowserSilent({ message: "not asked for" }))
				: does(asked)
		}
	const still = makeLookBrowser(
		{ content: kept(answer.content), screenshot: kept(answer.screenshot), pdf: kept(answer.pdf) },
		() => Effect.undefined,
		[
			{
				family: "Inter",
				weight: "100 900",
				range: "U+0000-00FF",
				data: Effect.succeed(new Uint8Array([1])),
			},
		],
	)
	return { given, still }
}
describe("a look with nobody there, where the deployment has a browser", () => {
	it.effect("is drawn by it, from a page that can fetch nothing, and says so", () =>
		Effect.gen(function* () {
			const { given, still } = browserOf({
				screenshot: () => Effect.succeed(png(780, 200)),
			})
			const { see, frame } = setUp([], still)
			const answer = yield* see
			assert.isFalse(answer?.isFailure)
			const [words, shown] = answer?.modelOutput ?? []
			assert.strictEqual(shown?.type === "file" ? shown.mediaType : undefined, "image/png")
			assert.deepInclude(JSON.parse(words?.type === "text" ? words.text : "{}").picture, {
				layer: frame,
				width: 780,
				height: 200,
				scale: 2,
				drawnBy: "server",
			})
			const [page] = given
			assert.strictEqual(page?.viewport.deviceScaleFactor, 2)
			assert.strictEqual(page?.cacheTTL, 0)
			assert.isTrue(
				page?.rejectRequestPattern.some((one) => new RegExp(one, "u").test("https://a.b/")),
			)
			assert.include(page?.html, "default-src 'none'")
			assert.include(page?.html, "Hello")
			assert.include(page?.html, "data:font/woff2;base64,AQ==")
		}),
	)

	it.effect("measures layers with it", () =>
		Effect.gen(function* () {
			const set = setUp(
				[],
				browserOf({
					content: ({ html }) =>
						Effect.succeed(
							ready({
								_tag: "Layout",
								layers: [
									{
										id: /data-layer="([^"]+)"/u.exec(html)?.[1],
										x: 0,
										y: 0,
										width: 390,
										height: 64,
										computed: {},
									},
								],
							}),
						),
				}).still,
			)
			const said = designRead(yield* set.get({ read: { what: "info", layers: [set.frame] } }))
			assert.ok(said?.what === "info")
			assert.strictEqual(said.layers[0]?.box?.width, 390)
			assert.strictEqual(said.drawnBy, "server")
			assert.isUndefined(said.unmeasured)
		}),
	)

	it.effect("asks an open page first, and the browser only when none answers", () =>
		Effect.gen(function* () {
			const { given, still } = browserOf({
				screenshot: () => Effect.succeed(png(780, 200)),
			})
			const { asked, see } = setUp([ADA], still)
			const seeing = yield* Effect.forkChild(see)
			yield* settle
			assert.lengthOf(asked, 1)
			assert.lengthOf(given, 0)
			yield* TestClock.adjust("10 seconds")
			assert.isFalse((yield* Fiber.join(seeing))?.isFailure)
			assert.lengthOf(given, 1)
		}),
	)

	it.effect("draws a picture too large to send again at half its scale", () =>
		Effect.gen(function* () {
			const large = new Uint8Array(LOOK_BYTES + 1)
			large.set(png(780, 200))
			const { given, still } = browserOf({
				screenshot: ({ viewport: { deviceScaleFactor: scale } }) =>
					Effect.succeed(scale === 2 ? large : png(390, 100)),
			})
			const answer = yield* setUp([], still).see
			assert.isFalse(answer?.isFailure)
			assert.deepStrictEqual(
				given.map((page) => page.viewport.deviceScaleFactor),
				[2, 1],
			)
		}),
	)

	it.effect("says why in words when it fails, and when a workspace has asked too much of it", () =>
		Effect.gen(function* () {
			const failing = yield* setUp([], browserOf({}).still).see
			assert.isTrue(failing?.isFailure)
			assert.include(JSON.stringify(failing?.result), "own browser couldn't draw it")
			const { given, still } = browserOf({
				screenshot: () => Effect.succeed(png(780, 200)),
			})
			const { see } = setUp([], still)
			yield* Effect.replicateEffect(see, 20)
			const over = yield* see
			assert.isTrue(over?.isFailure)
			assert.include(JSON.stringify(over?.result), "20 looks a minute")
			assert.lengthOf(given, 20)
			yield* TestClock.adjust("1 minute")
			assert.isFalse((yield* see)?.isFailure)
		}),
	)
})

describe("a design's layer attached as a file", () => {
	const PDF = new TextEncoder().encode("%PDF-1.7\n")

	it.effect("is a png from an open page, the layer alone", () =>
		Effect.gen(function* () {
			const { asked, attach, filed, send } = setUp([ADA])
			const attaching = yield* Effect.forkChild(attach("png", 2))
			yield* settle
			const path = `${LOOK_PATH}${asked[0]?.look}`
			const told = yield* send("GET", path, ADA)
			const wanted = JSON.parse(yield* Effect.promise(() => HttpServerResponse.toWeb(told).text()))
			assert.deepInclude(wanted, { _tag: "Picture", alone: true, scale: 2 })
			yield* send("PUT", `${path}?scale=2`, ADA, png(780, 200))
			yield* Fiber.join(attaching)
			assert.deepStrictEqual(filed(), [{ name: "Layer.png", kind: "image/png" }])
		}),
	)

	it.effect("is a PDF or a JPEG from the server's browser, on a sheet or white of its own", () =>
		Effect.gen(function* () {
			const kinds: Array<string> = []
			const { given, still } = browserOf({
				pdf: () => Effect.succeed(PDF),
				screenshot: ({ screenshotOptions: { type, omitBackground } }) => {
					kinds.push(`${type} ${omitBackground}`)
					return Effect.succeed(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1]))
				},
			})
			const { attach, filed } = setUp([], still)
			yield* attach("pdf")
			yield* attach("jpg")
			assert.sameDeepMembers(filed(), [
				{ name: "Layer.pdf", kind: "application/pdf" },
				{ name: "Layer.jpg", kind: "image/jpeg" },
			])
			assert.deepStrictEqual(kinds, ["jpeg false"])
			assert.include(given[0]?.html, "visibility: hidden")
		}),
	)

	it.effect("is refused in words: no browser, nobody there, or too large at that scale", () =>
		Effect.gen(function* () {
			const none = setUp([])
			assert.include(yield* none.attach("pdf"), "Ask for a png")
			assert.include(yield* none.attach("png"), "Nobody has this design open")
			const large = new Uint8Array(LOOK_BYTES + 1)
			large.set(png(780, 200))
			const { still } = browserOf({
				screenshot: ({ viewport: { deviceScaleFactor: scale } }) =>
					Effect.succeed(scale === 2 ? large : png(390, 100)),
			})
			const set = setUp([], still)
			assert.include(yield* set.attach("png", 2), "too large to save at that scale")
			assert.lengthOf(set.filed(), 0)
		}),
	)
})

/** The same board and agent, with a whiteboard of two shapes. */
const drawn = (seats: ReadonlyArray<string>) => {
	const set = setUp(seats)
	set.board.docs.create({ id: "w1", title: "Flow", kind: "whiteboard" }, person(ADA, 6), "w1")
	const see = (picture: Schema.Json) => set.get({ doc: "w1", picture })
	const draw = () =>
		set.board.whiteboards.change(
			"w1",
			[
				{
					_tag: "Create",
					shapes: [
						{ id: "a", kind: "rect", name: "A", x: 0, y: 0, w: 100, h: 100 },
						{ id: "b", kind: "rect", name: "B", x: 200, y: 0, w: 100, h: 100 },
					],
				},
			],
			person(ADA, 7),
			"w2",
		)
	return { ...set, see, draw }
}

describe("an agent's look at a whiteboard", () => {
	it.effect("is drawn by a page that has it open, from the shapes as they are kept now", () =>
		Effect.gen(function* () {
			const { asked, send, see, draw } = drawn([ADA])
			draw()
			const seeing = yield* Effect.forkChild(see({ shapes: ["b"], scale: 2 }))
			yield* settle
			const path = `${LOOK_PATH}${asked[0]?.look}`
			const told = yield* send("GET", path, ADA)
			const wanted = JSON.parse(yield* Effect.promise(() => HttpServerResponse.toWeb(told).text()))
			assert.deepInclude(wanted, { _tag: "Board", ids: ["b"], scale: 2 })
			assert.lengthOf(wanted.shapes, 2)
			assert.strictEqual((yield* send("PUT", `${path}?scale=2`, ADA, png(296, 296))).status, 204)
			const answer = yield* Fiber.join(seeing)
			assert.isFalse(answer?.isFailure)
			assert.deepInclude(boardShown(answer), {
				whiteboard: "w1",
				width: 296,
				height: 296,
				scale: 2,
			})
			assert.lengthOf(answer?.modelOutput ?? [], 2)
		}),
	)

	it.effect("is refused in words: nobody there, nothing drawn, or no such shape", () =>
		Effect.gen(function* () {
			const { see, draw } = drawn([])
			const why = (picture: Schema.Json) =>
				Effect.map(see(picture), (answer) => JSON.stringify(answer?.result))
			assert.include(yield* why({}), "is empty")
			draw()
			assert.include(yield* why({}), "Nobody has this whiteboard open")
			assert.include(yield* why({ shapes: ["gone"] }), "no shape gone")
		}),
	)
})
