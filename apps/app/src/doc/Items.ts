import { blocksOf, placeBetween } from "@kira/board/Body"
import { Schema } from "effect"
import type { Op } from "@kira/board/Body"
import { fromMarkdown, toMarkdown } from "../ui/uicontext/components/Blocks.ts"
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
export const blocksOfItem = (item: Told): ReadonlyArray<Block> => {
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
const contentOf = (blocks: ReadonlyArray<Block>) => toMarkdown(writtenMentions(blocks)).trimEnd()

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
	const set = (item: string, slot: Op["slot"], was: string, to: string) => {
		if (was !== to) {
			ops.push({ id: makeId(), item, action: "set", slot, before: was, after: to })
		}
	}
	let place = ""
	want.forEach((item, index) => {
		const had = has.get(item.id)
		const previous = want[index - 1]
		// the next item ahead that is staying where it is: a new or moved one goes before it
		const ahead = want
			.slice(index + 1)
			.map((each) => has.get(each.id))
			.find((each) => each !== undefined && each.place > place)
		// the blank lines before it: none at the top, none between two list items, one otherwise;
		// what the text had is kept while the item still follows the item it followed
		const usual = index === 0 || (isList(previous?.kind) && isList(item.kind)) ? "0" : "1"
		const gap = had !== undefined && before.get(item.id) === previous?.id ? had.gap : usual
		if (had === undefined) {
			place = placeBetween(place, ahead?.place ?? null)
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
		if (had.place > place) {
			place = had.place
		} else {
			const moved = placeBetween(place, ahead?.place ?? null)
			set(item.id, "place", had.place, moved)
			place = moved
		}
		set(item.id, "content", had.content, item.content)
		set(item.id, "gap", had.gap, gap)
	})
	const kept = new Set(want.map((item) => item.id))
	for (const item of held.items) {
		if (!kept.has(item.id)) {
			set(item.id, "deleted", "", "1")
		}
	}
	return ops
}

/** The owners after an edit: each wanted item's blocks belong to it. */
export const ownersOf = (want: ReadonlyArray<Wanted>): Owners =>
	Object.fromEntries(want.flatMap((item) => item.blocks.map((block) => [block, item.id])))

/**
 * The editor's blocks after the board told of others' edits. An item the reader has not
 * touched since the page last agreed with the board (`agreed`: its words then) is drawn as the
 * board has it now; one they are typing in is left as it is, to be sent. A new item's blocks
 * go after the item before it, and a deleted item's blocks go.
 */
export const redrawn = (
	blocks: ReadonlyArray<Block>,
	owners: Owners,
	agreed: ReadonlyMap<string, string>,
	now: Held,
): Page => {
	const mine = new Map<string, Array<Block>>()
	const unowned: Array<{ readonly after: string | undefined; readonly block: Block }> = []
	let lastOwner: string | undefined
	for (const block of blocks) {
		const owner = owners[block.id]
		if (owner === undefined) {
			unowned.push({ after: lastOwner, block })
		} else {
			mine.set(owner, [...(mine.get(owner) ?? []), block])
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
	const shown = new Set(now.items.map((item) => item.id))
	for (const item of now.items) {
		const local = mine.get(item.id)
		const was = agreed.get(item.id)
		const untouched =
			local === undefined || (was !== undefined && contentOf(local) === asEdited(was))
		const use =
			local === undefined || (untouched && contentOf(local) !== asEdited(item.content))
				? blocksOfItem(item)
				: local
		for (const block of use) {
			out.push(block)
			next[block.id] = item.id
		}
		emit(item.id)
	}
	// typed after an item the board has since deleted: kept, at the end
	for (const { after, block } of unowned) {
		if (after !== undefined && !shown.has(after)) {
			out.push(block)
		}
	}
	return { blocks: out, owners: next }
}
