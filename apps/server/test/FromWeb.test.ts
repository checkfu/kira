import { makeBoard } from "@kira/board/Board"
import { PLAIN_HEADERS } from "@kira/board/Handlers"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as Stream from "effect/Stream"
import { DatabaseSync } from "node:sqlite"
import { DoorTools, doorHandlers } from "../src/DoorTools.ts"

const ADA = "ada@example.com"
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

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const WOFF2 = new TextEncoder().encode("wOF2 and the rest")

/** A site on the web: what it answers at each address. */
const SITE: Readonly<Record<string, () => Response>> = {
	"https://pics.example.com/cat.png": () => new Response(PNG),
	"https://pics.example.com/moved": () =>
		new Response(null, { status: 302, headers: { location: "/cat.png" } }),
	"https://pics.example.com/inside": () =>
		new Response(null, { status: 302, headers: { location: "https://10.0.0.1/cat.png" } }),
	"https://pics.example.com/page": () => new Response("<html></html>"),
	"https://pics.example.com/huge": () => new Response(new Uint8Array(11 * 1024 * 1024)),
	"https://fonts.example.com/acme.woff2": () => new Response(WOFF2),
}

const setUp = (trust: "trusted" | "untrusted" = "trusted") => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(AGENT, "Claude", person(ADA, 2))
	board.bots.set(AGENT, "trusted", trust === "trusted", person(ADA, 2))
	board.docs.create({ id: "d1", title: "Screens", kind: "design" }, person(ADA, 3), "d1")
	const read: Array<string> = []
	const kept = new Map<string, Uint8Array>()
	const run = (tool: "act" | "act_many", given: object) =>
		Effect.gen(function* () {
			const toolkit = yield* Effect.provide(
				DoorTools,
				doorHandlers(board, PLAIN_HEADERS, false, undefined, undefined, undefined, (key, bytes) =>
					Effect.sync(() => {
						kept.set(key, bytes)
						return true
					}),
				),
			)
			const results = yield* Stream.runCollect(Stream.unwrap(toolkit.handle(tool, given as never)))
			const last = [...results].at(-1)
			return { failed: last?.isFailure === true, said: JSON.stringify(last?.encodedResult) }
		}).pipe(
			Effect.provideService(
				HttpServerRequest.HttpServerRequest,
				HttpServerRequest.fromWeb(
					new Request("http://kira/mcp", {
						headers: { [PLAIN_HEADERS.actor]: ADA, [PLAIN_HEADERS.bot]: AGENT },
					}),
				),
			),
			Effect.provideService(FetchHttpClient.Fetch, (async (input: URL | string | Request) => {
				const address = input instanceof Request ? input.url : String(input)
				read.push(address)
				return SITE[address]?.() ?? new Response(null, { status: 404 })
			}) as typeof globalThis.fetch),
		)
	const draw = (html: string, key = "k") =>
		run("act", { command: "DesignDraw", input: { design: "d1", html }, key })
	const layers = () => board.designs.edit("d1", 0, [], person(ADA, 9)).layers
	return { board, run, draw, layers, read, kept }
}

const framed = (inner: string) => `<div style="width: 100px; display: flex">${inner}</div>`

describe("pictures and fonts a bot names by a web address", () => {
	it.effect("a picture is read once, kept with the design, and drawn from there", () =>
		Effect.gen(function* () {
			const { board, draw, layers, read, kept } = setUp()
			const html = framed(
				`<img src="https://pics.example.com/moved"><div style="width: 9px; height: 9px; background-image: url('https://pics.example.com/cat.png')"></div>`,
			)
			const { failed, said } = yield* draw(html)
			assert.isFalse(failed, said)
			assert.notInclude(said, "left out")
			const picture = layers().find((layer) => layer.kind === "image")?.content ?? ""
			assert.match(picture, /^\/api\/files\//u)
			assert.isTrue(
				layers().some((layer) => layer.styles["background-image"]?.includes("/api/files/")),
			)
			assert.strictEqual(board.files.of("doc", "d1").length, 2)
			assert.deepStrictEqual([...kept.values()][0], PNG)
			// the same call again reads nothing more
			const before = read.length
			yield* draw(html)
			assert.strictEqual(read.length, before)
		}),
	)

	it.effect(
		"an agent its person doesn't trust, or that read outside words today, reads no address",
		() =>
			Effect.gen(function* () {
				const html = framed(`<img src="https://pics.example.com/cat.png"><p>Hi</p>`)
				const WHY = "it has read words from outside, so a person adds the picture"
				// not trusted: outside from its first call, in a design of its own
				const untrusted = setUp("untrusted")
				untrusted.board.docs.create(
					{ id: "d2", title: "Mine", kind: "design" },
					untrusted.board.bots.admit(ADA, AGENT, "mcp", Date.now()),
					"d2",
				)
				const first = yield* untrusted.run("act", {
					command: "DesignDraw",
					input: { design: "d2", html },
					key: "k2",
				})
				assert.isFalse(first.failed, first.said)
				assert.include(first.said, WHY)
				assert.deepStrictEqual(untrusted.read, [])
				assert.strictEqual(untrusted.board.files.of("doc", "d2").length, 0)
				// trusted, and handed something from outside today: the same
				const marked = setUp()
				marked.board.bots.mark(AGENT, 0, "an outside issue")
				const second = yield* marked.draw(html)
				assert.include(second.said, WHY)
				assert.deepStrictEqual(marked.read, [])
				// trusted and clean: read, as before
				const clean = setUp()
				const third = yield* clean.draw(html)
				assert.notInclude(third.said, WHY)
				assert.deepStrictEqual(clean.read, ["https://pics.example.com/cat.png"])
			}),
	)

	it.effect("what can't be brought in is left out and named, and the rest is drawn", () =>
		Effect.gen(function* () {
			const { draw, layers, read } = setUp()
			const { failed, said } = yield* draw(
				framed(
					["inside", "page", "huge", "gone"]
						.map((path) => `<img src="https://pics.example.com/${path}">`)
						.join("") + `<img src="http://pics.example.com/cat.png"><p>Hi</p>`,
				),
			)
			assert.isFalse(failed)
			for (const why of [
				"inside (only an https address on the public web is read)",
				"page (it isn't a PNG",
				"huge (it is more than 10 MB)",
				"gone (the site answered 404)",
				"http://pics.example.com/cat.png (only an https",
			]) {
				assert.include(said, why)
			}
			assert.isFalse(read.some((address) => address.includes("10.0.0.1")))
			assert.isTrue(layers().some((layer) => layer.content === "Hi"))
		}),
	)

	it.effect("nothing is read for a bot that may not draw, and a file not used is put away", () =>
		Effect.gen(function* () {
			const picture = framed(`<img src="https://pics.example.com/cat.png">`)
			const barred = setUp()
			barred.board.bots.set(AGENT, "mayWrite", false, person(ADA, 4))
			assert.isTrue((yield* barred.draw(picture)).failed)
			assert.strictEqual(barred.read.length, 0)

			// a picture straight on a page is refused, after it was read
			const { board, draw } = setUp()
			const refused = yield* draw(`<img src="https://pics.example.com/cat.png">`)
			assert.isTrue(refused.failed)
			assert.strictEqual(board.files.of("doc", "d1").length, 0)
		}),
	)

	it.effect("a font is given to a design from its file, and taken off again", () =>
		Effect.gen(function* () {
			const { board, run } = setUp()
			const font = (from?: string, family = "Acme") => ({
				command: "DesignSetFont",
				input: { design: "d1", family, ...(from === undefined ? {} : { from }) },
			})
			const given = yield* run("act_many", {
				commands: [
					font("https://fonts.example.com/acme.woff2"),
					font("https://pics.example.com/cat.png", "Cat"),
				],
			})
			assert.include(given.said, "Gave Screens the font Acme")
			assert.include(given.said, "it isn't a WOFF2")
			const held = () => board.designs.canvas("d1").fonts.get("Acme")
			assert.match(held()?.file ?? "", /^\/api\/files\//u)
			assert.isFalse((yield* run("act", font())).failed)
			assert.isTrue(held()?.deleted)
			assert.isTrue((yield* run("act", font())).failed)
		}),
	)
})
