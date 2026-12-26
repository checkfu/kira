import { blocksOf, placesInTurn } from "@kira/board/Body"
import { Schema } from "effect"
import type { Op } from "@kira/board/Body"
import { digestOf } from "@kira/board/TextDigest"
import {
	fromMarkdown,
	isTextBlock,
	plainText,
	tableRows,
	toMarkdown,
} from "../ui/uicontext/components/Blocks.ts"
import { mergedWords } from "./Merge.ts"
import { readMentions, writtenMentions } from "./Mentions.ts"
import type { Block } from "../ui/uicontext/components/Blocks.ts"

// A doc's text is kept as items on the board (one block each, changed one part at a time)
// and drawn as blocks in the editor. This file is the two directions between them, as plain
// functions: the blocks an item draws as, and the ops that make the board's items say what
// the editor's blocks say. The page keeps which item each block belongs to (`owner`), so no
// text is compared to find it.

/** An item as the board tells it. */
export const Told = Schema.Struct({
	id: Schema.String,
	kind: Schema.String,
	place: Schema.String,
	content: Schema.String,
	deleted: Schema.String,
	gap: Schema.String,
	seq: Schema.Int,
})
export type Told = typeof Told.Type

/** What the page holds of the board's body: its edit count, and every item not deleted, in the text's order. */
export const Held = Schema.Struct({ seq: Schema.Int, items: Schema.Array(Told) })
export type Held = typeof Held.Type

/** Which item each editor block belongs to, by the block's id. A block not here is new. */
export type Owners = Readonly<Record<string, string>>

const byPlace = (a: Told, b: Told) =>
	a.place < b.place ? -1 : a.place > b.place ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0

/** The items shown, in order, after what the board just told: its items replace the ones held, and a deleted one goes. */
export const merged = (
	held: Held,
	told: { readonly seq: number; readonly whole: boolean; readonly items: ReadonlyArray<Told> },
): Held => {
	const items = new Map((told.whole ? [] : held.items).map((item) => [item.id, item]))
	for (const item of told.items) {
		if (item.deleted === "") {
			items.set(item.id, item)
		} else {
			items.delete(item.id)
		}
	}
	return { seq: told.seq, items: [...items.values()].toSorted(byPlace) }
}

/** The blocks one item draws as. The first carries the item's id; an item that reads as more than one block numbers the rest. */
const blocksOfItem = (item: Told): ReadonlyArray<Block> => {
	let made = 0
	const blocks = readMentions(
		fromMarkdown(item.content, () => {
			made += 1
			return made === 1 ? item.id : `${item.id}#${made}`
		}),
	)
	// an item with no words still has a line to type on
	return blocks.length === 0 ? [{ id: item.id, type: "paragraph", content: [] }] : blocks
}

/** An item's blocks as the board has them now, folded where the reader had them folded. */
const foldedAs = (had: ReadonlyArray<Block> | undefined, item: Told): ReadonlyArray<Block> =>
	blocksOfItem(item).map((block, index) =>
		had?.[index]?.collapsed === true && (block.type === "toggle" || block.toggle === true)
			? { ...block, collapsed: true }
			: block,
	)

/** What the editor shows: its blocks, and which item each belongs to. */
export interface Page {
	readonly blocks: ReadonlyArray<Block>
	readonly owners: Owners
}

/** Every item's blocks in order, and which item each belongs to. */
export const drawn = (items: ReadonlyArray<Told>): Page => {
	const blocks: Array<Block> = []
	const owners: Record<string, string> = {}
	for (const item of items) {
		for (const block of blocksOfItem(item)) {
			blocks.push(block)
			owners[block.id] = item.id
		}
	}
	return { blocks, owners }
}

/** One item as the editor's blocks say it now. */
export interface Wanted {
	readonly id: string
	readonly kind: string
	readonly content: string
	readonly blocks: ReadonlyArray<string>
}

/** The markdown of a run of blocks that are one item, with nothing after its last line. */
const contentOf = (blocks: ReadonlyArray<Block>) =>
	toMarkdown(writtenMentions(blocks), { lossless: true }).trimEnd()

/**
 * An item's words as the editor would write them. The board keeps an item as it was written
 * (a bot's "*  a" stays so); the editor writes its own way ("- a"). Words are compared in
 * the editor's way, so reading an item and writing it back is not a change.
 */
export const asEdited = (content: string) => contentOf(readMentions(fromMarkdown(content)))

/**
 * The items the editor's blocks say: a run of blocks with one owner is that item, and a block
 * with no owner is an item of its own, under its own id. An item whose words now read as
 * another kind (a paragraph made a heading) is a new item: a kind never changes on the board.
 */
export const wanted = (
	blocks: ReadonlyArray<Block>,
	owners: Owners,
	held: Held,
): ReadonlyArray<Wanted> => {
	const kinds = new Map(held.items.map((item) => [item.id, item.kind]))
	const words = new Map(held.items.map((item) => [item.id, item.content]))
	const runs: Array<{ readonly owner: string; readonly blocks: Array<Block> }> = []
	for (const block of blocks) {
		const owner = owners[block.id] ?? block.id
		const last = runs.at(-1)
		// a block typed between two of one item's blocks splits it: the second run is new
		if (last !== undefined && last.owner === owner && owners[block.id] !== undefined) {
			last.blocks.push(block)
		} else {
			runs.push({ owner, blocks: [block] })
		}
	}
	const used = new Set<string>()
	return runs.map((run) => {
		const typed = contentOf(run.blocks)
		const kept = words.get(run.owner)
		// untouched: the item's words stay as the board has them, however they were written
		const content = kept !== undefined && asEdited(kept) === typed ? kept : typed
		const kind = blocksOf(content)[0]?.kind ?? "paragraph"
		const had = kinds.get(run.owner)
		const first = run.blocks[0]?.id ?? run.owner
		// the same item only while it is of the kind it was, and only once
		const same = !used.has(run.owner) && (had === undefined || had === kind)
		const id = same ? run.owner : `${first}~${kind}`
		used.add(id)
		return { id, kind, content, blocks: run.blocks.map((block) => block.id) }
	})
}

const isList = (kind: string | undefined) => kind === "listItem"

/**
 * The ops with ids that come from what each says and the edit count they are sent from. The same
 * unsent words, sent again after the board's answer was lost on the way back, are the same ops
 * with the same ids: the board knows it has them, and says so, where ops with new ids would be
 * taken for a second change to words that already moved (a clash that is nobody's).
 */
export const withStableIds = (seq: number, ops: ReadonlyArray<Op>): ReadonlyArray<Op> =>
	ops.map((op) => ({
		...op,
		id: `s${seq}:${digestOf(
			[
				op.item,
				op.action,
				op.slot,
				op.before ?? "",
				op.after,
				op.kind ?? "",
				op.strict === true,
				op.seen ?? "",
			].join("\u0000"),
		)}`,
	}))

/**
 * The place of each wanted item. One that is still under the last that stayed keeps its own; the
 * new and moved ones up to it go between the two, in short places that do not change when more
 * are typed under them.
 */
const placesFor = (
	want: ReadonlyArray<Wanted>,
	has: ReadonlyMap<string, Told>,
): ReadonlyArray<string> => {
	const places: Array<string> = []
	let last = ""
	let waiting = 0
	const spread = (before: string | null) => {
		for (const place of placesInTurn(last, before, waiting)) {
			places.push(place)
		}
		waiting = 0
	}
	for (const item of want) {
		const place = has.get(item.id)?.place ?? ""
		if (place > last) {
			spread(place)
			places.push(place)
			last = place
		} else {
			waiting += 1
		}
	}
	spread(null)
	return places
}

/**
 * The ops that make the board's items say what the editor says: new items added between
 * their neighbours, changed words set, items the editor no longer has marked deleted, and an
 * item that changed its place among the others moved. Items the editor did not touch get no
 * op, so another person's edit to them is not written over.
 */
export const opsFor = (
	held: Held,
	want: ReadonlyArray<Wanted>,
	makeId: () => string,
): ReadonlyArray<Op> => {
	const ops: Array<Op> = []
	const has = new Map(held.items.map((item) => [item.id, item]))
	const before = new Map(held.items.map((item, index) => [item.id, held.items[index - 1]?.id]))
	const set = (item: string, slot: Op["slot"], was: string, to: string, strict = false) => {
		if (was !== to) {
			ops.push({
				id: makeId(),
				item,
				action: "set",
				slot,
				before: was,
				after: to,
				...(strict ? { strict: true } : {}),
			})
		}
	}
	const places = placesFor(want, has)
	want.forEach((item, index) => {
		const had = has.get(item.id)
		const previous = want[index - 1]
		const place = places[index] ?? ""
		// the blank lines before it: none at the top, none between two list items, one otherwise;
		// what the text had is kept while the item still follows the item it followed
		const usual = index === 0 || (isList(previous?.kind) && isList(item.kind)) ? "0" : "1"
		const gap = had !== undefined && before.get(item.id) === previous?.id ? had.gap : usual
		if (had === undefined) {
			ops.push({
				id: makeId(),
				item: item.id,
				action: "add",
				slot: "place",
				before: null,
				after: place,
				kind: item.kind,
			})
			set(item.id, "content", "", item.content)
			set(item.id, "gap", "1", gap)
			return
		}
		set(item.id, "place", had.place, place)
		// strict: words someone else changed since this page read them are not written over.
		// The board answers Changed, and the page asks its reader (see `clashes`).
		set(item.id, "content", had.content, item.content, true)
		set(item.id, "gap", had.gap, gap)
	})
	const kept = new Set(want.map((item) => item.id))
	for (const item of held.items) {
		if (!kept.has(item.id)) {
			// held to the words the page saw: if someone changed them since, the board refuses, and the
			// item is drawn again with theirs rather than deleted unseen
			ops.push({
				id: makeId(),
				item: item.id,
				action: "set",
				slot: "deleted",
				before: "",
				after: "1",
				strict: true,
				seen: digestOf(item.content),
			})
		}
	}
	return ops
}

/** The owners after an edit: each wanted item's blocks belong to it. */
export const ownersOf = (want: ReadonlyArray<Wanted>): Owners =>
	Object.fromEntries(want.flatMap((item) => item.blocks.map((block) => [block, item.id])))

/**
 * What one save carried: the item each of its ops was for, in the order sent, and the words
 * of each item all of whose ops went in it. Kept with the save, to be read against its answer.
 * `order` is every item in the order the save asked for; null when the rest of it waits for the next call.
 */
export const Sent = Schema.Struct({
	ops: Schema.Array(Schema.String),
	words: Schema.Record(Schema.String, Schema.String),
	order: Schema.NullOr(Schema.Array(Schema.String)),
})
export type Sent = typeof Sent.Type

/** What a save carries: `ops` is every op there is to send, `most` how many go in one call. */
export const sentOf = (ops: ReadonlyArray<Op>, want: ReadonlyArray<Wanted>, most: number): Sent => {
	const going = ops.slice(0, most).map((op) => op.item)
	// an item some of whose ops wait for the next call is not said whole by this one
	const waiting = new Set(ops.slice(most).map((op) => op.item))
	const carried = new Set(going)
	const words: Record<string, string> = {}
	for (const item of want) {
		if (carried.has(item.id) && !waiting.has(item.id)) {
			words[item.id] = item.content
		}
	}
	return { ops: going, words, order: waiting.size === 0 ? want.map((item) => item.id) : null }
}

/**
 * The words the board answered that it took: of the items a save carried, those every one of
 * whose ops it applied (or had applied before). An item with an op it did not take, because the
 * words met newer ones or it refused them, is not agreed: the reader's words for it are still
 * only here.
 */
export const tookOf = (
	sent: Sent,
	outcomes: ReadonlyArray<"applied" | "nothing" | "Changed" | "Refused">,
): Readonly<Record<string, string>> => {
	const left = new Set(
		sent.ops.filter((_, index) => {
			const outcome = outcomes[index]
			return outcome !== "applied" && outcome !== "nothing"
		}),
	)
	return Object.fromEntries(Object.entries(sent.words).filter(([item]) => !left.has(item)))
}

/**
 * Whether the board refused something a save carried that it does not have. A new item is refused
 * when it is there already, from a save whose answer was lost: one there with the words this save
 * carried for it is kept, and nothing is lost.
 */
export const lost = (
	held: Held | null,
	now: Held,
	sent: Sent | null,
	outcomes: ReadonlyArray<"applied" | "nothing" | "Changed" | "Refused">,
): boolean => {
	const before = new Set(held?.items.map((item) => item.id))
	const words = new Map(now.items.map((item) => [item.id, item.content]))
	return outcomes.some((outcome, index) => {
		const item = sent?.ops[index]
		return (
			outcome === "Refused" &&
			(sent === null ||
				item === undefined ||
				before.has(item) ||
				!words.has(item) ||
				words.get(item) !== sent.words[item])
		)
	})
}

/**
 * The order the reader and the board agreed on before the board's answer: the one a save asked
 * for, when the board took all of it, and otherwise the one the page held. What the reader's
 * blocks have in another order, they have moved since (see `redrawn`).
 */
export const orderAgreed = (
	held: Held | null,
	sent: Sent | null,
	outcomes: ReadonlyArray<"applied" | "nothing" | "Changed" | "Refused">,
): ReadonlyArray<string> =>
	sent !== null &&
	sent.order !== null &&
	outcomes.every((outcome) => outcome === "applied" || outcome === "nothing")
		? sent.order
		: (held?.items ?? []).map((item) => item.id)

/** The longest run of `ids` that is still in the order `rank` gives them. */
const inOrder = (ids: ReadonlyArray<string>, rank: ReadonlyMap<string, number>) => {
	const at = ids.map((id) => rank.get(id) ?? 0)
	// the index that ends the best run of each length so far, and what comes before each index in its run
	const ends: Array<number> = []
	const before: Array<number | undefined> = []
	at.forEach((value, index) => {
		let low = 0
		let high = ends.length
		while (low < high) {
			const middle = (low + high) >> 1
			if ((at[ends[middle] ?? 0] ?? 0) < value) {
				low = middle + 1
			} else {
				high = middle
			}
		}
		before[index] = ends[low - 1]
		ends[low] = index
	})
	const kept = new Set<string>()
	for (let index = ends.at(-1); index !== undefined; index = before[index]) {
		const id = ids[index]
		if (id !== undefined) {
			kept.add(id)
		}
	}
	return kept
}

/**
 * The board's items in the order to draw them: the board's, but for the ones the reader moved
 * since the two agreed (`agreed`), which stay after the item they were put after. So a block
 * dragged while a save is on its way, or while someone else types, stays where it was dropped.
 */
export const ordered = (
	board: ReadonlyArray<string>,
	mine: ReadonlyArray<string>,
	agreed: ReadonlyArray<string>,
): ReadonlyArray<string> => {
	const shown = new Set(board)
	const rank = new Map(agreed.map((id, index) => [id, index]))
	const both = mine.filter((id) => shown.has(id) && rank.has(id))
	const still = inOrder(both, rank)
	if (still.size === both.length) {
		return board
	}
	const moved = new Set(both.filter((id) => !still.has(id)))
	// each moved item, by the item of the board's it now follows; undefined: before them all
	const after = new Map<string | undefined, Array<string>>()
	let last: string | undefined
	for (const id of mine) {
		if (moved.has(id)) {
			after.set(last, [...(after.get(last) ?? []), id])
		} else if (shown.has(id)) {
			last = id
		}
	}
	return [
		...(after.get(undefined) ?? []),
		...board.flatMap((id) => (moved.has(id) ? [] : [id, ...(after.get(id) ?? [])])),
	]
}

/** The reader's blocks of each item, by the item's id. */
const blocksByOwner = (blocks: ReadonlyArray<Block>, owners: Owners) => {
	const mine = new Map<string, Array<Block>>()
	for (const block of blocks) {
		const owner = owners[block.id]
		if (owner !== undefined) {
			mine.set(owner, [...(mine.get(owner) ?? []), block])
		}
	}
	return mine
}

/** An item two people changed: the words the board has for it now, which are someone else's. */
export const Clashes = Schema.Record(Schema.String, Schema.String)
export type Clashes = typeof Clashes.Type

/**
 * The items the reader and someone else both changed, each with the other's words. An item
 * clashes when the reader's blocks no longer say what the page last agreed with the board
 * (`agreed`), the board's words are no longer those either, and the two do not say the same.
 * Sending the reader's would replace the other's whole, and drawing the board's would take the
 * reader's off their own page: neither is done until the reader chooses. An item that clashed
 * before (`before`) still does while the reader's words differ from the board's.
 */
/** What the page does with the board's words: the items still to ask about, and its blocks. */
export interface Settled {
	readonly clash: Clashes
	/** the reader's blocks, with both people's words where they changed one block in places apart */
	readonly blocks: ReadonlyArray<Block>
}

export const clashes = (
	blocks: ReadonlyArray<Block>,
	owners: Owners,
	agreed: ReadonlyMap<string, string>,
	now: Held,
	before: Clashes = {},
): Settled => {
	const mine = blocksByOwner(blocks, owners)
	const found: Record<string, string> = {}
	const merged = new Map<string, Block>()
	for (const item of now.items) {
		const local = mine.get(item.id)
		if (local === undefined) {
			continue
		}
		const typed = contentOf(local)
		const theirs = asEdited(item.content)
		if (typed === theirs) {
			continue
		}
		const was = agreed.get(item.id)
		const fresh = was !== undefined && typed !== asEdited(was) && theirs !== asEdited(was)
		// two people's words in one block, changed in places apart, are both kept (KIR-146)
		const both =
			fresh && before[item.id] === undefined
				? mergedBlock(local, asEdited(was), typed, theirs)
				: undefined
		if (both !== undefined) {
			merged.set(both.id, both)
		} else if (fresh || before[item.id] !== undefined) {
			found[item.id] = item.content
		}
	}
	return {
		clash: found,
		blocks: merged.size === 0 ? blocks : blocks.map((block) => merged.get(block.id) ?? block),
	}
}

/** One block's words with both people's changes, where they are apart and it stays one block. */
const mergedBlock = (
	local: ReadonlyArray<Block>,
	base: string,
	typed: string,
	theirs: string,
): Block | undefined => {
	const [block] = local
	const words = mergedWords(base, typed, theirs)
	if (block === undefined || local.length !== 1 || words === undefined) {
		return undefined
	}
	const read = readMentions(fromMarkdown(words))
	const [only] = read
	return read.length === 1 && only !== undefined && only.type === block.type
		? { ...only, id: block.id }
		: undefined
}

/**
 * Another's words for an item as the page reads them, a line for each of its blocks: the text,
 * with no marks or escapes written out (a notice quotes them; it does not edit them).
 */
export const readWords = (content: string): string =>
	readMentions(fromMarkdown(content))
		.flatMap((block) =>
			isTextBlock(block)
				? [plainText(block.content)]
				: block.type === "table"
					? tableLines(block)
					: [],
		)
		.join("\n")

/** A table's rows as lines, the cells of one side by side: what a notice quotes of it. A row with no words is no line. */
const tableLines = (block: Block): ReadonlyArray<string> =>
	tableRows(block).flatMap((row) => {
		const cells = row.map((cell) => plainText(cell).replaceAll("\n", " "))
		return cells.every((cell) => cell === "") ? [] : [cells.join(" | ")]
	})

/** The reader's words for the items that clash, as the editor would write them: shown, to copy, when they take the other's. */
export const wordsOf = (
	blocks: ReadonlyArray<Block>,
	owners: Owners,
	items: ReadonlyArray<string>,
): string => {
	const mine = blocksByOwner(blocks, owners)
	return items
		.flatMap((item) => {
			const local = mine.get(item)
			return local === undefined ? [] : [contentOf(local)]
		})
		.join("\n\n")
}

/** The page with the board's words drawn for the items named, in place of the reader's. */
export const withTheirs = (
	blocks: ReadonlyArray<Block>,
	owners: Owners,
	now: Held,
	items: ReadonlyArray<string>,
): Page => {
	const theirs = new Map(
		now.items.filter((item) => items.includes(item.id)).map((item) => [item.id, item]),
	)
	const drawnFor = new Set<string>()
	const next: Array<Block> = []
	const nextOwners: Record<string, string> = {}
	for (const block of blocks) {
		const owner = owners[block.id]
		const item = owner === undefined ? undefined : theirs.get(owner)
		if (item === undefined) {
			next.push(block)
			if (owner !== undefined) {
				nextOwners[block.id] = owner
			}
			continue
		}
		if (!drawnFor.has(item.id)) {
			drawnFor.add(item.id)
			for (const drawnBlock of blocksOfItem(item)) {
				next.push(drawnBlock)
				nextOwners[drawnBlock.id] = item.id
			}
		}
	}
	return { blocks: next, owners: nextOwners }
}

/**
 * The editor's blocks after the board told of others' edits. An item the reader has not
 * touched since the page last agreed with the board (`agreed`: its words then) is drawn as the
 * board has it now; one they are typing in is left as it is, to be sent. A new item's blocks
 * go after the item before it, and a deleted item's blocks go, unless the reader's words in
 * them are ones the board never agreed to: those stay, as blocks of no item, to be sent as new.
 * An item the reader took out (the page agreed on it, and no block of theirs is its any more:
 * deleted, joined to another, or made another kind) stays out while the board still has the
 * words they saw, and the next save says so; if someone has changed its words since, it is
 * drawn again, so their words are not deleted unseen. An item the reader moved since the two
 * agreed on an order (`placed`) stays where they put it, and the next save says so.
 */
export const redrawn = (
	blocks: ReadonlyArray<Block>,
	owners: Owners,
	agreed: ReadonlyMap<string, string>,
	placed: ReadonlyArray<string>,
	now: Held,
): Page => {
	const mine = new Map<string, Array<Block>>()
	for (const block of blocks) {
		const owner = owners[block.id]
		if (owner !== undefined) {
			mine.set(owner, [...(mine.get(owner) ?? []), block])
		}
	}
	const shown = new Set(now.items.map((item) => item.id))
	// the reader's words in an item the board no longer shows (or never took): theirs to keep
	// when the board has not agreed to them
	const orphaned = (owner: string) => {
		const local = mine.get(owner)
		const was = agreed.get(owner)
		return (
			!shown.has(owner) &&
			local !== undefined &&
			(was === undefined || contentOf(local) !== asEdited(was))
		)
	}
	// each item shown, as it is drawn: the board's blocks, or the reader's
	const use = new Map<string, ReadonlyArray<Block>>()
	const taken = new Set<string>()
	for (const item of now.items) {
		const local = mine.get(item.id)
		const was = agreed.get(item.id)
		// taken out by the reader, and still the words they took out
		if (local === undefined && was !== undefined && asEdited(was) === asEdited(item.content)) {
			continue
		}
		const untouched =
			local === undefined || (was !== undefined && contentOf(local) === asEdited(was))
		const drawnAs =
			local === undefined || (untouched && contentOf(local) !== asEdited(item.content))
				? foldedAs(local, item)
				: local
		use.set(item.id, drawnAs)
		for (const block of drawnAs) {
			taken.add(block.id)
		}
	}
	const unowned: Array<{ readonly after: string | undefined; readonly block: Block }> = []
	let lastOwner: string | undefined
	for (const block of blocks) {
		const owner = owners[block.id]
		if (owner === undefined) {
			unowned.push({ after: lastOwner, block })
		} else if (orphaned(owner)) {
			// a block of no item now; under another id when an item shown draws under its own
			let id = block.id
			while (taken.has(id)) {
				id = `${id}~kept`
			}
			taken.add(id)
			unowned.push({ after: lastOwner, block: id === block.id ? block : { ...block, id } })
		} else {
			lastOwner = owner
		}
	}
	const out: Array<Block> = []
	const next: Record<string, string> = {}
	const emit = (item: string | undefined) => {
		for (const { after, block } of unowned) {
			if (after === item) {
				out.push(block)
			}
		}
	}
	// what the reader typed before any item stays first
	emit(undefined)
	const order = ordered(
		now.items.map((item) => item.id),
		[...mine.keys()],
		placed,
	)
	for (const item of order) {
		for (const block of use.get(item) ?? []) {
			out.push(block)
			next[block.id] = item
		}
		emit(item)
	}
	// typed after an item the board has since deleted: kept, at the end
	for (const { after, block } of unowned) {
		if (after !== undefined && !shown.has(after)) {
			out.push(block)
		}
	}
	return { blocks: out, owners: next }
}
