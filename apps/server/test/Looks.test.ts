import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER, PLAIN_HEADERS } from "@kira/board/Handlers"
import { LOOK_BYTES, LOOK_PATH } from "@kira/board/Looks"
import type { Sql } from "@kira/board/Sql"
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
import { DatabaseSync } from "node:sqlite"
import { DoorTools, doorHandlers } from "../src/DoorTools.ts"
import { makeLooks, pngSizeOf } from "../src/Looks.ts"
import type { Seat } from "../src/Room.ts"

const ADA = "ada@example.com"
const EVE = "eve@example.com"
const AGENT = `agent_${"c".repeat(32)}`

const memory = (): Sql => {
	const database = new DatabaseSync(":memory:")
	return {
		all: (query, ...binds) => database.prepare(query).all(...binds),
		run: (query, ...binds) => {
			database.prepare(query).run(...binds)
		},
		atomically: (work) => work(),
	}
}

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
const setUp = (seats: ReadonlyArray<string>) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(EVE, person(ADA, 1))
	board.people.join(EVE, "Eve", person(EVE, 1))
	board.bots.connect(AGENT, "Claude", person(ADA, 2))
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
	const looks = makeLooks(board, (here, said, passed) => {
		const at = seats.findIndex((_, tab) => !passed.has(tab))
		const who = seats[at]
		if (who === undefined) {
			return undefined
		}
		const seat = { person: who, here, tab: at }
		asked.push({ seat, look: JSON.parse(said).look })
		return seat
	})
	const send = (method: string, path: string, as: string, body?: Uint8Array<ArrayBuffer>) =>
		Option.getOrThrow(looks.route(new URL(path, "http://kira").pathname, method)).pipe(
			Effect.provideService(
				HttpServerRequest.HttpServerRequest,
				HttpServerRequest.fromWeb(
					new Request(`http://kira${path}`, {
						method,
						headers: { [ACTOR_HEADER]: as },
						...(body === undefined ? {} : { body }),
					}),
				),
			),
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
	const see = get({ picture: { layer: frame?.id ?? "", scale: 2 } })
	return { board, get, asked, send, see, frame: frame?.id ?? "" }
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
	it("reads a PNG's size from its header, and takes nothing else for one", () => {
		assert.deepStrictEqual(pngSizeOf(png(780, 1688)), { width: 780, height: 1688 })
		assert.isUndefined(pngSizeOf(new Uint8Array(40)))
		assert.isUndefined(pngSizeOf(png(1, 1).slice(0, 12)))
	})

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
