import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { attachedName, kindOfAttached } from "../src/FromWeb.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// AttachFile at the board: the server reads the bytes an agent named and keeps them as an upload
// of the agent's own (apps/server/test/AttachFile.test.ts); the command attaches that upload to
// where the agent said. These hold what the board decides: where, who, and what the bytes are.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`
const FILE = `file_${"f".repeat(32)}`
const DIGEST = "a".repeat(64)

const setUp = (options: { readonly trusted?: boolean } = {}) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(BOT, "Claude", person(ADA, 1), { trusted: options.trusted !== false })
	board.issues.file({ id: "t", title: "Ship" }, person(ADA, 2), "k0")
	board.projects.create({ id: "p", title: "Launch" }, person(ADA, 2), "kp")
	let ids = 0
	const call: DoorCall = {
		actor: { by: BOT, kind: "agent", for: ADA, door: "mcp", at: 1_800_000_000_000 },
		link: (path) => `https://app.example${path}`,
		newId: (type) => `${type}_${(ids += 1)}`,
	}
	const door = makeDoor(board, false)
	/** What the server does first: the bytes kept as the agent's upload. */
	const upload = (id = FILE, kind = "image/png", name = "shot.png") =>
		board.files.begin({ id, name, kind, size: 1000, digest: DIGEST }, `blob-${id}`, call.actor)
	const attach = (input: Readonly<Record<string, string>>, from: DoorCall = call, key = "a1") =>
		answering(() => door.act({ command: "AttachFile", input, key }, from))
	const tag = (result: ReturnType<typeof attach>) =>
		Result.isFailure(result) ? result.failure.refused : "answered"
	const why = (result: ReturnType<typeof attach>) =>
		Result.isFailure(result) ? result.failure.reason : ""
	return { board, call, door, upload, attach, tag, why }
}

describe("AttachFile", () => {
	it("attaches the agent's upload to an issue, and get lists it among the files", () => {
		const { board, upload, attach, tag } = setUp()
		upload()
		assert.strictEqual(tag(attach({ issue: "KIR-1", file: FILE })), "answered")
		assert.deepStrictEqual(
			board.files.of("issue", "t").map(({ id, kind, size }) => ({ id, kind, size })),
			[{ id: FILE, kind: "image/png", size: 1000 }],
		)
	})

	it("attaches to a project, a doc and a message, and to none a direct conversation shuts out", () => {
		const { board, call, upload, attach, tag } = setUp()
		board.docs.create({ id: "d", title: "Plan" }, person(ADA, 3), "kd")
		board.messages.post(
			{ id: "m_own", homeType: "issue", home: "t", body: "Mine" },
			call.actor,
			"km1",
		)
		board.messages.post(
			{ id: "m_ada", homeType: "issue", home: "t", body: "Hers" },
			person(ADA, 4),
			"km2",
		)
		const sent = [
			{ place: { project: "Launch" }, home: ["project", "p"] },
			{ place: { doc: "d" }, home: ["doc", "d"] },
			{ place: { message: "m_own" }, home: ["message", "m_own"] },
		] as const
		for (const [index, one] of sent.entries()) {
			const id = `file_${String(index).repeat(32)}`
			upload(id)
			assert.strictEqual(tag(attach({ ...one.place, file: id }, call, `k${index}`)), "answered")
			const where: ReadonlyArray<string | null | undefined> = [
				board.files.get(id)?.homeType,
				board.files.get(id)?.home,
			]
			assert.deepStrictEqual(where, [...one.home])
		}
		// a message of a direct conversation the agent's person is not in is not there to it
		const BEN = "ben@example.com"
		const CY = "cy@example.com"
		for (const [who, at] of [
			[BEN, 5],
			[CY, 6],
		] as const) {
			board.people.invite(who, person(ADA, at))
			board.people.join(who, who, person(who, at))
		}
		const talk = board.channels.start({ id: "dm_1", with: [CY] }, person(BEN, 7), "kd1")
		board.messages.post(
			{ id: "m_dm", homeType: "channel", home: talk.id, body: "Private" },
			person(BEN, 8),
			"kd2",
		)
		const other = `file_${"9".repeat(32)}`
		upload(other)
		assert.strictEqual(tag(attach({ message: "m_dm", file: other })), "NotFound")
	})

	// KIR-1099: a file attached to a doc showed nowhere: its text did not name it, and get had no files
	it("puts a file attached to a doc at the end of its text, and get lists it among the files", () => {
		const { board, call, door, upload, attach, tag } = setUp()
		board.docs.create({ id: "d", title: "Plan", text: "One.\n" }, person(ADA, 3), "kd")
		const picture = `file_${"1".repeat(32)}`
		const notes = `file_${"2".repeat(32)}`
		upload(picture)
		upload(notes, "text/plain")
		assert.strictEqual(tag(attach({ doc: "d", file: picture }, call, "a1")), "answered")
		assert.strictEqual(tag(attach({ doc: "d", file: notes }, call, "a2")), "answered")
		// sent again, it is put there once
		assert.strictEqual(tag(attach({ doc: "d", file: notes }, call, "a2")), "answered")
		assert.strictEqual(
			board.docs.get("d")?.text,
			`One.\n\n![shot.png](/api/files/${picture})\n\n[shot.png](/api/files/${notes})\n`,
		)
		const read = door.get({ doc: "d" }, call).doc
		assert.deepStrictEqual(read?.files, [
			{ name: "shot.png", kind: "image/png", size: 1000 },
			{ name: "shot.png", kind: "text/plain", size: 1000 },
		])
	})

	it("keeps Markdown signs literal in a picture name in both the doc and its blocks", () => {
		const { board, call, door, upload, attach, tag } = setUp()
		board.docs.create({ id: "d", title: "Plan" }, person(ADA, 3), "kd")
		const name = "[Draft] _before_.png"
		upload(FILE, "image/png", name)
		assert.strictEqual(tag(attach({ doc: "d", file: FILE })), "answered")
		const read = door.get({ doc: "d" }, call).doc
		const line = String.raw`![\[Draft\] \_before\_.png](https://app.example/api/files/${FILE})`
		assert.strictEqual(read?.markdown, `${line}\n`)
		assert.strictEqual(read?.blocks?.[0]?.markdown, line)
		assert.strictEqual(read?.files?.[0]?.name, name)
		assert.strictEqual(board.docs.blocks("d")[0]?.kind, "image")
	})

	it("is refused with a reason when no file was brought in, naming why", () => {
		const { call, attach, tag, why } = setUp()
		const unread = new Map([["https://pics.example.com/a.png", "it is more than 5 MB"]])
		const refused = attach(
			{ issue: "KIR-1", address: "https://pics.example.com/a.png" },
			{
				...call,
				unread,
			},
		)
		assert.strictEqual(tag(refused), "BadInput")
		assert.include(why(refused), "it is more than 5 MB")
		assert.include(
			why(
				attach(
					{ issue: "KIR-1", data: "AAAA" },
					{
						...call,
						unread: new Map([["data", "it isn't a PNG, JPEG, GIF or WebP picture, or text"]]),
					},
				),
			),
			"isn't a PNG",
		)
	})

	it("needs one place, and one source of bytes", () => {
		const { upload, attach, tag } = setUp()
		upload()
		assert.strictEqual(tag(attach({ file: FILE })), "BadInput")
		assert.strictEqual(tag(attach({ issue: "KIR-1", project: "Launch", file: FILE })), "BadInput")
		assert.strictEqual(tag(attach({ issue: "KIR-1" })), "BadInput")
		assert.strictEqual(
			tag(attach({ issue: "KIR-1", address: "https://a.example.com/x", data: "AAAA" })),
			"BadInput",
		)
	})

	it("is refused for a home that is not there or is archived, and a file already attached", () => {
		const { board, upload, attach, tag } = setUp()
		upload()
		assert.strictEqual(tag(attach({ issue: "KIR-99", file: FILE })), "NotFound")
		assert.strictEqual(tag(attach({ issue: "KIR-1", file: FILE })), "answered")
		assert.strictEqual(tag(attach({ issue: "KIR-1", file: FILE }, undefined, "a2")), "IdTaken")
		assert.strictEqual(board.files.of("issue", "t").length, 1)
	})

	it("takes no one else's upload, and runs once under one key", () => {
		const { board, call, attach, tag } = setUp()
		const theirs = `file_${"e".repeat(32)}`
		board.files.begin(
			{ id: theirs, name: "x.png", kind: "image/png", size: 10, digest: DIGEST },
			"blob-e",
			person(ADA, 5),
		)
		assert.strictEqual(tag(attach({ issue: "KIR-1", file: theirs })), "NotYours")
		const own = `file_${"d".repeat(32)}`
		board.files.begin(
			{ id: own, name: "y.png", kind: "image/png", size: 10, digest: DIGEST },
			"blob-d",
			call.actor,
		)
		attach({ issue: "KIR-1", file: own }, call, "same")
		attach({ issue: "KIR-1", file: own }, call, "same")
		assert.strictEqual(board.files.of("issue", "t").length, 1)
	})

	it("is refused to a read-only agent, and marks an untrusted agent's file as from outside", () => {
		const read = setUp()
		read.upload()
		read.board.bots.set(BOT, "mayWrite", false, person(ADA, 3))
		assert.strictEqual(read.tag(read.attach({ issue: "KIR-1", file: FILE })), "ReadOnlyAgent")

		const outside = setUp({ trusted: false })
		const actor = { ...outside.call.actor, outside: true as const, untrusted: true as const }
		const call = { ...outside.call, actor }
		outside.board.files.begin(
			{ id: FILE, name: "shot.png", kind: "image/png", size: 10, digest: DIGEST },
			"blob",
			actor,
		)
		assert.strictEqual(
			outside.tag(outside.attach({ issue: "KIR-1", file: FILE }, call)),
			"answered",
		)
		const line = outside.board.history("file", FILE).at(-1)
		assert.isTrue(line?.outside)
	})
})

describe("what an attached file is, by its bytes", () => {
	const bytes = (...numbers: ReadonlyArray<number>) => new Uint8Array(numbers)
	const text = (words: string) => new TextEncoder().encode(words)

	it("is a PNG, JPEG, GIF or WebP picture, a PDF, or text, and nothing else", () => {
		assert.strictEqual(
			kindOfAttached(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1)),
			"image/png",
		)
		assert.strictEqual(kindOfAttached(bytes(0xff, 0xd8, 0xff, 0xe0, 1)), "image/jpeg")
		assert.strictEqual(kindOfAttached(text("GIF89a....")), "image/gif")
		assert.strictEqual(kindOfAttached(text("RIFF....WEBPVP8 ")), "image/webp")
		assert.strictEqual(kindOfAttached(text("A log line\nand another, with é")), "text/plain")
		// a PDF begins as one, binary and all; it is what its first bytes say, not what it is called
		assert.strictEqual(
			kindOfAttached(bytes(...text("%PDF-1.7\n"), 0, 1, 2, 255)),
			"application/pdf",
		)
		// "%PDF-" further in is only words
		assert.strictEqual(kindOfAttached(text("A note that mentions %PDF- in passing")), "text/plain")
	})

	it("refuses what can hold script or is not text: an SVG, a page, an AVIF, binary", () => {
		assert.isUndefined(kindOfAttached(bytes(0, 1, 2, 3)))
		assert.isUndefined(kindOfAttached(bytes(0xff, 0xfe, 0xfd)))
		assert.isUndefined(kindOfAttached(new Uint8Array(0)))
		assert.isUndefined(kindOfAttached(text("\u0000\u0000ftypavif")))
	})

	it("is called what the agent says, or what it is", () => {
		assert.strictEqual(attachedName("  shot.png ", "fallback"), "shot.png")
		assert.strictEqual(attachedName(undefined, "fallback"), "fallback")
		assert.strictEqual(attachedName("   ", "fallback"), "fallback")
	})
})
