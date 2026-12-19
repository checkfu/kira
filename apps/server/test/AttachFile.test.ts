import { makeBoard } from "@kira/board/Board"
import { PLAIN_HEADERS } from "@kira/board/Handlers"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import type * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { DatabaseSync } from "node:sqlite"
import { DoorTools, doorHandlers } from "../src/DoorTools.ts"

// AttachFile at the door: the server reads what an agent names, keeps it as an upload of the
// agent's own, and the board attaches it where the agent said. These hold each refusal and the
// two ways in (an https address, base64), with what a site or a sender may and may not do.

const ADA = "ada@example.com"
const AGENT = `agent_${"c".repeat(32)}`
const MB = 1024 * 1024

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
const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))

/** A site on the web: what it answers at each address. */
const SITE = new Map(
	Object.entries({
		"https://pics.example.com/cat.png": () => new Response(PNG),
		"https://pics.example.com/notes.txt": () => new Response("a log\nof things, é"),
		"https://pics.example.com/moved": () =>
			new Response(null, { status: 302, headers: { location: "https://10.0.0.1/cat.png" } }),
		"https://pics.example.com/page": () => new Response("<html></html>\u0000"),
		"https://pics.example.com/doc.pdf": () => new Response("%PDF-1.7\nplain words"),
		"https://pics.example.com/big": () => new Response(new Uint8Array(6 * MB).fill(0x41)),
	}),
)

const setUp = (trust: "trusted" | "untrusted" = "trusted") => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(AGENT, "Claude", person(ADA, 2))
	board.bots.set(AGENT, "trusted", trust === "trusted", person(ADA, 2))
	board.issues.file({ id: "t", title: "Ship it" }, person(ADA, 3), "k0")
	board.messages.post(
		{ id: "m1", homeType: "issue", home: "t", body: "Mine" },
		{ by: AGENT, kind: "agent", for: ADA, door: "mcp", at: 4 },
		"km",
	)
	const read: Array<string> = []
	const kept = new Map<string, Uint8Array>()
	const run = (input: Schema.Json, key = "k1") =>
		Effect.gen(function* () {
			const toolkit = yield* Effect.provide(
				DoorTools,
				doorHandlers(board, PLAIN_HEADERS, false, undefined, undefined, undefined, (blob, bytes) =>
					Effect.sync(() => {
						kept.set(blob, bytes)
						return true
					}),
				),
			)
			const results = yield* Stream.runCollect(
				Stream.unwrap(toolkit.handle("act", { command: "AttachFile", input, key })),
			)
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
				const address = typeof input === "string" ? input : "url" in input ? input.url : input.href
				read.push(address)
				return SITE.get(address)?.() ?? new Response(null, { status: 404 })
			}) as typeof globalThis.fetch),
		)
	const filed = () => board.files.of("issue", "t")
	return { board, run, read, kept, filed }
}

describe("AttachFile at the door", () => {
	it.effect("reads a picture at an https address once and attaches it to an issue", () =>
		Effect.gen(function* () {
			const { board, run, read, kept, filed } = setUp()
			const first = yield* run({ issue: "KIR-1", address: "https://pics.example.com/cat.png" })
			assert.isFalse(first.failed, first.said)
			assert.include(first.said, "Attached cat.png (image/png")
			assert.deepStrictEqual(
				filed().map(({ name, kind, size, uploader }) => ({ name, kind, size, uploader })),
				[{ name: "cat.png", kind: "image/png", size: PNG.length, uploader: AGENT }],
			)
			assert.deepStrictEqual([...kept.values()][0], PNG)
			// as the app shows one uploaded there: it has a home and a history line
			assert.strictEqual(board.history("file", filed()[0]?.id ?? "").length, 1)
			// the same call again reads nothing more and attaches nothing twice
			const before = read.length
			yield* run({ issue: "KIR-1", address: "https://pics.example.com/cat.png" })
			assert.strictEqual(read.length, before)
			assert.strictEqual(filed().length, 1)
		}),
	)

	it.effect("takes base64, with a name, and attaches it to a message the agent wrote", () =>
		Effect.gen(function* () {
			const { board, run } = setUp()
			const done = yield* run({ message: "m1", data: base64(PNG), name: "shot.png" })
			assert.isFalse(done.failed, done.said)
			assert.deepStrictEqual(
				board.files.of("message", "m1").map(({ name, kind }) => ({ name, kind })),
				[{ name: "shot.png", kind: "image/png" }],
			)
			// text, from a data address's start too
			const text = yield* run(
				{ issue: "KIR-1", data: `data:text/plain;base64,${btoa("a note")}` },
				"k2",
			)
			assert.isFalse(text.failed, text.said)
			assert.strictEqual(board.files.of("issue", "t")[0]?.kind, "text/plain")
		}),
	)

	// KIR-1008: a PDF is taken when its bytes begin as one; it is kept as one, which is shown only at its own address
	it.effect("takes a PDF by its bytes, kept as a PDF, and refuses a page that only says so", () =>
		Effect.gen(function* () {
			const { board, run } = setUp()
			const pdf = yield* run(
				{ issue: "KIR-1", address: "https://pics.example.com/doc.pdf" },
				"k-pdf",
			)
			assert.isFalse(pdf.failed, pdf.said)
			assert.strictEqual(board.files.of("issue", "t")[0]?.kind, "application/pdf")
			// a page named .pdf is what its bytes are: refused as before
			const page = yield* run(
				{ issue: "KIR-1", address: "https://pics.example.com/page" },
				"k-page",
			)
			assert.isTrue(page.failed)
		}),
	)

	it.effect(
		"is what its bytes are, not what it is called: a PDF named anything, text named .pdf, a picture named .pdf",
		() =>
			Effect.gen(function* () {
				const { board, run } = setUp()
				const pdf = new TextEncoder().encode("%PDF-1.4\nbody")
				const named = [
					["a-pdf-named.txt", pdf, "application/pdf"],
					["notes.pdf", new TextEncoder().encode("just words"), "text/plain"],
					["shot.pdf", PNG, "image/png"],
				] as const
				for (const [index, [name, bytes, kind]] of named.entries()) {
					const answered = yield* run({ issue: "KIR-1", data: base64(bytes), name }, `n${index}`)
					assert.isFalse(answered.failed, answered.said)
					assert.strictEqual(
						board.files.of("issue", "t").find((file) => file.name === name)?.kind,
						kind,
						name,
					)
				}
			}),
	)

	it.effect("refuses a PDF over the same 5 MB as every file, and a read-only agent's PDF", () =>
		Effect.gen(function* () {
			const { run, filed } = setUp()
			// a PDF's first twelve bytes (no base64 padding), then more than 5 MB
			const big = `${btoa("%PDF-1.7\n\n\n\n")}${"A".repeat(7 * MB)}`
			const over = yield* run({ issue: "KIR-1", data: big }, "big")
			assert.isTrue(over.failed)
			assert.include(over.said, "it is more than 5 MB")
			assert.strictEqual(filed().length, 0)
			const barred = setUp()
			barred.board.bots.set(AGENT, "mayWrite", false, person(ADA, 4))
			const pdf = new TextEncoder().encode("%PDF-1.7\nx")
			assert.isTrue((yield* barred.run({ issue: "KIR-1", data: base64(pdf) })).failed)
			assert.strictEqual(barred.filed().length, 0)
		}),
	)

	it.effect("a file too big, a wrong type and a bad address are each refused with a reason", () =>
		Effect.gen(function* () {
			const { run, read, filed } = setUp()
			const refusal = (input: Schema.Json, key: string) => run(input, key)
			const cases: ReadonlyArray<readonly [Schema.Json, string]> = [
				[{ issue: "KIR-1", address: "https://pics.example.com/big" }, "it is more than 5 MB"],
				[{ issue: "KIR-1", data: "A".repeat(7 * MB) }, "it is more than 5 MB"],
				[{ issue: "KIR-1", address: "https://pics.example.com/page" }, "it isn't a PNG, JPEG, GIF"],
				[{ issue: "KIR-1", data: base64(new Uint8Array([0, 1, 2])) }, "it isn't a PNG, JPEG, GIF"],
				[{ issue: "KIR-1", data: "not base64!" }, "isn't valid base64"],
				[
					{ issue: "KIR-1", address: "https://pics.example.com/moved" },
					"only an https address on the public web is read",
				],
				[
					{ issue: "KIR-1", address: "http://pics.example.com/cat.png" },
					"only an https address on the public web is read",
				],
				[
					{ issue: "KIR-1", address: "https://10.0.0.1/cat.png" },
					"only an https address on the public web is read",
				],
				[{ issue: "KIR-1", address: "https://pics.example.com/gone" }, "the site answered 404"],
			]
			for (const [index, [input, why]] of cases.entries()) {
				const answered = yield* refusal(input, `r${index}`)
				assert.isTrue(answered.failed, JSON.stringify(input).slice(0, 80))
				assert.include(answered.said, "The file wasn't brought in")
				assert.include(answered.said, why)
			}
			assert.isFalse(read.some((address) => address.includes("10.0.0.1")))
			assert.isFalse(read.some((address) => address.startsWith("http:")))
			assert.strictEqual(filed().length, 0)
		}),
	)

	it.effect("reads nothing for a read-only agent, and a missing place is refused", () =>
		Effect.gen(function* () {
			const barred = setUp()
			barred.board.bots.set(AGENT, "mayWrite", false, person(ADA, 4))
			assert.isTrue(
				(yield* barred.run({ issue: "KIR-1", address: "https://pics.example.com/cat.png" })).failed,
			)
			assert.strictEqual(barred.read.length, 0)

			const { run, filed } = setUp()
			assert.isTrue((yield* run({ issue: "KIR-99", data: base64(PNG) })).failed)
			assert.isTrue((yield* run({ data: base64(PNG) }, "r2")).failed)
			assert.isTrue(
				(yield* run(
					{ issue: "KIR-1", data: base64(PNG), address: "https://pics.example.com/cat.png" },
					"r3",
				)).failed,
			)
			assert.strictEqual(filed().length, 0)
		}),
	)

	it.effect("marks the file of an agent its person does not trust as from outside", () =>
		Effect.gen(function* () {
			const { board, run, filed } = setUp("untrusted")
			const done = yield* run({ issue: "KIR-1", data: base64(PNG) })
			assert.isFalse(done.failed, done.said)
			assert.isTrue(board.history("file", filed()[0]?.id ?? "").at(-1)?.outside)
		}),
	)
})
