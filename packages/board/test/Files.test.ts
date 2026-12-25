import { assert, describe, it } from "vitest"
import { readFileSync } from "node:fs"
import { makeBoard } from "../src/Board.ts"
import { limitOf, SHOWN_PICTURES } from "../src/Files.ts"
import { isRefused } from "../src/Refused.ts"
import type { RefusalTag } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const HOUR = 3_600_000
const DIGEST = "a".repeat(64)
const refused = (tag: RefusalTag, work: () => void) => {
	try {
		work()
	} catch (error) {
		assert.strictEqual(isRefused(error) ? error.tag : String(error), tag)
		return
	}
	assert.fail(`expected ${tag}`)
}
const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.people.invite(BEN, person(ADA, 1))
	made.people.join(BEN, "Ben", person(BEN, 1))
	made.issues.file({ id: "t", title: "Ship" }, person(ADA, 2), "k0")
	return made
}
const png = (id: string, size = 1000) => ({
	id,
	name: `${id}.png`,
	kind: "image/png",
	size,
	digest: DIGEST,
})
const at = (who: string, when: number): Actor => person(who, when)

describe("an issue filed with pictures in its description", () => {
	const MINE = `file_${"a".repeat(32)}`
	const THEIRS = `file_${"b".repeat(32)}`
	const LOST = `file_${"c".repeat(32)}`

	it("takes the pictures its filer uploaded, and files all the same when one cannot be taken", () => {
		const made = board()
		const { files, issues } = made
		files.begin(png(MINE), "blob-mine", at(ADA, 10))
		files.begin(png(THEIRS), "blob-theirs", at(BEN, 10))
		const description = [MINE, THEIRS, LOST].map((id) => `![shot](/api/files/${id})`).join("\n\n")
		const filed = issues.file(
			{ id: "n1", title: "With pictures", description },
			at(ADA, 20),
			"k-n1",
		)
		// what Ada uploaded is on the issue; another's is not, and one that is not there is passed over
		assert.deepStrictEqual([files.get(MINE)?.homeType, files.get(MINE)?.home], ["issue", filed.id])
		assert.isNull(files.get(THEIRS)?.home ?? null)
		// filing again with the same key attaches nothing twice and files nothing twice
		assert.strictEqual(
			issues.file({ id: "n1", title: "With pictures", description }, at(ADA, 21), "k-n1").id,
			filed.id,
		)
	})
})

describe("files", () => {
	it("are uploaded first, within their kind's limit, then attached by whoever uploaded them", () => {
		const { files, issues } = board()
		refused("BadInput", () => files.begin(png("big", 21 * 1024 * 1024), "blob-big", at(ADA, 10)))
		refused("BadInput", () =>
			files.begin({ ...png("bad"), digest: "nope" }, "blob-bad", at(ADA, 10)),
		)
		assert.strictEqual(files.begin(png("f"), "blob-f", at(ADA, 10)), "blob-f")
		refused("IdTaken", () => files.begin(png("f"), "blob-other", at(ADA, 11)))
		// until it is attached it is its uploader's alone
		refused("NotFound", () => files.bytesOf("f", at(BEN, 12)))
		assert.strictEqual(files.bytesOf("f", at(ADA, 12)).blob, "blob-f")
		refused("NotYours", () => files.attach("f", "issue", "t", at(BEN, 13), "a0"))
		refused("NotFound", () => files.attach("f", "issue", "missing", at(ADA, 13), "a1"))
		const attached = files.attach("f", "issue", "t", at(ADA, 14), "a2")
		assert.deepStrictEqual([attached.homeType, attached.home], ["issue", "t"])
		// a retry attaches nothing twice, and a second home is refused
		assert.strictEqual(files.attach("f", "issue", "t", at(ADA, 15), "a2").id, "f")
		refused("IdTaken", () => files.attach("f", "issue", "t", at(ADA, 16), "a3"))
		assert.deepStrictEqual(
			files.of("issue", "t").map((file) => file.name),
			["f.png"],
		)
		assert.strictEqual(files.bytesOf("f", at(BEN, 17)).file.kind, "image/png")
		// archived, it is no longer served or listed; nothing attaches to an archived issue
		files.edit("f", false, true, at(ADA, 18), "e1")
		refused("NotFound", () => files.bytesOf("f", at(ADA, 19)))
		assert.deepStrictEqual(files.of("issue", "t"), [])
		issues.edit("t", "archived", false, true, at(ADA, 20), "e2")
		files.begin(png("g"), "blob-g", at(ADA, 21))
		refused("NotFound", () => files.attach("g", "issue", "t", at(ADA, 22), "a4"))
	})

	it("a doc carries files, a page and a design file alike; a purged doc takes them, a backup keeps them", () => {
		const made = board()
		made.docs.create({ id: "d", title: "Plan", text: "" }, at(ADA, 3), "kd")
		made.docs.create({ id: "g", kind: "design", title: "Screens", text: "" }, at(ADA, 3), "kg")
		for (const [file, doc] of [
			["f1", "d"],
			["f2", "g"],
		] as const) {
			made.files.begin(png(file), `blob-${file}`, at(ADA, 10))
			assert.isFalse(made.files.attachedTo("doc", doc, file))
			made.files.attach(file, "doc", doc, at(ADA, 11), `a-${file}`)
			assert.isTrue(made.files.attachedTo("doc", doc, file))
		}
		// attached to that doc and no other; an archived file is not attached to anything
		assert.isFalse(made.files.attachedTo("doc", "g", "f1"))
		assert.isFalse(made.files.attachedTo("issue", "d", "f1"))
		assert.deepStrictEqual(
			made.files.of("doc", "d").map((file) => file.name),
			["f1.png"],
		)
		const copy = makeBoard(memory())
		copy.restore(made.backup())
		assert.isTrue(copy.files.attachedTo("doc", "d", "f1"))
		made.files.edit("f2", false, true, at(ADA, 12), "e1")
		assert.isFalse(made.files.attachedTo("doc", "g", "f2"))
		// everyone reads a doc's file; the doc purged, the file is gone with it
		assert.strictEqual(made.files.bytesOf("f1", at(BEN, 13)).file.name, "f1.png")
		made.docs.edit("d", "archived", false, true, at(ADA, 14), "ka")
		made.docs.purge("d", at(ADA, 15), "kp")
		refused("NotFound", () => made.files.bytesOf("f1", at(ADA, 16)))
		assert.isFalse(made.files.attachedTo("doc", "d", "f1"))
	})

	it("an upload nobody attaches within the hour is forgotten, and its bytes are handed over to delete", () => {
		const { files } = board()
		files.begin(png("late"), "blob-late", at(ADA, 10))
		files.begin(png("kept"), "blob-kept", at(ADA, 10))
		files.attach("kept", "issue", "t", at(ADA, 11), "a")
		refused("NotFound", () => files.attach("late", "issue", "t", at(ADA, 12 + HOUR), "b"))
		assert.deepStrictEqual(files.sweep(10 + HOUR), ["blob-late"])
		// answered again until its bytes are said to be deleted, then no more
		assert.deepStrictEqual(files.sweep(11 + HOUR), ["blob-late"])
		files.swept(["blob-late"])
		files.swept(["blob-late"])
		assert.deepStrictEqual(files.sweep(11 + HOUR), [])
		assert.isUndefined(files.get("late"))
		assert.strictEqual(files.get("kept")?.home, "t")
	})

	it("all that is on an issue's docs goes with the issue: files, comments, and tables with their rows", () => {
		const made = board()
		made.docs.create({ id: "d", title: "Plan", text: "", home: "issue:t" }, at(ADA, 3), "kd")
		made.docs.create({ id: "under", title: "Under", text: "", home: "doc:d" }, at(ADA, 3), "ku")
		made.messages.post({ id: "m", homeType: "doc", home: "under", body: "Hm" }, at(ADA, 4), "km")
		made.tables.create({ id: "tb", title: "Costs", doc: "d" }, at(ADA, 4), "kt")
		made.tables.addRow({ id: "row", table: "tb", cells: {} }, at(ADA, 5), "kr")
		made.docs.create({ id: "deep", title: "Deep", text: "", home: "row:row" }, at(ADA, 6), "kp")
		for (const [file, home, id] of [
			["f1", "doc", "under"],
			["f2", "message", "m"],
			["f3", "doc", "deep"],
		] as const) {
			made.files.begin(png(file), `blob-${file}`, at(ADA, 10))
			made.files.attach(file, home, id, at(ADA, 11), `a-${file}`)
		}
		made.issues.edit("t", "archived", false, true, at(ADA, 20), "x")
		made.issues.purge("t", at(ADA, 21), "p")
		const { tables } = made.backup()
		for (const table of ["docs", "messages", "data_tables", "data_rows", "files"]) {
			assert.deepStrictEqual(tables[table], [], table)
		}
		assert.deepStrictEqual(made.files.sweep(22).toSorted(), ["blob-f1", "blob-f2", "blob-f3"])
	})

	it("a copy has pictures of its own, whatever is done to the first's; the bytes go with the last", () => {
		const made = board()
		const { files, issues, docs } = made
		const put = (file: string, home: "issue" | "doc", id: string) => {
			files.begin(png(file), `blob-${file}`, at(ADA, 10))
			files.attach(file, home, id, at(ADA, 11), `a-${file}`)
		}
		put("shot", "issue", "t")
		issues.edit("t", "description", "", "![shot](/api/files/shot)", at(ADA, 12), "d")
		const issue = issues.copy("t", "t2", at(BEN, 13), "c")
		docs.create({ id: "d", title: "Plan", text: "" }, at(ADA, 14), "kd")
		put("chart", "doc", "d")
		const text =
			"![chart](/api/files/chart) and [again](/api/files/chart), not [that](/api/files/none)"
		const doc = docs.create({ id: "d2", title: "Plan copy", text, copyOf: "d" }, at(BEN, 15), "e")
		assert.deepStrictEqual(
			[issue.description, doc.text],
			["![shot](/api/files/t2-file-1)", text.replaceAll("chart)", "d2-file-1)")],
		)
		assert.deepStrictEqual(
			files.of("doc", "d2").map(({ id, name }) => [id, name]),
			[["d2-file-1", "chart.png"]],
		)
		// put away on the first, then the first erased: the copy's is there all the while
		files.edit("chart", false, true, at(ADA, 20), "away")
		assert.strictEqual(files.bytesOf("d2-file-1", at(BEN, 21)).blob, "blob-chart")
		docs.edit("d", "archived", false, true, at(ADA, 22), "x")
		docs.purge("d", at(ADA, 23), "p")
		assert.isUndefined(files.get("chart"))
		assert.deepStrictEqual(files.sweep(24), [])
		assert.strictEqual(files.bytesOf("d2-file-1", at(BEN, 24)).blob, "blob-chart")
		const states = () => made.copies.count()
		assert.deepStrictEqual(states(), { kept: 0, waiting: 2, missing: 0 })
		// each file's bytes are looked for once, however many files have them
		assert.deepStrictEqual(
			made.copies
				.due(HOUR, 10)
				.map(({ blob }) => blob)
				.toSorted(),
			["blob-chart", "blob-shot"],
		)
		docs.edit("d2", "archived", false, true, at(ADA, 25), "x2")
		docs.purge("d2", at(ADA, 26), "p2")
		assert.deepStrictEqual(files.sweep(27), ["blob-chart"])
		assert.deepStrictEqual(states(), { kept: 0, waiting: 1, missing: 0 })
	})

	it("a picture that something else still shows is that one's when the first is erased; the rest goes", () => {
		const made = board()
		const { files, issues, docs } = made
		const put = (file: string, home: "issue" | "doc", id: string) => {
			files.begin(png(file), `blob-${file}`, at(ADA, 10))
			files.attach(file, home, id, at(ADA, 11), `a-${file}`)
		}
		put("shot", "issue", "t")
		put("loose", "issue", "t")
		issues.edit("t", "description", "", "![shot](/api/files/shot)", at(ADA, 12), "d")
		// as copies made before they had files of their own do, and what is pasted from one to another
		issues.file(
			{ id: "t2", title: "Again", description: "![shot](/api/files/shot)" },
			at(ADA, 13),
			"c",
		)
		issues.edit("t", "archived", false, true, at(ADA, 20), "x")
		issues.purge("t", at(ADA, 21), "p")
		assert.deepStrictEqual([files.get("shot")?.homeType, files.get("shot")?.home], ["issue", "t2"])
		assert.strictEqual(files.bytesOf("shot", at(BEN, 22)).blob, "blob-shot")
		assert.isUndefined(files.get("loose"))
		assert.deepStrictEqual(files.sweep(23), ["blob-loose"])
		// a doc's too, and it goes with the last that shows it
		docs.create({ id: "d", title: "Plan", text: "" }, at(ADA, 30), "kd")
		put("chart", "doc", "d")
		docs.create(
			{ id: "d2", title: "Plan copy", text: "![chart](/api/files/chart)" },
			at(ADA, 31),
			"kd2",
		)
		for (const [id, holder] of [
			["d", "d2"],
			["d2", undefined],
		] as const) {
			docs.edit(id, "archived", false, true, at(ADA, 40), `x-${id}`)
			docs.purge(id, at(ADA, 41), `p-${id}`)
			assert.strictEqual(files.get("chart")?.home, holder)
		}
	})

	it("a message's file goes with it, whoever else wrote its address", () => {
		const { files, issues, messages } = board()
		messages.post({ id: "m", homeType: "issue", home: "t", body: "See" }, at(ADA, 5), "m")
		files.begin(png("said"), "blob-said", at(ADA, 10))
		files.attach("said", "message", "m", at(ADA, 11), "a")
		issues.file(
			{ id: "o", title: "Other", description: "![said](/api/files/said)" },
			at(BEN, 12),
			"o",
		)
		issues.edit("t", "archived", false, true, at(ADA, 20), "x")
		issues.purge("t", at(ADA, 21), "p")
		assert.isUndefined(files.get("said"))
	})

	it("a message carries at most ten, and purging the issue takes its files and its messages' files", () => {
		const made = board()
		const { files, messages, issues } = made
		messages.post({ id: "m", homeType: "issue", home: "t", body: "See these." }, at(ADA, 5), "m")
		for (let n = 0; n < 10; n += 1) {
			files.begin(png(`m${n}`), `blob-m${n}`, at(ADA, 10))
			files.attach(`m${n}`, "message", "m", at(ADA, 11), `am${n}`)
		}
		files.begin(png("m10"), "blob-m10", at(ADA, 10))
		refused("BadInput", () => files.attach("m10", "message", "m", at(ADA, 11), "am10"))
		files.abandon("m10")
		files.begin(png("onIssue"), "blob-issue", at(ADA, 10))
		files.attach("onIssue", "issue", "t", at(ADA, 11), "at")
		made.files.swept(made.files.sweep(12))
		issues.edit("t", "archived", false, true, at(ADA, 20), "x")
		issues.purge("t", at(ADA, 21), "p")
		assert.isUndefined(files.get("onIssue"))
		assert.isUndefined(files.get("m3"))
		assert.strictEqual(files.sweep(22).length, 11)
		assert.isFalse(JSON.stringify(made.backup()).includes("m3.png"))
	})

	it("a message is posted with its files, or not at all; with a file it needs no words", () => {
		const made = board()
		const { files, messages } = made
		const post = (id: string, body: string, named: ReadonlyArray<string>, key: string) =>
			made.postMessage({ id, homeType: "issue", home: "t", body, files: named }, at(ADA, 20), key)
		refused("BadInput", () => post("m0", "", [], "p0"))
		files.begin(png("mine"), "blob-mine", at(ADA, 10))
		files.begin(png("bens"), "blob-bens", at(BEN, 10))
		// one file that isn't the poster's: nothing is posted, and nothing attached
		refused("NotYours", () => post("m1", "Two files", ["mine", "bens"], "p1"))
		assert.isUndefined(messages.get("m1"))
		assert.strictEqual(files.get("mine")?.home, null)
		assert.strictEqual(post("m2", "", ["mine"], "p2").body, "")
		assert.deepStrictEqual(
			files.of("message", "m2").map((file) => file.id),
			["mine"],
		)
		// a retry answers the same message and attaches nothing again
		assert.strictEqual(post("m2", "", ["mine"], "p2").id, "m2")
		assert.strictEqual(files.of("message", "m2").length, 1)
	})

	it("one undo takes back a message with its files, and the next press is the change before it", () => {
		const made = board()
		const { files, messages, issues } = made
		issues.edit("t", "title", issues.get("t")?.title ?? "", "Renamed first", at(ADA, 15), "e1")
		files.begin(png("one"), "blob-one", at(ADA, 16))
		files.begin(png("two"), "blob-two", at(ADA, 16))
		made.postMessage(
			{ id: "m", homeType: "issue", home: "t", body: "", files: ["one", "two"] },
			at(ADA, 20),
			"p",
		)
		const undone = made.undoLast(at(ADA, 30), 12, "u1")
		// the message, not its last file: nothing is left standing with a file gone
		assert.deepStrictEqual([undone.type, undone.record], ["message", "m"])
		assert.strictEqual(messages.get("m")?.archived, true)
		assert.strictEqual(files.of("message", "m").length, 2)
		// pressed again it walks past the files to what was done before the post
		const earlier = made.undoLast(at(ADA, 31), 12, "u2")
		assert.deepStrictEqual([earlier.type, earlier.record], ["issue", "t"])
		// and undoing the undo brings the message back with both files
		if (undone.line !== undefined) {
			made.undo(undone.line, at(ADA, 32), "r1")
		}
		assert.strictEqual(messages.get("m")?.archived, false)
		assert.strictEqual(files.of("message", "m").length, 2)
	})

	it("a file attached by itself is still its own undo step", () => {
		const made = board()
		const { files } = made
		files.begin(png("alone"), "blob-alone", at(ADA, 16))
		files.attach("alone", "issue", "t", at(ADA, 17), "a1")
		const undone = made.undoLast(at(ADA, 30), 12, "u1")
		assert.deepStrictEqual([undone.type, undone.record], ["file", "alone"])
	})
})

const frame = (id: string, address = "https://design.example/file/1?node=7") => ({
	id,
	homeType: "issue" as const,
	home: "t",
	address,
	title: "Checkout frame",
})

describe("attachments", () => {
	it("an address is attached to a live record once, links only to its own app, and moves nothing", () => {
		const made = board()
		const { attachments, issues } = made
		refused("BadInput", () =>
			attachments.attach(frame("x", "javascript:alert(1)"), at(ADA, 3), "a0"),
		)
		refused("BadInput", () => attachments.attach(frame("x", "not an address"), at(ADA, 3), "a0"))
		const before = issues.get("t")
		const attached = attachments.attach(frame("a"), at(ADA, 4), "a1")
		assert.strictEqual(attached.app, "design.example")
		refused("IdTaken", () => attachments.attach(frame("b"), at(BEN, 5), "a2"))
		// the issue itself is as it was
		assert.deepStrictEqual(issues.get("t"), before)
		// detached, then attached again: the same attachment comes back
		attachments.edit("a", false, true, at(ADA, 6), "d1")
		assert.deepStrictEqual(attachments.of("issue", "t"), [])
		assert.strictEqual(attachments.attach(frame("c"), at(BEN, 7), "a3").id, "a")
		assert.strictEqual(attachments.of("issue", "t").length, 1)
		// nothing is attached to an archived issue, or changed on one; a purge takes them along
		issues.edit("t", "archived", false, true, at(ADA, 8), "x1")
		refused("NotFound", () =>
			attachments.attach(frame("d", "https://other.example/1"), at(ADA, 9), "a4"),
		)
		refused("Archived", () => attachments.edit("a", false, true, at(ADA, 9), "d2"))
		issues.purge("t", at(ADA, 10), "p")
		assert.isUndefined(attachments.get("a"))
	})
})

describe("emoji", () => {
	it("a member puts their own emoji on a message and takes it off; it goes with the message", () => {
		const made = board()
		const { emoji, messages, issues } = made
		messages.post({ id: "m", homeType: "issue", home: "t", body: "Shipped." }, at(ADA, 5), "m")
		refused("NotFound", () => emoji.set("missing", "🎉", true, at(ADA, 6)))
		refused("BadInput", () => emoji.set("m", "two words", true, at(ADA, 6)))
		emoji.set("m", "🎉", true, at(ADA, 6))
		emoji.set("m", "🎉", true, at(ADA, 7))
		emoji.set("m", "🎉", true, at(BEN, 8))
		emoji.set("m", "👀", true, at(BEN, 9))
		assert.deepStrictEqual(emoji.on(["m"]), [
			{ message: "m", emoji: "🎉", members: [ADA, BEN] },
			{ message: "m", emoji: "👀", members: [BEN] },
		])
		// Ben's off is Ben's alone: Ada's stays, and the message's words never moved
		emoji.set("m", "🎉", false, at(BEN, 10))
		assert.deepStrictEqual(emoji.on(["m"])[0]?.members, [ADA])
		assert.strictEqual(messages.get("m")?.body, "Shipped.")
		issues.edit("t", "archived", false, true, at(ADA, 11), "x")
		issues.purge("t", at(ADA, 12), "p")
		assert.isFalse(JSON.stringify(made.backup()).includes("🎉"))
	})
})

// The kinds a page shows in itself were written in three files (the limit here, what the server
// serves to be shown, what a thread draws as a thumbnail) and could drift: a kind the thread
// drew that the server only let download would be a broken thumbnail.
describe("the pictures a page may show", () => {
	it("leave out a drawing that may hold script, and each has an image's size limit", () => {
		assert.isFalse(SHOWN_PICTURES.has("image/svg+xml"))
		for (const kind of SHOWN_PICTURES) {
			assert.strictEqual(limitOf(kind), limitOf("image/svg+xml"), kind)
		}
		assert.isBelow(limitOf("image/png"), limitOf("application/pdf"))
	})

	it("are spelled in this one list: the server and the thread take it from here", () => {
		for (const file of [
			"../../../apps/server/src/FileRoutes.ts",
			"../../../apps/app/src/thread/MessageView.ts",
		]) {
			const source = readFileSync(new URL(file, import.meta.url), "utf8")
			assert.include(source, "SHOWN_PICTURES", file)
			assert.notMatch(source, /"image\/(?:png|jpeg|webp|gif|avif)"/u, file)
		}
	})
})
