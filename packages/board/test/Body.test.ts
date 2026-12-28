import { assert, describe, it } from "vitest"
import {
	apply,
	applyAll,
	blocksOf,
	editsToOps,
	empty,
	fromMarkdown,
	placeBetween,
	restore,
	settled,
	revert,
	revertOps,
	shown,
	snapshot,
	toMarkdown,
} from "../src/Body.ts"
import type { Body, Edit, Op, Slot } from "../src/Body.ts"
import { digestOf } from "../src/TextDigest.ts"

// The engine's rules, on op sequences made from a seed: the same seed makes the same
// sequence, so a failure names the seed that shows it.

/** A small seeded generator (mulberry32): numbers in [0, 1). */
const seeded = (seed: number) => {
	let state = seed >>> 0
	return () => {
		state = (state + 0x6d_2b_79_f5) >>> 0
		let mixed = state
		mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1)
		mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61)
		return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296
	}
}

const SEEDS = Array.from({ length: 200 }, (_, index) => index + 1)
const ITEMS = ["a", "b"] as const
const KINDS = ["paragraph", "heading", "listItem", "later-kind"] as const
const SLOTS = ["place", "content", "deleted", "gap"] as const satisfies ReadonlyArray<Slot>
const VALUES = {
	place: ["1", "5", "5", "c", "z"],
	content: ["", "one", "two", "# three"],
	deleted: ["", "1"],
	gap: ["0", "1", "3"],
} as const satisfies Record<Slot, ReadonlyArray<string>>

/** Ops over two items, some of them ones the engine must refuse, some sent twice. */
const sequence = (seed: number, length = 30): ReadonlyArray<Op> => {
	const next = seeded(seed)
	const pick = <A>(from: readonly [A, ...Array<A>]): A =>
		from[Math.floor(next() * from.length)] ?? from[0]
	const ops: Array<Op> = []
	for (let index = 0; index < length; index += 1) {
		const roll = next()
		const item = pick(ITEMS)
		const [sent, ...others] = ops
		if (roll < 0.1 && sent !== undefined) {
			// a retry: the same op again
			ops.push(pick([sent, ...others]))
		} else if (roll < 0.35) {
			ops.push({
				id: `${seed}:${index}`,
				item,
				action: "add",
				slot: "place",
				before: null,
				after: pick(VALUES.place),
				kind: pick(KINDS),
			})
		} else {
			const slot = pick(SLOTS)
			ops.push({
				id: `${seed}:${index}`,
				item,
				action: "set",
				slot,
				before: pick(VALUES[slot]),
				after: pick(VALUES[slot]),
				...(next() < 0.3 ? { strict: true } : {}),
				// now and then an op that tries to change a kind: never taken
				...(next() < 0.1 ? { kind: pick(KINDS) } : {}),
			})
		}
	}
	return ops
}

const ids = (prefix: string) => {
	let made = 0
	return () => `${prefix}${(made += 1)}`
}

const built = (seed: number): Body => applyAll(empty, sequence(seed)).body

/** An add of the item "a", as an editor's new line or its undo sends it. */
const add = (id: string, place: string, kind = "paragraph"): Op => ({
	id,
	item: "a",
	action: "add",
	slot: "place",
	before: null,
	after: place,
	kind,
})

describe("the Body engine, on generated op sequences", () => {
	it("OpAppliesOnce: an op sent again does nothing", () => {
		for (const seed of SEEDS) {
			let body = empty
			for (const op of sequence(seed)) {
				const first = apply(body, op)
				const again = apply(first.body, op)
				if (first.outcome === "applied") {
					assert.strictEqual(again.outcome, "nothing", `seed ${seed}`)
				}
				assert.strictEqual(again.body, first.body, `seed ${seed}`)
				body = first.body
			}
		}
	})

	it("only an applied op changes the body", () => {
		for (const seed of SEEDS) {
			let body = empty
			for (const op of sequence(seed)) {
				const result = apply(body, op)
				if (result.outcome !== "applied") {
					assert.strictEqual(result.body, body, `seed ${seed}`)
				}
				body = result.body
			}
		}
	})

	it("OpIsImmutable: the log holds each applied op as it was sent, in order", () => {
		for (const seed of SEEDS) {
			const ops = sequence(seed)
			const { body, outcomes } = applyAll(empty, ops)
			const applied = ops.filter((_, index) => outcomes[index] === "applied")
			assert.deepStrictEqual(
				body.log.map((each) => each.op),
				applied,
				`seed ${seed}`,
			)
		}
	})

	it("BlockKindNeverChanges: an item keeps the kind it was added with", () => {
		for (const seed of SEEDS) {
			const first = new Map<string, string>()
			let body = empty
			for (const op of sequence(seed)) {
				body = apply(body, op).body
				for (const item of body.items.values()) {
					const kind = first.get(item.id) ?? item.kind
					first.set(item.id, kind)
					assert.strictEqual(item.kind, kind, `seed ${seed}`)
				}
			}
		}
	})

	it("a strict op is refused as Changed when its part moved on, and applies when it has not", () => {
		for (const seed of SEEDS) {
			let body = empty
			for (const op of sequence(seed)) {
				const item = body.items.get(op.item)
				const result = apply(body, op)
				if (
					op.action === "set" &&
					op.strict === true &&
					item !== undefined &&
					op.kind === undefined
				) {
					const seen = body.log.some((each) => each.op.id === op.id)
					// an item that is deleted takes no strict word, but its deletion can be taken back
					const clash =
						item[op.slot] !== op.before || (item.deleted !== "" && op.slot !== "deleted")
					const expected = seen ? "nothing" : clash ? "Changed" : "applied"
					assert.strictEqual(result.outcome, expected, `seed ${seed}`)
				}
				body = result.body
			}
		}
	})

	it("a strict op on an item that is deleted is a clash, whichever part it names, but not an undo of its deletion", () => {
		for (const seed of SEEDS) {
			let body = empty
			for (const op of sequence(seed)) {
				const item = body.items.get(op.item)
				const result = apply(body, op)
				const fresh = !body.log.some((each) => each.op.id === op.id)
				if (
					fresh &&
					op.action === "set" &&
					op.strict === true &&
					op.kind === undefined &&
					item !== undefined &&
					item.deleted !== "" &&
					op.slot !== "deleted"
				) {
					assert.strictEqual(result.outcome, "Changed", `seed ${seed}`)
					assert.strictEqual(result.body, body, `seed ${seed}`)
				}
				body = result.body
			}
		}
	})

	it("their words typed into an item someone else deleted are not taken as saved", () => {
		const made = applyAll(empty, [
			add("a1", "m"),
			{ id: "a2", item: "a", action: "set", slot: "content", before: "", after: "one" },
			{ id: "a3", item: "a", action: "set", slot: "deleted", before: "", after: "1" },
		]).body
		const typed = apply(made, {
			id: "a4",
			item: "a",
			action: "set",
			slot: "content",
			before: "one",
			after: "two",
			strict: true,
		})
		assert.strictEqual(typed.outcome, "Changed")
		assert.strictEqual(typed.body.items.get("a")?.content, "one")
		// undoing the deletion is still taken, and then words can be written again
		const back = apply(made, {
			id: "a5",
			item: "a",
			action: "set",
			slot: "deleted",
			before: "1",
			after: "",
			strict: true,
		})
		assert.strictEqual(back.outcome, "applied")
		// a write that is not strict is still the last writer's, as before
		assert.strictEqual(
			apply(made, {
				id: "a6",
				item: "a",
				action: "set",
				slot: "content",
				before: "one",
				after: "two",
			}).outcome,
			"applied",
		)
	})

	it("a delete that names the words its writer saw is refused when those words changed since, and goes through when they did not", () => {
		const made = applyAll(empty, [
			add("d1", "m"),
			{ id: "d2", item: "a", action: "set", slot: "content", before: "", after: "one" },
		]).body
		const deleting = (id: string, seen?: string): Op => ({
			id,
			item: "a",
			action: "set",
			slot: "deleted",
			before: "",
			after: "1",
			strict: true,
			...(seen === undefined ? {} : { seen }),
		})
		// the words are as the writer saw them: the delete goes through
		const same = apply(made, deleting("d3", digestOf("one")))
		assert.strictEqual(same.outcome, "applied")
		assert.strictEqual(same.body.items.get("a")?.deleted, "1")
		// someone wrote other words after the writer read them: their words are not deleted unseen
		const theirs = apply(made, {
			id: "d4",
			item: "a",
			action: "set",
			slot: "content",
			before: "one",
			after: "theirs",
		}).body
		const refused = apply(theirs, deleting("d5", digestOf("one")))
		assert.strictEqual(refused.outcome, "Changed")
		assert.strictEqual(refused.body.items.get("a")?.deleted, "")
		assert.strictEqual(refused.body, theirs)
		// an op from before this field, with no words named, deletes as it did
		assert.strictEqual(apply(theirs, deleting("d6")).outcome, "applied")
		// and taking a deletion back is never held to words
		const gone = apply(theirs, deleting("d7")).body
		assert.strictEqual(
			apply(gone, {
				id: "d8",
				item: "a",
				action: "set",
				slot: "deleted",
				before: "1",
				after: "",
				strict: true,
				seen: digestOf("something else"),
			}).outcome,
			"applied",
		)
	})

	it("RevertRestoresExactly: undoing an op shows what was shown before it", () => {
		for (const seed of SEEDS) {
			let body = empty
			const makeId = ids(`undo:${seed}:`)
			for (const op of sequence(seed)) {
				const result = apply(body, op)
				if (result.outcome === "applied") {
					const undone = applyAll(result.body, revert(result.body, op.id, makeId))
					// words written into an item that is deleted are hidden, and an undo of them is a clash
					// (nothing shown differs): only so is an undo ever not taken
					const hidden =
						op.action === "set" &&
						op.slot !== "deleted" &&
						result.body.items.get(op.item)?.deleted !== ""
					assert.isTrue(
						undone.outcomes.every((outcome) => outcome === "applied" || hidden),
						`seed ${seed}`,
					)
					assert.deepStrictEqual(snapshot(undone.body), snapshot(body), `seed ${seed}`)
				}
				body = result.body
			}
		}
	})

	it("an item deleted and added again with its kind comes back where the add puts it", () => {
		const gone = applyAll(empty, [
			add("1", "5"),
			{ id: "2", item: "a", action: "set", slot: "content", before: "", after: "Two." },
			{ id: "3", item: "a", action: "set", slot: "deleted", before: "", after: "1" },
		]).body
		// an editor's undo: the same item, added again
		const back = applyAll(gone, [
			add("4", "7"),
			{ id: "5", item: "a", action: "set", slot: "content", before: "", after: "Two." },
		])
		assert.deepStrictEqual(back.outcomes, ["applied", "applied"])
		assert.deepStrictEqual(snapshot(back.body).items, [
			{ id: "a", kind: "paragraph", place: "7", content: "Two.", gap: "1" },
		])
		// undone, it is gone again
		const undone = applyAll(back.body, revert(back.body, "4", ids("u")))
		assert.deepStrictEqual(snapshot(undone.body).items, [])
		// one that is shown is still added once, and one deleted keeps its kind
		assert.strictEqual(apply(back.body, add("6", "9")).outcome, "Refused")
		assert.strictEqual(apply(gone, add("7", "9", "heading")).outcome, "Refused")
	})

	it("an undo does not overwrite a part someone changed since", () => {
		const added = applyAll(empty, [
			{
				id: "1",
				item: "a",
				action: "add",
				slot: "place",
				before: null,
				after: "5",
				kind: "paragraph",
			},
			{ id: "2", item: "a", action: "set", slot: "content", before: "", after: "mine" },
			{ id: "3", item: "a", action: "set", slot: "content", before: "mine", after: "theirs" },
		]).body
		const undone = applyAll(added, revert(added, "2", ids("u")))
		assert.deepStrictEqual(undone.outcomes, ["Changed"])
		assert.strictEqual(undone.body, added)
	})

	it("RestoreIsExact: restoring a version shows exactly that version", () => {
		for (const seed of SEEDS) {
			const then = built(seed)
			const version = snapshot(then)
			const later = applyAll(then, sequence(seed + 10_000)).body
			const restored = applyAll(later, restore(later, version, ids(`restore:${seed}:`)))
			assert.deepStrictEqual(snapshot(restored.body), version, `seed ${seed}`)
			// and onto a body that never had these items
			const fresh = applyAll(empty, restore(empty, version, ids(`fresh:${seed}:`)))
			assert.deepStrictEqual(snapshot(fresh.body), version, `seed ${seed}`)
		}
	})

	it("deleted items stay: nothing is ever removed", () => {
		for (const seed of SEEDS) {
			let body = empty
			for (const op of sequence(seed)) {
				const result = apply(body, op)
				for (const id of body.items.keys()) {
					assert.isTrue(result.body.items.has(id), `seed ${seed}`)
				}
				body = result.body
			}
		}
	})
})

describe("places", () => {
	it("a place between two sorts between them, and leaves room under itself", () => {
		for (const seed of SEEDS) {
			const next = seeded(seed)
			const places = [placeBetween("", null)]
			for (let step = 0; step < 60; step += 1) {
				const at = Math.floor(next() * (places.length + 1))
				const after = places[at - 1] ?? ""
				const before = places[at] ?? null
				const made = placeBetween(after, before)
				assert.isTrue(made > after, `seed ${seed}: ${made} after ${after}`)
				assert.isTrue(before === null || made < before, `seed ${seed}: ${made} before ${before}`)
				assert.isFalse(made.endsWith("0"), `seed ${seed}: ${made}`)
				places.splice(at, 0, made)
			}
		}
	})
})

const BLOCKS = [
	"A paragraph.",
	"Another, on\ntwo lines.",
	"# A heading",
	"## A smaller one",
	"- first",
	"- second",
	"1. numbered",
	"> quoted",
	"```\ncode\n\nwith a blank line\n```",
	"---",
	"| a | b |\n| - | - |\n| 1 | 2 |",
	"![a picture](/files/f1)",
]

/** A text of blocks from the pool, as the engine itself writes text. */
const textOf = (seed: number) => {
	const next = seeded(seed)
	const count = Math.floor(next() * 7)
	const blocks = Array.from(
		{ length: count },
		() => BLOCKS[Math.floor(next() * BLOCKS.length)] ?? "",
	)
	const makeId = ids(`t${seed}:`)
	return toMarkdown(applyAll(empty, fromMarkdown(empty, blocks.join("\n\n"), makeId)).body)
}

describe("the body as markdown", () => {
	it("recognizes a picture with nested caption brackets and parentheses in its address", () => {
		assert.strictEqual(
			blocksOf("![New [draft]](https://example.com/second_(1).png)")[0]?.kind,
			"image",
		)
	})
	it("a text saved whole is the text shown", () => {
		for (const seed of SEEDS) {
			const first = textOf(seed)
			const second = textOf(seed + 5000)
			const makeId = ids(`m${seed}:`)
			const one = applyAll(empty, fromMarkdown(empty, first, makeId))
			assert.isTrue(
				one.outcomes.every((outcome) => outcome === "applied"),
				`seed ${seed}`,
			)
			assert.strictEqual(toMarkdown(one.body), first, `seed ${seed}`)
			const two = applyAll(one.body, fromMarkdown(one.body, second, makeId))
			assert.isTrue(
				two.outcomes.every((outcome) => outcome === "applied"),
				`seed ${seed}`,
			)
			assert.strictEqual(toMarkdown(two.body), second, `seed ${seed}`)
		}
	})

	it("a text saved again unchanged makes no ops", () => {
		for (const seed of SEEDS) {
			const text = textOf(seed)
			const body = applyAll(empty, fromMarkdown(empty, text, ids("a"))).body
			assert.deepStrictEqual(fromMarkdown(body, text, ids("b")), [], `seed ${seed}`)
		}
	})

	it("a change to one block leaves the others' items alone", () => {
		const makeId = ids("c")
		const body = applyAll(empty, fromMarkdown(empty, "One.\n\nTwo.\n\nThree.\n", makeId)).body
		const before = shown(body)
		const ops = fromMarkdown(body, "One.\n\nTwo, changed.\n\nThree.\n", makeId)
		assert.deepStrictEqual(
			ops.map(({ item, action, slot, after }) => ({ item, action, slot, after })),
			[{ item: before[1]?.id, action: "set", slot: "content", after: "Two, changed." }],
		)
	})

	it("a block put in the middle goes between its neighbours, which keep their items", () => {
		const makeId = ids("d")
		const body = applyAll(empty, fromMarkdown(empty, "One.\n\nThree.\n", makeId)).body
		const before = shown(body).map((item) => item.id)
		const after = applyAll(body, fromMarkdown(body, "One.\n\n# Two\n\nThree.\n", makeId)).body
		const now = shown(after)
		assert.deepStrictEqual([now[0]?.id, now[2]?.id], before)
		assert.strictEqual(now[1]?.kind, "heading")
	})

	it("a text written any way comes back the same, as far as settled says", () => {
		const texts = [
			"- a\n\n- b\n",
			"One.\n\n\n\nTwo.\n",
			"text\n```\ncode\n```\nmore\n",
			"No newline at end",
			"\n\nStarts late.\n",
			"1. a\n2. b\n\n- [ ] c\n",
			"# H\nright under it\n\n\n> quoted\n> twice\n- item\n  continued\n",
			"a\r\n\r\nb\r\n",
			"a\n   \nb\n\n\n",
			"",
			"\n\n",
		]
		for (const text of texts) {
			const body = applyAll(empty, fromMarkdown(empty, text, ids("x"))).body
			assert.strictEqual(toMarkdown(body), settled(text), JSON.stringify(text))
		}
	})

	it("generated texts with any spacing come back the same, saved over any other", () => {
		for (const seed of SEEDS) {
			const next = seeded(seed)
			const write = () => {
				let text = "\n".repeat(Math.floor(next() * 3))
				const count = Math.floor(next() * 7)
				for (let index = 0; index < count; index += 1) {
					text += BLOCKS[Math.floor(next() * BLOCKS.length)] ?? ""
					text += "\n".repeat(1 + Math.floor(next() * 4))
				}
				return next() < 0.2 ? text.trimEnd() : text
			}
			const first = write()
			const second = write()
			const makeId = ids(`g${seed}:`)
			const one = applyAll(empty, fromMarkdown(empty, first, makeId))
			assert.strictEqual(toMarkdown(one.body), settled(first), `seed ${seed}`)
			const two = applyAll(one.body, fromMarkdown(one.body, second, makeId))
			assert.isTrue(
				two.outcomes.every((outcome) => outcome === "applied"),
				`seed ${seed}`,
			)
			assert.strictEqual(toMarkdown(two.body), settled(second), `seed ${seed}`)
			// saved again: nothing to do
			assert.deepStrictEqual(fromMarkdown(two.body, second, makeId), [], `seed ${seed}`)
		}
	})

	it("each list item is an item, nested ones too", () => {
		const text = "- a\n  - a1\n  - a2\n    continued\n- b\n"
		const body = applyAll(empty, fromMarkdown(empty, text, ids("l"))).body
		assert.deepStrictEqual(
			shown(body).map((item) => [item.kind, item.content]),
			[
				["listItem", "- a"],
				["listItem", "  - a1"],
				["listItem", "  - a2\n    continued"],
				["listItem", "- b"],
			],
		)
		assert.strictEqual(toMarkdown(body), text)
	})

	it("a numbered list counts up from its first item, whatever the items after it say", () => {
		const cases: ReadonlyArray<readonly [string, string]> = [
			["1. a\n1. b\n1. c\n", "1. a\n2. b\n3. c\n"],
			["3. a\n9. b\n", "3. a\n4. b\n"],
			// a deeper list counts on its own, and the outer one goes on after it
			["1. a\n   1. x\n   1. y\n1. b\n", "1. a\n   1. x\n   2. y\n2. b\n"],
			// a paragraph ends the list: the next begins again at its own number
			["1. a\n2. b\n\ntext\n\n1. c\n", "1. a\n2. b\n\ntext\n\n1. c\n"],
			// a bulleted item of the same depth ends it too
			["1. a\n- b\n1. c\n", "1. a\n- b\n1. c\n"],
			// a loose list still counts
			["1. a\n\n1. b\n", "1. a\n\n2. b\n"],
			["1) a\n1) b\n", "1) a\n2) b\n"],
		]
		for (const [text, counted] of cases) {
			const body = applyAll(empty, fromMarkdown(empty, text, ids("n"))).body
			assert.strictEqual(toMarkdown(body), counted, JSON.stringify(text))
			assert.strictEqual(settled(text), counted, JSON.stringify(text))
		}
	})

	it("an item put into a numbered list changes no other item, and the list still counts", () => {
		const makeId = ids("p")
		const body = applyAll(empty, fromMarkdown(empty, "1. a\n2. b\n3. c\n", makeId)).body
		const ops = fromMarkdown(body, "1. a\n2. new\n3. b\n4. c\n", makeId)
		// one new item: its place and its words, and the blank lines before it
		assert.deepStrictEqual(
			ops.map((op) => [op.action, op.slot]),
			[
				["add", "place"],
				["set", "content"],
				["set", "gap"],
			],
		)
		assert.strictEqual(toMarkdown(applyAll(body, ops).body), "1. a\n2. new\n3. b\n4. c\n")
	})

	it("UnknownKindsRoundTrip: an item of a kind this version does not know is kept as it is", () => {
		const makeId = ids("e")
		const start = applyAll(empty, [
			{
				id: "1",
				item: "p",
				action: "add",
				slot: "place",
				before: null,
				after: "3",
				kind: "paragraph",
			},
			{ id: "2", item: "p", action: "set", slot: "content", before: "", after: "Words." },
			{
				id: "3",
				item: "x",
				action: "add",
				slot: "place",
				before: null,
				after: "6",
				kind: "later-kind",
			},
			{
				id: "4",
				item: "x",
				action: "set",
				slot: "content",
				before: "",
				after: "{{later-kind 42}}",
			},
		]).body
		// read and saved back unchanged: nothing to do
		assert.deepStrictEqual(fromMarkdown(start, toMarkdown(start), makeId), [])
		// the paragraph edited by a version that only knows the text: the other item is untouched
		const edited = applyAll(
			start,
			fromMarkdown(start, "Words, changed.\n\n{{later-kind 42}}\n", makeId),
		).body
		const kept = edited.items.get("x")
		assert.deepStrictEqual(
			{ kind: kept?.kind, content: kept?.content, deleted: kept?.deleted },
			{ kind: "later-kind", content: "{{later-kind 42}}", deleted: "" },
		)
		assert.strictEqual(edited.items.get("p")?.content, "Words, changed.")
	})
})

// ---- Undoing one line of history, block by block ------------------------------------------------

const WORDS = [
	"Alpha.",
	"Beta.",
	"# Title",
	"## Part",
	"- one",
	"- two",
	"1. first",
	"> said",
	"Gamma, at length.",
	"Alpha.",
] as const

/** A text of a few blocks, some of them alike. */
const someText = (next: () => number) => {
	const count = 1 + Math.floor(next() * 6)
	const blocks = Array.from(
		{ length: count },
		() => WORDS[Math.floor(next() * WORDS.length)] ?? "x",
	)
	return settled(`${blocks.join("\n\n")}\n`)
}

/** The text with one thing done to it: a block reworded, added or taken out. */
const changedText = (text: string, next: () => number, mark: string) => {
	const blocks = text.trimEnd().split("\n\n")
	const at = Math.floor(next() * blocks.length)
	const what = next()
	if (what < 0.4) {
		blocks[at] = `${blocks[at] ?? ""} ${mark}`
	} else if (what < 0.7) {
		blocks.splice(at, 0, `New ${mark}.`)
	} else if (blocks.length > 1) {
		blocks.splice(at, 1)
	} else {
		blocks.push(`New ${mark}.`)
	}
	return settled(`${blocks.join("\n\n")}\n`)
}

const bodyOf = (text: string, prefix: string): Body => {
	const makeId = ids(prefix)
	return applyAll(empty, fromMarkdown(empty, text, makeId)).body
}

const saved = (body: Body, text: string, prefix: string): Body =>
	applyAll(body, fromMarkdown(body, text, ids(prefix))).body

describe("undoing one line of history, block by block", () => {
	it("RevertRestoresExactly: with nothing changed since, the text is what it was", () => {
		for (const seed of SEEDS) {
			const next = seeded(seed)
			const was = someText(next)
			const now = changedText(changedText(was, next, "x"), next, "y")
			const body = saved(bodyOf(was, "a"), now, "b")
			const undo = revertOps(body, was, now, ids("u"))
			const after = applyAll(body, undo.ops)
			assert.strictEqual(undo.left, 0, `seed ${seed}`)
			assert.isTrue(
				after.outcomes.every((outcome) => outcome === "applied"),
				`seed ${seed}: ${after.outcomes.join(",")}`,
			)
			assert.strictEqual(toMarkdown(after.body), was, `seed ${seed}`)
		}
	})

	it("a line that changed nothing undoes to nothing", () => {
		const body = bodyOf("One.\n\nTwo.\n", "a")
		assert.deepStrictEqual(revertOps(body, "One.\n\nTwo.\n", "One.\n\nTwo.\n", ids("u")), {
			ops: [],
			left: 0,
		})
	})

	it("undoing the undo is redo", () => {
		for (const seed of SEEDS) {
			const next = seeded(seed)
			const was = someText(next)
			const now = changedText(was, next, "x")
			const body = saved(bodyOf(was, "a"), now, "b")
			const undone = applyAll(body, revertOps(body, was, now, ids("u")).ops).body
			const redone = applyAll(undone, revertOps(undone, now, was, ids("r")).ops).body
			assert.strictEqual(toMarkdown(redone), now, `seed ${seed}`)
		}
	})

	it("leaves alone a block someone changed since, and puts back the rest", () => {
		const was = "One.\n\nTwo.\n\nThree.\n"
		const now = "One, by a bot.\n\nTwo.\n\nThree, by a bot.\n"
		const since = "One, by a bot.\n\nTwo.\n\nThree, by a bot and then me.\n"
		const body = saved(saved(bodyOf(was, "a"), now, "b"), since, "c")
		const undo = revertOps(body, was, now, ids("u"))
		assert.strictEqual(undo.left, 1)
		assert.strictEqual(
			toMarkdown(applyAll(body, undo.ops).body),
			"One.\n\nTwo.\n\nThree, by a bot and then me.\n",
		)
	})

	it("keeps what others changed in other blocks since", () => {
		for (const seed of SEEDS) {
			const next = seeded(seed)
			// the line rewords the first block; someone then rewords the last, far from it
			const base = `Start.\n\n${someText(next)}\nEnd.\n`
			const now = base.replace("Start.", "Start, by a bot.")
			const since = now.replace("End.", "End, by me.")
			const body = saved(saved(bodyOf(base, "a"), now, "b"), since, "c")
			const undo = revertOps(body, base, now, ids("u"))
			assert.strictEqual(undo.left, 0, `seed ${seed}`)
			assert.strictEqual(
				toMarkdown(applyAll(body, undo.ops).body),
				base.replace("End.", "End, by me."),
				`seed ${seed}`,
			)
		}
	})

	it("a block the line added is left if someone has reworded it, and one it deleted comes back", () => {
		const was = "One.\n\nGone.\n\nThree.\n"
		const now = "One.\n\nThree.\n\nAdded.\n"
		const since = "One.\n\nThree.\n\nAdded, and reworded.\n"
		const body = saved(saved(bodyOf(was, "a"), now, "b"), since, "c")
		const undo = revertOps(body, was, now, ids("u"))
		assert.strictEqual(undo.left, 1)
		assert.strictEqual(
			toMarkdown(applyAll(body, undo.ops).body),
			"One.\n\nGone.\n\nThree.\n\nAdded, and reworded.\n",
		)
	})
})

const docOf = (text: string) => applyAll(empty, fromMarkdown(empty, text, ids("d"))).body
const idAt = (body: Body, index: number) => shown(body)[index]?.id ?? ""
const afterEdits = (body: Body, edits: ReadonlyArray<Edit>, prefix = "e") => {
	const made = editsToOps(body, edits, ids(prefix))
	const applied = applyAll(body, made.ops)
	return {
		...made,
		body: applied.body,
		outcomes: applied.outcomes,
		text: toMarkdown(applied.body),
	}
}

describe("edits by block", () => {
	it("replaces one block's words and leaves every other block as it was", () => {
		const body = docOf("One.\n\nTwo.\n\nThree.\n")
		const done = afterEdits(body, [
			{ _tag: "Replace", block: idAt(body, 1), markdown: "Two, better." },
		])
		assert.strictEqual(done.text, "One.\n\nTwo, better.\n\nThree.\n")
		assert.deepStrictEqual(
			done.ops.map((op) => [op.item, op.slot, op.strict]),
			[[idAt(body, 1), "content", true]],
		)
		assert.deepStrictEqual(
			shown(done.body).map((item) => item.id),
			shown(body).map((item) => item.id),
		)
	})

	it("a block made another kind, or several, is new blocks in its place", () => {
		const body = docOf("One.\n\nTwo.\n\nThree.\n")
		const done = afterEdits(body, [
			{ _tag: "Replace", block: idAt(body, 1), markdown: "## Two\n\nAnd a half." },
		])
		assert.strictEqual(done.text, "One.\n\n## Two\n\nAnd a half.\n\nThree.\n")
		assert.strictEqual(done.made.length, 2)
		assert.deepStrictEqual(
			shown(done.body)
				.map((item) => item.id)
				.slice(1, 3),
			[...done.made],
		)
	})

	it("inserts at the top, under a block, and under the last, several at once", () => {
		const body = docOf("One.\n\nTwo.\n")
		const done = afterEdits(body, [
			{ _tag: "Insert", markdown: "# Title", after: null },
			{ _tag: "Insert", markdown: "- a\n- b", after: idAt(body, 0) },
			{ _tag: "Insert", markdown: "Last.", after: idAt(body, 1) },
		])
		assert.strictEqual(done.text, "# Title\n\nOne.\n\n- a\n- b\n\nTwo.\n\nLast.\n")
		assert.strictEqual(done.made.length, 4)
	})

	it("a list item put under another joins its list", () => {
		const body = docOf("- a\n- c\n")
		const done = afterEdits(body, [{ _tag: "Insert", markdown: "- b", after: idAt(body, 0) }])
		assert.strictEqual(done.text, "- a\n- b\n- c\n")
	})

	it("deletes and moves, and a move to where the block is does nothing", () => {
		const body = docOf("One.\n\nTwo.\n\nThree.\n")
		const done = afterEdits(body, [
			{ _tag: "Move", block: idAt(body, 2), after: null },
			{ _tag: "Delete", block: idAt(body, 0) },
		])
		assert.strictEqual(done.text, "Three.\n\nTwo.\n")
		const still = afterEdits(body, [
			{ _tag: "Move", block: idAt(body, 1), after: idAt(body, 0) },
			{ _tag: "Move", block: idAt(body, 0), after: null },
		])
		assert.deepStrictEqual(still.ops, [])
	})

	it("an edit sees what the edits before it left: a block made in the batch is edited by its id", () => {
		const body = docOf("One.\n")
		const first = editsToOps(
			body,
			[{ _tag: "Insert", markdown: "Two.", after: idAt(body, 0) }],
			ids("x"),
		)
		const made = first.made[0] ?? ""
		const done = afterEdits(
			body,
			[
				{ _tag: "Insert", markdown: "Two.", after: idAt(body, 0) },
				{ _tag: "Replace", block: made, markdown: "Two, again." },
				{ _tag: "Move", block: idAt(body, 0), after: made },
			],
			"x",
		)
		assert.strictEqual(done.text, "Two, again.\n\nOne.\n")
	})

	it("refuses the whole batch, naming the edit: a block not there, one that reads otherwise, no words", () => {
		const body = docOf("One.\n\nTwo.\n")
		const good: Edit = { _tag: "Replace", block: idAt(body, 0), markdown: "One, better." }
		const refusedBy = (edit: Edit) => editsToOps(body, [good, edit], ids("r"))
		assert.deepStrictEqual(refusedBy({ _tag: "Delete", block: "nope" }), {
			ops: [],
			made: [],
			refused: { tag: "NotFound", edit: 1, block: "nope" },
		})
		assert.strictEqual(
			refusedBy({ _tag: "Insert", markdown: "x", after: "nope" }).refused?.tag,
			"NotFound",
		)
		assert.strictEqual(
			refusedBy({
				_tag: "Replace",
				block: idAt(body, 1),
				markdown: "New.",
				was: "Two, as I read it.",
			}).refused?.tag,
			"Changed",
		)
		assert.strictEqual(
			refusedBy({ _tag: "Replace", block: idAt(body, 1), markdown: "  \n" }).refused?.tag,
			"BadInput",
		)
		assert.strictEqual(
			refusedBy({ _tag: "Move", block: idAt(body, 1), after: idAt(body, 1) }).refused?.tag,
			"BadInput",
		)
		// a block deleted earlier in the batch is not there for the next edit
		assert.strictEqual(
			editsToOps(
				body,
				[
					{ _tag: "Delete", block: idAt(body, 1) },
					{ _tag: "Replace", block: idAt(body, 1), markdown: "x" },
				],
				ids("r"),
			).refused?.tag,
			"NotFound",
		)
		// `was` as the writer read it, with the lines a reader adds, still matches
		assert.isUndefined(refusedBy({ _tag: "Delete", block: idAt(body, 1), was: "Two.\n" }).refused)
	})

	it("is strict: on a body where the block was typed in since, its op is Changed and nothing is overwritten", () => {
		const body = docOf("One.\n\nTwo.\n")
		const made = editsToOps(
			body,
			[{ _tag: "Replace", block: idAt(body, 1), markdown: "Mine." }],
			ids("s"),
		)
		const typed = apply(body, {
			id: "typing",
			item: idAt(body, 1),
			action: "set",
			slot: "content",
			before: "Two.",
			after: "Two, typed.",
		}).body
		const late = applyAll(typed, made.ops)
		assert.deepStrictEqual(late.outcomes, ["Changed"])
		assert.strictEqual(toMarkdown(late.body), "One.\n\nTwo, typed.\n")
	})

	it("on generated texts: replacing every block with the block of another text gives that text's blocks", () => {
		for (let seed = 1; seed <= 150; seed += 1) {
			const body = docOf(textOf(seed))
			const blocks = shown(body)
			// each block replaced by itself is no op at all
			const same = editsToOps(
				body,
				blocks.map((item): Edit => ({
					_tag: "Replace",
					block: item.id,
					markdown: item.content,
					was: item.content,
				})),
				ids(`n${seed}:`),
			)
			assert.deepStrictEqual([same.ops.length, same.refused], [0, undefined], `seed ${seed}`)
			// every block deleted and the text inserted again at the top reads the same
			const again = afterEdits(
				body,
				[
					...blocks.map((item): Edit => ({ _tag: "Delete", block: item.id })),
					...(blocks.length === 0
						? []
						: [{ _tag: "Insert", markdown: toMarkdown(body), after: null } satisfies Edit]),
				],
				`a${seed}:`,
			)
			assert.strictEqual(again.text, toMarkdown(body), `seed ${seed}`)
			assert.isTrue(
				again.outcomes.every((outcome) => outcome === "applied"),
				`seed ${seed}`,
			)
		}
	})
})

describe("two items at one place, as two people adding at one spot at once leave them", () => {
	const { body } = applyAll(
		empty,
		[
			["top", "5"],
			["ada", "i"],
			["bea", "i"],
			["end", "k"],
		].flatMap(([id = "", place = ""]): ReadonlyArray<Op> => [
			{ ...add(id, place), item: id },
			{ id: `${id}-words`, item: id, action: "set", slot: "content", before: "", after: id },
		]),
	)
	const words = (now: Body) => shown(now).map((item) => item.content)

	it("an edit by block puts new blocks under the one it names, and leaves the rest in order", () => {
		const edited = (edit: Edit) =>
			words(applyAll(body, editsToOps(body, [edit], ids("e")).ops).body)
		assert.deepStrictEqual(edited({ _tag: "Insert", markdown: "x\n\ny", after: "ada" }), [
			"top",
			"ada",
			"x",
			"y",
			"bea",
			"end",
		])
		assert.deepStrictEqual(edited({ _tag: "Replace", block: "ada", markdown: "x\n\ny" }), [
			"top",
			"x",
			"y",
			"bea",
			"end",
		])
		assert.deepStrictEqual(edited({ _tag: "Move", block: "top", after: "ada" }), [
			"ada",
			"top",
			"bea",
			"end",
		])
	})

	it("a text saved whole is the text shown, and a block an undo brings back is where it was", () => {
		const text = "top\n\nada\n\nx\n\nbea\n\nend\n"
		const want = ["top", "ada", "x", "bea", "end"]
		const written = applyAll(body, fromMarkdown(body, text, ids("w"))).body
		assert.deepStrictEqual(words(written), want)
		// the line of history that took "x" out, undone
		const undone = applyAll(body, revertOps(body, text, toMarkdown(body), ids("u")).ops).body
		assert.deepStrictEqual(words(undone), want)
	})
})
