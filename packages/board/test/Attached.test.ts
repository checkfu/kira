import { assert, describe, it } from "vitest"
import {
	ATTACHED_CHARS,
	ATTACHED_MOST,
	PICKED_PAGE,
	attachedLine,
	boundedItems,
	cutTo,
	hostsFrom,
	namedIn,
} from "../src/Attached.ts"
import { attachedFor } from "../src/AttachedRead.ts"
import { makeBoard } from "../src/Board.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// What a message names of kira, found in its words, and what is read of it for its sender.

const reading = {
	isPrefix: (letters: string) => letters === "KIR",
	hosts: ["app.example"],
}

describe("what a message names", () => {
	it("is an issue key, once, in the order it comes", () => {
		assert.deepStrictEqual(namedIn("See KIR-834, then KIR-12 and KIR-834 again.", reading), [
			{ kind: "issue", key: "KIR-834" },
			{ kind: "issue", key: "KIR-12" },
		])
	})

	it("reads only the person's references before a picked page, even in a queued message", () => {
		const pick = `${PICKED_PAGE}3000/?id=KIR-1\nText: https://app.example/doc/doc_a1 KIR-2`
		assert.deepStrictEqual(namedIn(pick, reading), [])
		assert.deepStrictEqual(namedIn(`See KIR-12\n\n${pick}`, reading), [
			{ kind: "issue", key: "KIR-12" },
		])
	})

	it("is not a word that only looks like a key", () => {
		assert.deepStrictEqual(namedIn("UTF-8, XKIR-1, KIR-12abc, path/KIR-3", reading), [])
		// lower case is no key either
		assert.deepStrictEqual(namedIn("kir-12", reading), [])
	})

	it("is a link to an issue, a doc or a design on this workspace's host, and no other", () => {
		assert.deepStrictEqual(
			namedIn(
				"https://app.example/issue/KIR-5/fix-it https://app.example/doc/doc_a1 (https://app.example/design/design_b2?x=1) https://other.example/doc/doc_zz https://other.example/issue/KIR-9",
				reading,
			),
			[
				{ kind: "issue", key: "KIR-5" },
				{ kind: "doc", id: "doc_a1" },
				{ kind: "doc", id: "design_b2" },
			],
		)
	})

	it("counts no link when the workspace's host is not known", () => {
		assert.deepStrictEqual(namedIn("https://app.example/doc/doc_a1", { ...reading, hosts: [] }), [])
	})

	it("knows the host a request came to, by what it says of itself", () => {
		const said = {
			host: "App.Example",
			origin: "https://kira.example:8443",
		}
		assert.deepStrictEqual(
			hostsFrom((name) => (name === "host" || name === "origin" ? said[name] : undefined)),
			["app.example", "kira.example:8443"],
		)
		assert.deepStrictEqual(
			hostsFrom(() => undefined),
			[],
		)
	})

	it("is said in a line under the message", () => {
		assert.strictEqual(attachedLine(["KIR-834"]), "Attached KIR-834 from kira")
		assert.strictEqual(attachedLine(["KIR-834", "doc_a"]), "Attached KIR-834, doc_a from kira")
	})
})

describe("what is attached is bounded", () => {
	it("is cut where it is long, and says it was", () => {
		const cut = cutTo("x".repeat(500), 100)
		assert.isAtMost(JSON.stringify(cut).length - 2, 100)
		assert.include(cut, "cut here")
		assert.strictEqual(cutTo("short", 100), "short")
	})

	it("shares the room: a short item keeps all of it and the long ones divide the rest", () => {
		const items = [
			{ name: "A", title: "a", text: "short" },
			{ name: "B", title: "b", text: "y".repeat(ATTACHED_CHARS * 2) },
			{ name: "C", title: "c", text: "z".repeat(ATTACHED_CHARS * 2) },
		]
		const bounded = boundedItems(items)
		assert.strictEqual(bounded[0]?.text, "short")
		const total = bounded.reduce((sum, item) => sum + item.text.length, 0)
		assert.isAtMost(total, ATTACHED_CHARS + 2 * "\n(cut here: the rest is in kira)".length)
		assert.isAbove(bounded[1]?.text.length ?? 0, ATTACHED_CHARS / 3)
	})
})

describe("what is read for the sender", () => {
	const ADA = "ada@example.com"
	const setup = () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		const door = makeDoor(board)
		const call: DoorCall = {
			actor: person(ADA, 10, "screen"),
			link: (path) => path,
			newId: (type) => `${type}_x`,
		}
		const issue = door.act(
			{
				command: "IssueFile",
				input: { title: "Login breaks", description: "Press Enter twice and it fails." },
				key: "file",
			},
			call,
		).issue?.key
		const doc = door.act(
			{
				command: "DocCreate",
				input: { title: "Plan", markdown: "Ship it on Friday.\n" },
				key: "doc",
			},
			call,
		).doc?.id
		return { board, door, call, issue: issue ?? "", doc: doc ?? "" }
	}
	const host = ["app.example"]

	it("is nothing where the words name nothing", () => {
		const { board } = setup()
		assert.deepStrictEqual(attachedFor(board, ADA, 10, "just words", host), { _tag: "Nothing" })
	})

	it("is the issue's words and a doc's, with the line they are named by", () => {
		const { board, issue, doc } = setup()
		const read = attachedFor(
			board,
			ADA,
			10,
			`Look at ${issue} and https://${host}/doc/${doc}`,
			host,
		)
		assert.strictEqual(read._tag, "Read")
		if (read._tag !== "Read") {
			return
		}
		assert.deepStrictEqual(
			read.items.map((item) => [item.name, item.title]),
			[
				[issue, "Login breaks"],
				[doc, "Plan"],
			],
		)
		assert.include(read.items[0]?.text, "Press Enter twice and it fails.")
		assert.include(read.items[1]?.text, "Ship it on Friday.")
	})

	it("is refused, before anything is sent, for a key that is not there", () => {
		const { board, issue } = setup()
		const read = attachedFor(board, ADA, 10, `${issue} and KIR-999`, host)
		assert.strictEqual(read._tag, "Refused")
		assert.include(read._tag === "Refused" ? read.why : "", "KIR-999 isn't here")
		assert.include(read._tag === "Refused" ? read.why : "", "Nothing was sent")
	})

	it("is refused for a thing that is put away", () => {
		const { board, door, call, issue } = setup()
		door.act({ command: "IssueArchive", input: { issue }, key: "archive" }, call)
		const read = attachedFor(board, ADA, 10, issue, host)
		assert.strictEqual(read._tag, "Refused")
		assert.include(read._tag === "Refused" ? read.why : "", "archived")
	})

	it("is refused when too many are named", () => {
		const { board } = setup()
		const keys = Array.from({ length: ATTACHED_MOST + 1 }, (_, index) => `KIR-${index + 1}`)
		const read = attachedFor(board, ADA, 10, keys.join(" "), host)
		assert.strictEqual(read._tag, "Refused")
		assert.include(read._tag === "Refused" ? read.why : "", `${ATTACHED_MOST} things`)
	})
})
