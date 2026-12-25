import { Option } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { backup, restore } from "../src/Backup.ts"
import { backupLines, restoringLines } from "../src/BackupLines.ts"
import { makePublicLinks } from "../src/PublicLinks.ts"
import type { GuestKinds, NewPublicLink } from "../src/PublicLinks.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const DAY = 86_400_000
const at = (file: string) => `/f/${file}`
const digest = (letter: string) => letter.repeat(64)
const link = (id: string, given: Partial<NewPublicLink> = {}): NewPublicLink => ({
	id,
	digest: digest(id.slice(-1)),
	item: { kind: "design", id: "one" },
	version: null,
	expiresAt: null,
	site: null,
	confirmed: null,
	keys: null,
	...given,
})

/** A board, and links over a kind made for the test: two items, each with a picture of its own. */
const setUp = (more: Partial<GuestKinds["design"]> = {}) => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	const names = new Map([
		["one", "First"],
		["two", "Second"],
	])
	const links = makePublicLinks(sql, {
		design: {
			title: (id) => names.get(id),
			view: ({ id, kept }, address) => {
				const title = names.get(id)
				return title === undefined
					? undefined
					: {
							title,
							body: kept ?? `<img src="${address(`picture_${id}`)}">`,
							style: "",
							script: null,
						}
			},
			mark: ({ id }) => names.get(id),
			files: ({ id }) => (names.has(id) ? [`picture_${id}`, "said", "paper"] : []),
			...more,
		},
	})
	const file = (id: string, kind: string, home: string) => {
		board.files.begin(
			{ id, name: id, kind, size: 3, digest: "a".repeat(64) },
			`blob_${id}`,
			person(ADA, 1),
		)
		sql.run("UPDATE files SET home_type = ?, home = 'h' WHERE id = ?", home, id)
	}
	file("picture_one", "image/png", "doc")
	file("picture_two", "image/png", "doc")
	file("said", "image/png", "message")
	file("paper", "application/pdf", "doc")
	return { sql, board, links, names }
}
const refusedWith = (tag: string, work: () => void) => {
	try {
		work()
	} catch (error) {
		assert.isTrue(isRefused(error) && error.tag === tag, String(error))
		return
	}
	assert.fail(`it was not refused as ${tag}`)
}

describe("a public link", () => {
	it("opens its own item and that item's pictures, and nothing of another", () => {
		const { links } = setUp()
		links.make(link("link_a"), person(ADA, 10))
		const seen = Option.getOrThrow(links.view(digest("a"), 11, at))
		assert.strictEqual(seen.title, "First")
		assert.strictEqual(seen.body, '<img src="/f/picture_one">')
		assert.strictEqual(
			Option.getOrThrow(links.file(digest("a"), "picture_one", 11)).blob,
			"blob_picture_one",
		)
		assert.isTrue(Option.isNone(links.file(digest("a"), "picture_two", 11)))
		assert.isTrue(Option.isNone(links.view(digest("b"), 11, at)))
	})

	it("sends no file of a conversation, and nothing but pictures and fonts, whatever a view names", () => {
		const { links } = setUp()
		links.make(link("link_a"), person(ADA, 10))
		assert.isTrue(Option.isNone(links.file(digest("a"), "said", 11)))
		assert.isTrue(Option.isNone(links.file(digest("a"), "paper", 11)))
	})

	it("stops at once when it is turned off, ends, loses its item, or the workspace turns links off", () => {
		const { links, names } = setUp()
		const opens = (letter: string, now: number) =>
			Option.isSome(links.view(digest(letter), now, at)) &&
			Option.isSome(links.file(digest(letter), "picture_one", now))
		links.make(link("link_a"), person(ADA, 10))
		links.make(link("link_b", { expiresAt: DAY }), person(ADA, 10))
		assert.isTrue(opens("a", 11) && opens("b", DAY - 1))
		assert.isFalse(opens("b", DAY))
		links.turn(false)
		assert.isFalse(opens("a", 12))
		refusedWith("NotAllowedHere", () => {
			links.make(link("link_c"), person(ADA, 12))
		})
		links.turn(true)
		assert.isTrue(opens("a", 13))
		names.delete("one")
		assert.isFalse(opens("a", 14))
		names.set("one", "First")
		links.revoke("link_a", person(ADA, 15))
		assert.isFalse(opens("a", 15))
		assert.deepStrictEqual(links.list(DAY), [])
		refusedWith("NotFound", () => {
			links.revoke("link_z", person(ADA, 15))
		})
	})

	it("is listed by whose it is and when it was last opened, and never by what opens it", () => {
		const { sql, links } = setUp()
		links.make(link("link_a", { expiresAt: DAY }), person(ADA, 10))
		assert.deepStrictEqual(links.list(11), [
			{
				id: "link_a",
				item: { kind: "design", id: "one" },
				title: "First",
				version: null,
				madeBy: ADA,
				madeAt: 10,
				expiresAt: DAY,
				openedAt: null,
				keptAt: null,
			},
		])
		links.view(digest("a"), 100, at)
		// a page looked at again and again writes once a minute at most
		links.view(digest("a"), 200, at)
		assert.strictEqual(links.list(201)[0]?.openedAt, 100)
		links.view(digest("a"), 60_100, at)
		assert.strictEqual(links.list(60_101)[0]?.openedAt, 60_100)
		assert.notInclude(JSON.stringify(links.list(60_101)), digest("a"))
		assert.lengthOf(backup(sql).tables["public_links"] ?? [], 1)
	})

	it("shows what was kept as it was made, for a kind that keeps it", () => {
		const { links } = setUp({ keep: (id) => `<p>${id} as it was</p>` })
		links.make(link("link_a"), person(ADA, 10))
		assert.strictEqual(
			Option.getOrThrow(links.view(digest("a"), 11, at)).body,
			"<p>one as it was</p>",
		)
	})

	it("keeps its copy until it ends and no longer, in a restored workspace too", () => {
		const { sql, links } = setUp({ keep: (id) => `<p>${id} as it was</p>` })
		assert.isNull(links.nextDue())
		links.make(link("link_a"), person(ADA, 10))
		assert.isNull(links.nextDue())
		links.make(link("link_b", { expiresAt: 2 * DAY }), person(ADA, 10))
		links.make(link("link_c", { expiresAt: DAY }), person(ADA, 10))
		assert.strictEqual(links.nextDue(), DAY)
		const restored = memory()
		const there = makeBoard(restored).publicLinks
		restore(restored, backup(sql))
		for (const [db, each] of [
			[sql, links],
			[restored, there],
		] as const) {
			const kept = () =>
				JSON.stringify(db.all("SELECT id FROM public_links WHERE kept IS NOT NULL ORDER BY id"))
			const all = kept()
			each.tend(DAY - 1)
			assert.strictEqual(kept(), all)
			each.tend(DAY)
			assert.strictEqual(kept(), '[{"id":"link_a"},{"id":"link_b"}]')
			assert.strictEqual(each.nextDue(), 2 * DAY)
			each.tend(9 * DAY)
			assert.strictEqual(kept(), '[{"id":"link_a"}]')
			assert.isNull(each.nextDue())
			assert.lengthOf(db.all("SELECT id FROM public_links"), 3)
		}
		assert.strictEqual(
			Option.getOrThrow(links.view(digest("a"), 9 * DAY, at)).body,
			"<p>one as it was</p>",
		)
		// there is no way to make an ended one good again, which would show guests nothing
		refusedWith("NotFound", () => {
			links.refresh("link_b", { site: null, confirmed: null, keys: null }, person(ADA, 9 * DAY))
		})
	})

	it("is not made for what is not there, a kind nobody can share, or an end that has passed", () => {
		const { sql, board, links } = setUp()
		refusedWith("NotFound", () => {
			links.make(link("link_a", { item: { kind: "design", id: "gone" } }), person(ADA, 10))
		})
		refusedWith("BadInput", () => {
			links.make(link("link_a", { expiresAt: 10 }), person(ADA, 10))
		})
		// a kind that shows no version alone is shared only as it is now
		refusedWith("NotFound", () => {
			links.make(link("link_a", { version: "3" }), person(ADA, 10))
		})
		const none = makePublicLinks(sql, {})
		assert.deepStrictEqual(none.offers(), [])
		refusedWith("NotFound", () => {
			none.make(link("link_a"), person(ADA, 10))
		})
		// the board's own, of a design that is not there
		refusedWith("NotFound", () => {
			board.publicLinks.make(link("link_a"), person(ADA, 10))
		})
	})

	it("opens nothing in a restored workspace until a person turns links on there", () => {
		const { sql, links } = setUp()
		links.make(link("a"), person(ADA, 10))
		const whole = memory()
		makeBoard(whole)
		restore(whole, backup(sql))
		const inLines = memory()
		makeBoard(inLines)
		const into = restoringLines(inLines)
		const lines = backupLines(sql)
		let text = ""
		for (let next = lines.next(); next !== undefined; next = lines.next()) {
			text += next
		}
		lines.close()
		for (const line of text.split("\n").slice(0, -1)) {
			into.take(line)
		}
		into.done()
		for (const to of [whole, inLines]) {
			const there = makePublicLinks(to, {
				design: {
					title: () => "First",
					view: () => ({ title: "First", body: "", style: "", script: null }),
					mark: () => "",
					files: () => [],
				},
			})
			assert.isTrue(Option.isNone(there.view(digest("a"), 20, String)))
			assert.lengthOf(there.list(20), 1)
			there.turn(true)
			assert.isTrue(Option.isSome(there.view(digest("a"), 20, String)))
		}
	})
})
