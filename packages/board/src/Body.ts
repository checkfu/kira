// The Body of a doc: its text as items, changed one part at a time.
//
// An item is one block (a paragraph, a heading, a list item). Its kind is set when it is added
// and never changes. It has four parts, each a string: its `place` (a sort key among the
// items), its `content` (the block's own markdown), `deleted` ("" or "1": a deleted item
// stays, marked) and `gap` (how many blank lines the text has before it). An op changes one part of one item. It carries the value its writer saw
// (`before`) and the value it sets (`after`); sent again, it does nothing.
//
// This file is the engine alone: plain values in, plain values out, no tables. A store keeps
// the parts and the ops; the rules the engine keeps are tested on generated op sequences in
// test/Body.test.ts.

import { CAPTION } from "./LinkAddress.ts"
import { plainWords } from "./PlainWords.ts"
import { digestOf } from "./TextDigest.ts"

/** The kinds this version knows. An item of another kind is kept and written back unchanged. */
export const KINDS = [
	"paragraph",
	"heading",
	"listItem",
	"quote",
	"code",
	"image",
	"table",
	"divider",
	"embed",
	"view",
] as const
export type Kind = (typeof KINDS)[number]

/** Whether this version can draw a kind; an item of an unknown kind is still kept. */
const isKnownKind = (kind: string): kind is Kind => (KINDS as ReadonlyArray<string>).includes(kind)

export const SLOTS = ["place", "content", "deleted", "gap"] as const
export type Slot = (typeof SLOTS)[number]

export interface Item {
	readonly id: string
	readonly kind: string
	readonly place: string
	readonly content: string
	readonly deleted: string
	/** how many blank lines the text has before it: "1" unless its text says another */
	readonly gap: string
}

/**
 * One change to one part. `add` makes the item, at the place `after`; `set` changes a part of
 * an item there is. A strict op is refused as Changed when the part no longer holds `before`
 * (an undo, a server's edit) or when its item is deleted (unless the op is on `deleted`: that
 * is an undo of the deletion); any other applies over what is there: the last writer of a part
 * wins.
 */
export interface Op {
	readonly id: string
	readonly item: string
	readonly action: "add" | "set"
	readonly slot: Slot
	readonly before: string | null
	readonly after: string
	/** the item's kind: on `add` only */
	readonly kind?: string | undefined
	readonly strict?: boolean | undefined
	/**
	 * On a delete: the digest (see TextDigest.ts) of the item's content as its writer saw it. The
	 * delete is refused as Changed when the content has other words now, so words someone wrote
	 * after the writer read them are not deleted unseen. Left out, the delete is not held to any.
	 */
	readonly seen?: string | undefined
}

/** An op as it was applied: with the value the part really held before it. */
export interface Applied {
	readonly op: Op
	readonly was: string | null
}

export interface Body {
	readonly items: ReadonlyMap<string, Item>
	/** every op applied, oldest first */
	readonly log: ReadonlyArray<Applied>
}

export const empty: Body = { items: new Map(), log: [] }

export type Outcome =
	/** the part changed */
	| "applied"
	/** an op with this id was applied before: nothing changes */
	| "nothing"
	/** a strict op whose `before` is no longer what the part holds, or whose item was deleted */
	| "Changed"
	/** not an op this body can take: an item that is not there, one shown added again, a kind changed */
	| "Refused"

export interface Result {
	readonly body: Body
	readonly outcome: Outcome
}

const partOf = (item: Item, slot: Slot): string => item[slot]

/** What one op makes of its item, or why it makes nothing of it. Total: every op has an answer. */
const changedBy = (item: Item | undefined, op: Op): Item | "Changed" | "Refused" => {
	if (op.action === "add") {
		if (op.kind === undefined || op.slot !== "place") {
			return "Refused"
		}
		// an item deleted, added again with the kind it had, comes back at the place given: what
		// an editor's undo does to a line taken out, under the same id. Undone, it is deleted
		// again (see `revert`). One that is shown, or of another kind, is refused: an item is
		// added once, and its kind never changes.
		if (item !== undefined) {
			return item.deleted === "" || item.kind !== op.kind
				? "Refused"
				: { ...item, place: op.after, deleted: "" }
		}
		return { id: op.item, kind: op.kind, place: op.after, content: "", deleted: "", gap: "1" }
	}
	if (item === undefined || op.kind !== undefined) {
		return "Refused"
	}
	if (op.strict === true && partOf(item, op.slot) !== op.before) {
		return "Changed"
	}
	if (
		op.slot === "deleted" &&
		op.after !== "" &&
		op.seen !== undefined &&
		digestOf(item.content) !== op.seen
	) {
		return "Changed"
	}
	// words written strictly into an item someone deleted would be kept in a hidden item while the
	// writer believed them saved: that is a clash, and the writer keeps them. Taking back the
	// deletion itself is a strict op on `deleted`, and goes through.
	if (op.strict === true && item.deleted !== "" && op.slot !== "deleted") {
		return "Changed"
	}
	return { ...item, [op.slot]: op.after }
}

/**
 * A body being written: ops go in one after another, each with its outcome, and only "applied"
 * changes it. The body it began as is copied once and left as it was, however many ops go in.
 */
export const writing = (body: Body) => {
	const items = new Map(body.items)
	const log = [...body.log]
	const ran = new Set(log.map(({ op }) => op.id))
	return {
		item: (id: string): Item | undefined => items.get(id),
		/** Whether an op with this id was applied, before or since. */
		ran: (id: string): boolean => ran.has(id),
		apply: (op: Op): Outcome => {
			if (ran.has(op.id)) {
				return "nothing"
			}
			const item = items.get(op.item)
			const changed = changedBy(item, op)
			if (changed === "Changed" || changed === "Refused") {
				return changed
			}
			items.set(op.item, changed)
			ran.add(op.id)
			log.push({
				op,
				was: op.action === "add" || item === undefined ? null : partOf(item, op.slot),
			})
			return "applied"
		},
		/** The body as written, or the one it began as where nothing was; nothing more goes in once it is taken. */
		body: (): Body => (log.length === body.log.length ? body : { items, log }),
	}
}

/** Applies one op. Total: every op has an outcome, and only "applied" changes the body. */
export const apply = (body: Body, op: Op): Result => {
	const now = writing(body)
	const outcome = now.apply(op)
	return { body: now.body(), outcome }
}

/** Applies ops in order; the outcomes line up with the ops. A body none of them changed is given back itself. */
export const applyAll = (body: Body, ops: ReadonlyArray<Op>) => {
	const now = writing(body)
	const outcomes = ops.map(now.apply)
	return { body: outcomes.includes("applied") ? now.body() : body, outcomes }
}

// two items at one place are ordered by their ids: an order no later op changes, so putting
// a place back puts the order back
const byPlace = (a: Item, b: Item) =>
	a.place < b.place ? -1 : a.place > b.place ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0

/** The items a reader sees, in order: every item not deleted. */
export const shown = (body: Body): ReadonlyArray<Item> =>
	[...body.items.values()].filter((item) => item.deleted === "").toSorted(byPlace)

/** What a version is: the items shown, with nothing of how they came to be. */
export interface Snapshot {
	readonly items: ReadonlyArray<{
		readonly id: string
		readonly kind: string
		readonly place: string
		readonly content: string
		readonly gap: string
	}>
}

export const snapshot = (body: Body): Snapshot => ({
	items: shown(body).map(({ id, kind, place, content, gap }) => ({
		id,
		kind,
		place,
		content,
		gap,
	})),
})

/**
 * The ops that undo one applied op: each part it set goes back to what it held. They are
 * strict, so a part someone changed since is refused as Changed rather than overwritten. An
 * added item is not removed: it is marked deleted.
 */
export const revert = (body: Body, id: string, makeId: () => string): ReadonlyArray<Op> => {
	const applied = body.log.find((each) => each.op.id === id)
	if (applied === undefined) {
		return []
	}
	const { op, was } = applied
	return op.action === "add"
		? [
				{
					id: makeId(),
					item: op.item,
					action: "set",
					slot: "deleted",
					before: "",
					after: "1",
					strict: true,
				},
			]
		: [
				{
					id: makeId(),
					item: op.item,
					action: "set",
					slot: op.slot,
					before: op.after,
					after: was ?? "",
					strict: true,
				},
			]
}

/**
 * The ops that make the body show exactly a snapshot: items it lacks come back (added, or
 * un-deleted), parts that differ are set, and every other item is marked deleted.
 */
export const restore = (body: Body, to: Snapshot, makeId: () => string): ReadonlyArray<Op> => {
	const ops: Array<Op> = []
	const set = (item: string, slot: Slot, before: string, after: string) => {
		if (before !== after) {
			ops.push({ id: makeId(), item, action: "set", slot, before, after })
		}
	}
	const wanted = new Set(to.items.map((item) => item.id))
	for (const want of to.items) {
		const has = body.items.get(want.id)
		if (has === undefined) {
			ops.push({
				id: makeId(),
				item: want.id,
				action: "add",
				slot: "place",
				before: null,
				after: want.place,
				kind: want.kind,
			})
			set(want.id, "content", "", want.content)
			set(want.id, "gap", "1", want.gap)
		} else {
			set(want.id, "place", has.place, want.place)
			set(want.id, "content", has.content, want.content)
			set(want.id, "deleted", has.deleted, "")
			set(want.id, "gap", has.gap, want.gap)
		}
	}
	for (const item of body.items.values()) {
		if (!wanted.has(item.id)) {
			set(item.id, "deleted", item.deleted, "1")
		}
	}
	return ops
}

// ---- Places ---------------------------------------------------------------------------------
// A place is a string of digits that sorts as text. Between any two there is another, so an
// item goes between its neighbours without moving them. No place ends in the lowest digit,
// which is what leaves room under every one.

const DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz"
const BASE = DIGITS.length

/** A place after `after` and before `before`; "" is before every place, null after every one. */
export const placeBetween = (after: string, before: string | null): string => {
	let place = ""
	let upper = before
	for (let index = 0; ; index += 1) {
		const low = index < after.length ? DIGITS.indexOf(after.charAt(index)) : 0
		const high = upper !== null && index < upper.length ? DIGITS.indexOf(upper.charAt(index)) : BASE
		if (high - low > 1) {
			return place + DIGITS.charAt(Math.floor((low + high) / 2))
		}
		place += DIGITS.charAt(low)
		// one apart: everything that starts like `after` here is already under `before`
		if (high > low) {
			upper = null
		}
	}
}

/**
 * That many places in order, all after `after` and before `before`: spread between the two, so that a
 * place of a long doc is a few digits. One put after another, each would be longer than the last,
 * and a design takes none over 64: a frame would be full at some 380 layers.
 */
export const placesBetween = (
	after: string,
	before: string | null,
	count: number,
): ReadonlyArray<string> => {
	const places = Array.from({ length: count }, () => "")
	const spread = (low: number, high: number, above: string, below: string | null) => {
		if (low < high) {
			const middle = Math.floor((low + high) / 2)
			const place = placeBetween(above, below)
			places[middle] = place
			spread(low, middle, above, place)
			spread(middle + 1, high, place, below)
		}
	}
	spread(0, count, after, before)
	return places
}

/** The nth of an endless line of endings that sort in order, the first ones shortest; none ends in the lowest digit. */
const endingAt = (nth: number): string => {
	let left = nth
	let digits = 1
	let room = BASE - 1
	while (left >= room) {
		left -= room
		digits += 1
		room *= BASE
	}
	// how many digits follow, then the digits: a longer one sorts after every shorter one
	const last = DIGITS.charAt((left % (BASE - 1)) + 1)
	const rest = Math.floor(left / (BASE - 1))
	return (
		DIGITS.charAt(digits) +
		(digits === 1 ? "" : rest.toString(BASE).padStart(digits - 1, "0")) +
		last
	)
}

/**
 * That many places in order, all after `after` and before `before`, each the same however many
 * follow it: lines sent again after a lost answer, with more typed under them, ask for the places
 * they asked for before. A few digits each, a little longer than `placesBetween` gives.
 */
export const placesInTurn = (
	after: string,
	before: string | null,
	count: number,
): ReadonlyArray<string> => {
	const first = placeBetween(after, before)
	return Array.from({ length: count }, (_, at) => (at === 0 ? first : first + endingAt(at - 1)))
}

/**
 * That many places under the item at `at` of a line of items (above them all for -1), and above the
 * next. Two people adding at one spot at once give their items one place: any that shares the place
 * of the item at `at` is moved under the new ones, which could not be put between them otherwise.
 */
const roomUnder = (
	itemAt: (index: number) => Item | undefined,
	at: number,
	count: number,
	move: (item: Item, place: string, index: number) => void,
): ReadonlyArray<string> => {
	const above = itemAt(at)?.place ?? ""
	const sharing: Array<Item> = []
	let next = itemAt(at + 1)
	while (next !== undefined && next.place <= above) {
		sharing.push(next)
		next = itemAt(at + 1 + sharing.length)
	}
	const places = placesBetween(above, next?.place ?? null, count + sharing.length)
	sharing.forEach((item, index) => {
		move(item, places[count + index] ?? item.place, at + 1 + index)
	})
	return places.slice(0, count)
}

// ---- Markdown -------------------------------------------------------------------------------
// The doc's text stays markdown everywhere outside the engine: search, the door, a download.
// An item's content is its block's own markdown and its gap is the blank lines before it, so
// the text is the contents in order, each after its gap. A text read into items and written
// back is the text `settled` says: see there for the little the items do not hold.

/** An item's gap as a count: what it says, or one blank line when it says nothing a text could hold. */
const gapOf = (item: { readonly gap: string }): number => {
	const count = Number.parseInt(item.gap, 10)
	return Number.isInteger(count) && count >= 0 && count <= 1000 ? count : 1
}

/** A line that begins a list item, however deep it is indented. */
const LIST_LINE = /^[ \t]*(?:(?:[-*+]|\d+[.)])\s|(?:-|\d+\.)$)/u
/** A numbered item's first line: its indent, its number, and the mark after the number. */
const NUMBERED = /^([ \t]*)(\d+)([.)]\s)/u

interface Written {
	readonly kind: string
	readonly content: string
	readonly gap: string
}

/**
 * The number each numbered list item shows, and whether it begins its list. A list counts up
 * from its first item's own number; the numbers written on the items after it are not kept
 * (an item put in the middle would otherwise change the content of every item below it). A
 * list goes on across deeper items and blank lines, and ends at anything that is not a list
 * item and at a bulleted item of its own depth.
 */
const numbering = (
	blocks: ReadonlyArray<Written>,
): ReadonlyArray<{ readonly number: number; readonly first: boolean } | null> => {
	const last = new Map<number, number>()
	return blocks.map((block) => {
		if (block.kind !== "listItem") {
			last.clear()
			return null
		}
		const numbered = NUMBERED.exec(block.content)
		const depth = /^[ \t]*/u.exec(block.content)?.[0].length ?? 0
		for (const deeper of last.keys()) {
			if (deeper > depth) {
				last.delete(deeper)
			}
		}
		if (numbered === null) {
			last.delete(depth)
			return null
		}
		const before = last.get(depth)
		const number = before === undefined ? Number(numbered[2]) : before + 1
		last.set(depth, number)
		return { number, first: before === undefined }
	})
}

const numberedAs = (content: string, number: number) =>
	content.replace(
		NUMBERED,
		(_, indent: string, __: string, mark: string) => `${indent}${number}${mark}`,
	)

/** Blocks as text: each on a new line after as many blank lines as its gap, its lists counted. */
const written = (blocks: ReadonlyArray<Written>): string => {
	const numbers = numbering(blocks)
	return blocks.length === 0
		? ""
		: `${blocks
				.map((block, index) => {
					const shows = numbers[index]
					const content =
						shows === null || shows === undefined
							? block.content
							: numberedAs(block.content, shows.number)
					return `${"\n".repeat(gapOf(block) + (index === 0 ? 0 : 1))}${content}`
				})
				.join("")}\n`
}

/** The text the body shows. */
export const toMarkdown = (body: Body): string => written(shown(body))

/**
 * A text as the items say it. It is the text itself but for: the kind of line ending, spaces
 * on a line that has nothing else, how many newlines end it, and the numbers of a numbered
 * list after its first, which count up from the first.
 */
export const settled = (text: string): string => written(blocksOf(text))

/** The line that begins code: three signs or more, with no more of them after (that is code in a line). */
const FENCE = /^(?:`{3,}(?=[^`]*$)|~{3,})/u

const PICTURE = new RegExp(String.raw`^!\[${CAPTION}\]\([^)]*\)$`, "u")

/** What a block's first characters say it is, tried in order; a block none names is a paragraph. */
const SIGNS: ReadonlyArray<readonly [Kind, (chunk: string) => boolean]> = [
	["heading", (chunk) => /^#{1,6}(?:\s|$)/u.test(chunk)],
	["code", (chunk) => FENCE.test(chunk.split("\n", 1)[0] ?? "")],
	["quote", (chunk) => chunk.startsWith(">")],
	["divider", (chunk) => /^(?:-{3,}|\*{3,}|_{3,})$/u.test(chunk)],
	["listItem", (chunk) => LIST_LINE.test(chunk)],
	["image", (chunk) => PICTURE.test(chunk)],
	["table", (chunk) => chunk.startsWith("|")],
]

/** What the editor notes of a block that markdown can't say, after its words: no part of its kind. */
const NOTE = /(?<![ \t])[ \t]*(?<!\\)<!-- block: [^<>|\n]+ -->/u

/** The tags the editor writes around underlined and colored words: markdown has no mark for them. */
const TAGS = /(?<!\\)<(?:\/(?:u|span|mark)|u|(?:span|mark) data-color="[a-z]+")>/gu

/** A note or a tag as a page that doesn't know it sends it: its "<" and ">" escaped. */
const ESCAPED_MARKS =
	/\\<(?:\/(?:u|span|mark)|u|(?:span|mark) data-color="[a-z]+"|!-- block: [^<>|\n]+ --)\\>/gu

/** A block's markdown as a person reads it: without the note or the tags. */
export const withoutNote = (content: string): string =>
	content.replace(NOTE, "").replaceAll(TAGS, "")

/**
 * A block's new words, with the note and the tags it had put back where they came escaped. A
 * page from before they were written reads them as words, and its next edit of the block sends
 * them escaped: taken as sent, the toggle would be a bullet, and its column gone. Only what the
 * block had comes back, and only when the new words have none of it as it was: a page that
 * knows them sends them so, or took them off.
 */
export const keepingNote = (was: string, content: string): string => {
	const had = new Set([NOTE.exec(was)?.[0].trim() ?? "", ...(was.match(TAGS) ?? [])])
	had.delete("")
	if (NOTE.test(content) || content.search(TAGS) >= 0) {
		return content
	}
	return content.replaceAll(ESCAPED_MARKS, (escaped) => {
		const mark = escaped.replaceAll(/\\([<>])/gu, "$1")
		return had.has(mark) ? mark : escaped
	})
}

const kindOf = (chunk: string): Kind => {
	const said = chunk.replace(NOTE, "")
	return SIGNS.find(([, says]) => says(said))?.[0] ?? "paragraph"
}

interface Block {
	readonly kind: Kind
	readonly content: string
	readonly gap: string
}

/** The line that ends it: as many of the same sign or more, alone. */
const FENCE_END = /^(`{3,}|~{3,})\s*$/u

/**
 * A text's blocks, each with the kind its first line says and the blank lines before it. A
 * block ends at a blank line, at the fence that closes its code, where code begins, and where
 * the next item of a list begins.
 */
export const blocksOf = (text: string): ReadonlyArray<Block> => {
	const blocks: Array<Block> = []
	let lines: Array<string> = []
	/** the block being read begins as a list item does */
	let listed = false
	let fence: string | null = null
	let blank = 0
	let gap = 0
	const close = () => {
		if (lines.length > 0) {
			const content = lines.join("\n")
			blocks.push({ kind: kindOf(content), content, gap: String(gap) })
			lines = []
			gap = 0
		}
	}
	const open = (line: string) => {
		if (lines.length === 0) {
			gap = blank
			blank = 0
			listed = LIST_LINE.test(line)
		}
		lines.push(line)
	}
	for (const line of text.replaceAll("\r\n", "\n").split("\n")) {
		if (fence !== null) {
			lines.push(line)
			// a fence closes on one of its own sign, at least as long, with nothing after it: code
			// that shows a fence is written in a longer one
			const closing = FENCE_END.exec(line)?.[1]
			if (closing !== undefined && closing.startsWith(fence)) {
				fence = null
				close()
			}
		} else if (FENCE.test(line)) {
			close()
			fence = FENCE.exec(line)?.[0] ?? null
			open(line)
		} else if (line.trim() === "") {
			close()
			blank += 1
		} else {
			if (listed && lines.length > 0 && LIST_LINE.test(line)) {
				// the next item of a list: the one before it ends here
				close()
			}
			open(line)
		}
	}
	close()
	// a list's numbers after its first are counted when written, not kept: each is held as 1
	const numbers = numbering(blocks)
	return blocks.map((block, index) => {
		const shows = numbers[index]
		return shows === null || shows === undefined || shows.first
			? block
			: { ...block, content: numberedAs(block.content, 1) }
	})
}

/** What a block's marks say besides its words: its sign, then each mark that wraps words or links them. */
const SIGN_OF: Readonly<Partial<Record<Kind, RegExp>>> = {
	heading: /^#{1,6}[ \t]*/u,
	quote: /^>[ \t]?/gmu,
	listItem: /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/u,
}

/** A block's words as a reader sees them: no sign, no marks, no note. */
const plainOf = (block: Block): string => {
	const content = withoutNote(block.content)
	if (block.kind === "code") {
		const lines = content.split("\n")
		return lines.slice(1, FENCE_END.test(lines.at(-1) ?? "") ? -1 : undefined).join("\n")
	}
	return plainWords(content.replace(SIGN_OF[block.kind] ?? "", ""))
}

/**
 * The words of each block of a text as a page shows them, in order: what a comment quotes, and
 * what a quote is looked for in. A quote is never across two of them.
 */
export const plainBlocks = (text: string): ReadonlyArray<string> => blocksOf(text).map(plainOf)

/** Whether a block of the text is the item as it stands: the same words, of the same kind. */
const same = (item: Item | undefined, block: Block | undefined) =>
	item !== undefined &&
	block !== undefined &&
	item.content === block.content &&
	// an item of a kind this version does not know keeps it: its text is all that is compared
	(item.kind === block.kind || !isKnownKind(item.kind))

/**
 * The ops that make the body show a text. Blocks the text still has keep their items, so a
 * save of the whole text (the door's, an older screen's) changes only the parts that differ:
 * unchanged blocks at the start and the end are kept, a changed block of the same kind keeps
 * its item and gets new content, and the rest are deleted and added.
 */
export const fromMarkdown = (body: Body, text: string, makeId: () => string): ReadonlyArray<Op> => {
	const had = shown(body)
	const want = blocksOf(text)
	let head = 0
	while (head < had.length && head < want.length && same(had[head], want[head])) {
		head += 1
	}
	let tail = 0
	while (
		tail < had.length - head &&
		tail < want.length - head &&
		same(had[had.length - 1 - tail], want[want.length - 1 - tail])
	) {
		tail += 1
	}
	const ops: Array<Op> = []
	const set = (item: string, slot: Slot, before: string, after: string) => {
		if (before !== after) {
			ops.push({ id: makeId(), item, action: "set", slot, before, after })
		}
	}
	// the blocks kept at the start and the end: only the blank lines before one may differ
	for (let index = 0; index < head; index += 1) {
		const item = had[index]
		if (item !== undefined) {
			set(item.id, "gap", item.gap, want[index]?.gap ?? item.gap)
		}
	}
	for (let back = 1; back <= tail; back += 1) {
		const item = had[had.length - back]
		if (item !== undefined) {
			set(item.id, "gap", item.gap, want[want.length - back]?.gap ?? item.gap)
		}
	}
	const old = had.slice(head, had.length - tail)
	const next = want.slice(head, want.length - tail)
	// a changed block keeps the item in its position when that is of its kind
	const keeps = (index: number) => {
		const item = old[index]
		return item !== undefined && item.kind === next[index]?.kind ? item : undefined
	}
	/** the items that stay, in order, and how many of them are above the block being read */
	const line = had.filter(
		(_, index) => index < head || index >= had.length - tail || keeps(index - head) !== undefined,
	)
	let passed = head
	let made: ReadonlyArray<string> = []
	let used = 0
	next.forEach((block, index) => {
		const item = keeps(index)
		if (item !== undefined) {
			passed += 1
			set(item.id, "content", item.content, block.content)
			set(item.id, "gap", item.gap, block.gap)
			return
		}
		// no item to keep here: a new one, and one for each block up to the next that keeps its own
		if (used === made.length) {
			let ahead = index + 1
			while (ahead < next.length && keeps(ahead) === undefined) {
				ahead += 1
			}
			made = roomUnder(
				(at) => line[at],
				passed - 1,
				ahead - index,
				(moving, place, at) => {
					set(moving.id, "place", moving.place, place)
					line[at] = { ...moving, place }
				},
			)
			used = 0
		}
		const place = made[used] ?? ""
		used += 1
		const id = makeId()
		ops.push({
			id: makeId(),
			item: id,
			action: "add",
			slot: "place",
			before: null,
			after: place,
			kind: block.kind,
		})
		set(id, "content", "", block.content)
		set(id, "gap", "1", block.gap)
	})
	old.forEach((item, index) => {
		if (next[index]?.kind !== item.kind) {
			set(item.id, "deleted", "", "1")
		}
	})
	return ops
}

// ---- Undoing one line of history, block by block ------------------------------------------------
// A line of a doc's history went from one text to another. Undoing it whole needs the doc to
// be as the line left it; once anyone has changed another block, that is no longer so. This
// undoes what the line did where it still stands and leaves alone what has changed since.

/** Two blocks that say the same: the same words, of the same kind. */
const alike = (a: Block | undefined, b: Block | undefined) =>
	a !== undefined && b !== undefined && a.content === b.content && a.kind === b.kind

/** Past this many pairs to compare, a changed stretch is not aligned: its blocks pair by position. */
const ALIGN_UP_TO = 250_000

/**
 * The blocks both lists have, in order: the longest run of pairs that are alike, as their
 * positions in each. What lies between two pairs is what changed.
 */
const keptIn = (
	old: ReadonlyArray<Block>,
	next: ReadonlyArray<Block>,
): ReadonlyArray<readonly [number, number]> => {
	if (old.length * next.length === 0 || old.length * next.length > ALIGN_UP_TO) {
		return []
	}
	const width = next.length + 1
	// longest[i * width + j]: how many pairs old from i and next from j have
	const longest = new Uint32Array((old.length + 1) * width)
	for (let i = old.length - 1; i >= 0; i -= 1) {
		for (let j = next.length - 1; j >= 0; j -= 1) {
			longest[i * width + j] = alike(old[i], next[j])
				? (longest[(i + 1) * width + j + 1] ?? 0) + 1
				: Math.max(longest[(i + 1) * width + j] ?? 0, longest[i * width + j + 1] ?? 0)
		}
	}
	const pairs: Array<readonly [number, number]> = []
	let i = 0
	let j = 0
	while (i < old.length && j < next.length) {
		if (alike(old[i], next[j])) {
			pairs.push([i, j])
			i += 1
			j += 1
		} else if ((longest[(i + 1) * width + j] ?? 0) >= (longest[i * width + j + 1] ?? 0)) {
			i += 1
		} else {
			j += 1
		}
	}
	return pairs
}

/** An undo of one line: the ops that put back what still stands, and how many blocks were left. */
export interface Reverted {
	readonly ops: ReadonlyArray<Op>
	readonly left: number
}

/**
 * The ops that undo a line of history that took the text from `was` to `now`, on a body that
 * may have moved on since. Each block the line changed is put back if its item still says
 * what the line left: changed words are restored, a block it added is deleted, and a block it
 * deleted comes back where it was. A block someone changed since is left alone and counted in
 * `left`. The ops are strict, so one whose block moves on before it lands is refused, not
 * written over. Undoing the line this makes (from `now` to `was`) is redo.
 */
export const revertOps = (body: Body, was: string, now: string, makeId: () => string): Reverted => {
	const before = blocksOf(was)
	const after = blocksOf(now)
	let head = 0
	while (head < before.length && head < after.length && alike(before[head], after[head])) {
		head += 1
	}
	let tail = 0
	while (
		tail < before.length - head &&
		tail < after.length - head &&
		alike(before[before.length - 1 - tail], after[after.length - 1 - tail])
	) {
		tail += 1
	}
	// where each block of the line's result is in the body now: the first item after the one
	// before it that still says it
	const items = shown(body)
	// the items that say each block, the last first: one is taken off the end as it is passed
	const saying = new Map<string, Array<number>>()
	for (const [index, { content }] of [...items.entries()].toReversed()) {
		const places = saying.get(content)
		if (places === undefined) {
			saying.set(content, [index])
		} else {
			places.push(index)
		}
	}
	const found: Array<{ readonly item: Item; readonly index: number } | undefined> = []
	let from = 0
	for (const block of after) {
		const places = saying.get(block.content) ?? []
		while ((places.at(-1) ?? from) < from) {
			places.pop()
		}
		const index = places.pop()
		const item = index === undefined ? undefined : items[index]
		if (index === undefined || item === undefined) {
			found.push(undefined)
		} else {
			found.push({ item, index })
			from = index + 1
		}
	}
	const ops: Array<Op> = []
	let left = 0
	const set = (item: Item, slot: Slot, held: string, to: string) => {
		if (held !== to) {
			ops.push({
				id: makeId(),
				item: item.id,
				action: "set",
				slot,
				before: held,
				after: to,
				strict: true,
			})
		}
	}
	// a block the line kept may have had the blank lines before it changed by it
	const regap = (wasAt: number, nowAt: number) => {
		const item = found[nowAt]?.item
		const then = before[wasAt]
		const since = after[nowAt]
		if (item !== undefined && then !== undefined && since !== undefined && item.gap === since.gap) {
			set(item, "gap", item.gap, then.gap)
		}
	}
	for (let index = 0; index < head; index += 1) {
		regap(index, index)
	}
	for (let back = 1; back <= tail; back += 1) {
		regap(before.length - back, after.length - back)
	}
	const old = before.slice(head, before.length - tail)
	const next = after.slice(head, after.length - tail)
	// the item a block that comes back goes after: the nearest block before it that is still here
	let anchor = found.slice(0, head).findLast((each) => each !== undefined)
	const line = [...items]
	/** the blocks that come back there, not yet put in: their places are shared out together */
	let coming: Array<Block> = []
	const comeBack = () => {
		if (coming.length === 0) {
			return
		}
		const places = roomUnder(
			(at) => line[at],
			anchor?.index ?? -1,
			coming.length,
			(moving, place, at) => {
				set(moving, "place", moving.place, place)
				line[at] = { ...moving, place }
			},
		)
		coming.forEach((block, index) => {
			const place = places[index] ?? ""
			const id = makeId()
			ops.push(
				{
					id: makeId(),
					item: id,
					action: "add",
					slot: "place",
					before: null,
					after: place,
					kind: block.kind,
				},
				{
					id: makeId(),
					item: id,
					action: "set",
					slot: "content",
					before: "",
					after: block.content,
				},
			)
			if (block.gap !== "1") {
				ops.push({
					id: makeId(),
					item: id,
					action: "set",
					slot: "gap",
					before: "1",
					after: block.gap,
				})
			}
		})
		coming = []
	}
	const goOnFrom = (here: { readonly item: Item; readonly index: number }) => {
		comeBack()
		anchor = here
	}
	// a stretch the line changed, between two blocks it kept: blocks in the same position of the
	// same kind were reworded, the rest were added or deleted
	const stretch = (fromOld: number, toOld: number, fromNext: number, toNext: number) => {
		const length = Math.max(toOld - fromOld, toNext - fromNext)
		for (let index = 0; index < length; index += 1) {
			const then = fromOld + index < toOld ? old[fromOld + index] : undefined
			const since = fromNext + index < toNext ? next[fromNext + index] : undefined
			const here = found[head + fromNext + index]
			if (then !== undefined && since !== undefined && then.kind === since.kind) {
				if (here === undefined) {
					left += 1
				} else {
					set(here.item, "content", here.item.content, then.content)
					if (here.item.gap === since.gap) {
						set(here.item, "gap", here.item.gap, then.gap)
					}
					goOnFrom(here)
				}
				continue
			}
			if (since !== undefined) {
				if (here === undefined) {
					left += 1
				} else {
					set(here.item, "deleted", "", "1")
				}
			}
			if (then !== undefined) {
				coming.push(then)
			}
		}
	}
	let atOld = 0
	let atNext = 0
	for (const [keptOld, keptNext] of [...keptIn(old, next), [old.length, next.length] as const]) {
		stretch(atOld, keptOld, atNext, keptNext)
		if (keptOld < old.length) {
			regap(head + keptOld, head + keptNext)
			const here = found[head + keptNext]
			if (here !== undefined) {
				goOnFrom(here)
			}
		}
		atOld = keptOld + 1
		atNext = keptNext + 1
	}
	comeBack()
	return { ops, left }
}

// ---- Edits by block -----------------------------------------------------------------------------
// A writer that holds no screen (an AI at the door) changes a doc one block at a time: it names
// the blocks by the ids it was given and says what each becomes. Each edit is guarded by its
// own block, so a person typing in another block is not in its way, and the whole batch
// applies or none of it does.

/** One change to one block, by the block's id. `was` is the block's markdown as the writer read it. */
export type Edit =
	| {
			readonly _tag: "Replace"
			readonly block: string
			readonly markdown: string
			readonly was?: string | undefined
	  }
	/** `after` is the block it goes under, or null for the top of the doc */
	| { readonly _tag: "Insert"; readonly markdown: string; readonly after: string | null }
	| { readonly _tag: "Delete"; readonly block: string; readonly was?: string | undefined }
	| { readonly _tag: "Move"; readonly block: string; readonly after: string | null }

/** How a writer read the stored markdown, including any live link titles. */
export type AsRead = (markdown: string) => string

/** Why a batch was not applied: which edit, and the block it could not be made on. */
interface EditRefused {
	readonly tag: "NotFound" | "Changed" | "BadInput"
	readonly edit: number
	readonly block: string | null
}

export interface Edits {
	readonly ops: ReadonlyArray<Op>
	/** the items the batch made, in the order they were asked for */
	readonly made: ReadonlyArray<string>
	readonly refused?: EditRefused | undefined
}

/** The most edits one batch holds. */
export const EDITS_LIMIT = 200

const LISTS: ReadonlySet<string> = new Set(["listItem"])

const refusedAt = (edit: number, tag: EditRefused["tag"], block: string | null): Edits => ({
	ops: [],
	made: [],
	refused: { tag, edit, block },
})

/**
 * The ops that make a batch of edits, each seen on the body as the edits before it left it.
 * Nothing is applied here; a batch with an edit that cannot be made answers with no ops and
 * which one. The ops are strict: applied to another body than this one, a block that differs
 * is refused as Changed and not overwritten.
 */
export const editsToOps = (
	body: Body,
	edits: ReadonlyArray<Edit>,
	makeId: () => string,
	asRead?: AsRead,
): Edits => {
	const now = writing(body)
	/** the items shown as the edits so far leave them, in order, by id */
	let order: ReadonlyArray<string> = shown(body).map((item) => item.id)
	const ops: Array<Op> = []
	const made: Array<string> = []
	const put = (op: Omit<Op, "id" | "strict">) => {
		const whole: Op = { ...op, id: makeId(), strict: op.action === "set" }
		now.apply(whole)
		ops.push(whole)
	}
	const set = (item: Item, slot: Slot, after: string) => {
		if (item[slot] !== after) {
			put({ item: item.id, action: "set", slot, before: item[slot], after })
		}
	}
	const live = (id: string) => {
		const item = now.item(id)
		return item === undefined || item.deleted !== "" ? undefined : item
	}
	/** Where what goes under `after` (the top for null) is put in, and that many places there. */
	const roomFor = (after: Item | null, count: number) => {
		const at = after === null ? 0 : order.indexOf(after.id) + 1
		const places = roomUnder(
			(index) => now.item(order[index] ?? ""),
			at - 1,
			count,
			(item, place) => set(item, "place", place),
		)
		return { at, places }
	}
	const putIn = (at: number, ids: ReadonlyArray<string>) => {
		order = [...order.slice(0, at), ...ids, ...order.slice(at)]
	}
	const takeOut = (id: string) => {
		order = order.filter((each) => each !== id)
	}
	/** Adds blocks one under another, the first under `after`; the first keeps `gap` if given. */
	const add = (blocks: ReadonlyArray<Block>, after: Item | null, gap?: string) => {
		const { at, places } = roomFor(after, blocks.length)
		const ids = blocks.map((block, index) => {
			const id = makeId()
			put({
				item: id,
				action: "add",
				slot: "place",
				before: null,
				after: places[index] ?? "",
				kind: block.kind,
			})
			if (block.content !== "") {
				put({ item: id, action: "set", slot: "content", before: "", after: block.content })
			}
			// the first block said nothing of the lines before it: one blank line, or none
			// between two items of a list
			const above = index === 0 ? after?.kind : blocks[index - 1]?.kind
			const between = LISTS.has(block.kind) && above !== undefined && LISTS.has(above) ? "0" : "1"
			const lines = index === 0 ? (gap ?? between) : block.gap
			if (lines !== "1") {
				put({ item: id, action: "set", slot: "gap", before: "1", after: lines })
			}
			return id
		})
		putIn(at, ids)
		for (const id of ids) {
			made.push(id)
		}
	}
	for (const [index, edit] of edits.entries()) {
		if (edit._tag === "Insert") {
			const blocks = blocksOf(edit.markdown)
			const after = edit.after === null ? null : live(edit.after)
			if (after === undefined) {
				return refusedAt(index, "NotFound", edit.after)
			}
			if (blocks.length === 0) {
				return refusedAt(index, "BadInput", edit.after)
			}
			add(blocks, after)
			continue
		}
		const item = live(edit.block)
		if (item === undefined) {
			return refusedAt(index, "NotFound", edit.block)
		}
		if (edit._tag === "Move") {
			const after = edit.after === null ? null : live(edit.after)
			if (after === undefined) {
				return refusedAt(index, "NotFound", edit.after)
			}
			if (after?.id === item.id) {
				return refusedAt(index, "BadInput", edit.block)
			}
			// already there: under that block, or first
			if (after?.id !== order[order.indexOf(item.id) - 1]) {
				takeOut(item.id)
				const { at, places } = roomFor(after, 1)
				set(item, "place", places[0] ?? item.place)
				putIn(at, [item.id])
			}
			continue
		}
		const current = asRead?.(item.content) ?? item.content
		if (edit.was !== undefined && settled(edit.was).trim() !== current.trim()) {
			return refusedAt(index, "Changed", edit.block)
		}
		if (edit._tag === "Delete") {
			set(item, "deleted", "1")
			takeOut(item.id)
			continue
		}
		if (current !== item.content && edit.markdown === current) {
			continue
		}
		const blocks = blocksOf(edit.markdown)
		const first = blocks[0]
		if (first === undefined) {
			return refusedAt(index, "BadInput", edit.block)
		}
		if (blocks.length === 1 && first.kind === item.kind) {
			const content = keepingNote(item.content, first.content)
			const clear = " <!-- block: clear -->"
			const note = NOTE.test(content) ? "" : (NOTE.exec(item.content)?.[0] ?? "")
			set(
				item,
				"content",
				content.endsWith(clear) ? content.slice(0, -clear.length) : content + note,
			)
			continue
		}
		// a kind never changes, and one block may become several: new ones in its place
		add(blocks, item, item.gap)
		set(item, "deleted", "1")
		takeOut(item.id)
	}
	// the blank lines before a block were right for the block that was above it: where another
	// is above it now, the first block has none, and a block that sat tight under its
	// neighbour (the next item of a list, the old first block) has one
	const aboveBefore = new Map(shown(body).map((item, at, all) => [item.id, all[at - 1]?.id]))
	order.forEach((id, at) => {
		const item = now.item(id)
		const above = now.item(order[at - 1] ?? "")
		if (item === undefined || (aboveBefore.has(id) && aboveBefore.get(id) === above?.id)) {
			return
		}
		if (above === undefined) {
			set(item, "gap", "0")
		} else if (item.gap === "0" && !(LISTS.has(item.kind) && LISTS.has(above.kind))) {
			set(item, "gap", "1")
		}
	})
	return { ops, made }
}
