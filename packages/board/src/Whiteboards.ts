import { Schema } from "effect"
import { pasting } from "./CopiedWords.ts"
import type { Docs } from "./Docs.ts"
import { docType } from "./Docs.ts"
import type { Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { keptAtDoor, takenOffAtDoor } from "./WhiteboardDoorTurn.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"

/**
 * Whiteboards: a row of docs whose kind is "whiteboard", with shapes for a body. The row is
 * placed, moved, put away and found exactly as a doc is; this holds what is drawn on it.
 *
 * A shape is the screen's to describe: the board keeps it as it was given and reads only its
 * id, its kind and the shape it is inside (`parent`, or null on the board itself). Shapes
 * inside one parent are in paint order, bottom to top.
 *
 * One call is one step: all of its changes or none, once for a key however often it is sent,
 * and one line in the doc's history, so the board's activity says who changed it and when. The
 * doc's `canvas` number counts the steps: a reader that holds an older count reads again.
 *
 * What each of the newest steps changed is kept (whiteboard_steps), so its line of history
 * can be undone: the shapes nobody has changed since go back to how they were, as a new step,
 * and the rest are left as they are. A screen undoes its own steps itself, by sending the
 * changes that put things back.
 */

/** The most one shape holds, in bytes of its JSON: pen ink is long. */
export const SHAPE_BYTES = 256 * 1024

/** The most shapes one whiteboard holds. */
export const SHAPES = 5000

/** How many of a whiteboard's newest steps can be undone from history. */
export const STEPS_KEPT = 100

/** The most one step keeps of what it changed, in bytes of JSON: a larger step is not undone. */
const STEP_BYTES = 2 * 1024 * 1024

/** The most of a whiteboard's words a search looks through, in characters. */
export const WORDS = 100_000

/** The most an id or a kind runs to. */
const NAME_LENGTH = 64

/** A shape as the screen describes it: fields by name, and nothing of them checked but three. */
export const Shape = Schema.Record(Schema.String, Schema.Json)
export type Shape = typeof Shape.Type

/**
 * What a whiteboard is drawn on, by name: each has a light color and a dark one, which the screen
 * knows, so ink reads on it in both themes. A board that names none has the plain sheet.
 */
export const Background = Schema.Literals(["gray", "blue", "yellow", "rose"])
export type Background = typeof Background.Type

/** One change to a whiteboard: to its shapes, or to what they are drawn on. */
export const WhiteboardChange = Schema.Union([
	/** new shapes, on top of what their parent holds, in the order given */
	Schema.TaggedStruct("Create", { shapes: Schema.Array(Shape) }),
	/** fields set on shapes: each named field replaces the shape's; one given as null is removed */
	Schema.TaggedStruct("Patch", {
		patches: Schema.Array(Schema.Struct({ id: Schema.String, patch: Shape })),
		/**
		 * the turned group these take the turn off, with all in it left where it is seen. Two people
		 * may do so at once from the same board: it is done once, and passed over after
		 */
		whileTurned: Schema.optionalKey(Schema.String),
	}),
	/** shapes taken off, with everything inside them */
	Schema.TaggedStruct("Remove", { ids: Schema.Array(Schema.String) }),
	/** a frame or group taken off, leaving all its current children in its place */
	Schema.TaggedStruct("Ungroup", { id: Schema.String }),
	/** move only these shapes within their parent, using the other siblings as landmarks */
	Schema.TaggedStruct("Reorder", {
		parent: Schema.NullOr(Schema.String),
		order: Schema.Array(Schema.String),
		moving: Schema.Array(Schema.String),
	}),
	/** shapes moved into a parent (null: the board itself), under `before` or on top */
	Schema.TaggedStruct("Reparent", {
		ids: Schema.Array(Schema.String),
		parent: Schema.NullOr(Schema.String),
		before: Schema.NullOr(Schema.String),
	}),
	/** what the board is drawn on; null is the plain sheet */
	Schema.TaggedStruct("Background", { background: Schema.NullOr(Background) }),
])
export type WhiteboardChange = typeof WhiteboardChange.Type

/** A whiteboard as it is read: its shapes in paint order, and the count of its steps. */
export const WhiteboardRead = Schema.Struct({
	/** each shape after the one it is inside, the shapes inside one parent bottom to top */
	shapes: Schema.Array(Shape),
	mark: Schema.Int,
	/** true when the reader holds this count already: no shapes are sent, and what it holds stands */
	same: Schema.optionalKey(Schema.Boolean),
	/**
	 * what it is drawn on (`Background`), left out for the plain sheet. Any name is let through: an
	 * open page older than a new one still reads the board, and draws it on the plain sheet
	 */
	background: Schema.optionalKey(Schema.String),
})
export type WhiteboardRead = typeof WhiteboardRead.Type

const Row = Schema.Struct({
	id: Schema.String,
	parent: Schema.NullOr(Schema.String),
	place: Schema.Int,
	shape: Schema.String,
})

/** Where a shape sits, without what it is: all a step reads of the shapes it leaves alone. */
const Placed = Row.mapFields(({ shape: _, ...fields }) => fields)

const parseShape = Schema.decodeUnknownSync(Schema.fromJsonString(Shape))
const bytes = new TextEncoder()

/**
 * What a step did to one shape, with what undoing it needs: a made shape is taken off, a
 * removed one drawn again as it was and where it was, a changed one given its fields back, a
 * moved one put back where it sat.
 */
const Did = Schema.Union([
	Schema.Struct({ id: Schema.String, did: Schema.Literal("made") }),
	Schema.Struct({
		id: Schema.String,
		did: Schema.Literal("removed"),
		shape: Schema.String,
		parent: Schema.NullOr(Schema.String),
		place: Schema.Int,
	}),
	Schema.Struct({ id: Schema.String, did: Schema.Literal("changed"), shape: Schema.String }),
	Schema.Struct({
		id: Schema.String,
		did: Schema.Literal("moved"),
		parent: Schema.NullOr(Schema.String),
		place: Schema.Int,
	}),
	// the board itself (its id is TOP), by what it was drawn on before
	Schema.Struct({
		id: Schema.String,
		did: Schema.Literal("background"),
		background: Schema.NullOr(Background),
	}),
])
type Did = typeof Did.Type

const Dids = Schema.fromJsonString(Schema.Array(Did))
const parseDids = Schema.decodeUnknownSync(Dids)
const writeDids = Schema.encodeSync(Dids)
const Ids = Schema.fromJsonString(Schema.Array(Schema.String))
const parseIds = Schema.decodeUnknownSync(Ids)
const writeIds = Schema.encodeSync(Ids)

const StepRow = Schema.Struct({
	mark: Schema.Int,
	touched: Schema.String,
	was: Schema.NullOr(Schema.String),
})

/**
 * What a step did, to be undone where a group it knew turned has had its turn taken off, then or
 * since: the shapes in that group are kept another way now, so each goes back as it was seen, and
 * the turn stays off.
 */
const withoutTurnsBack = (
	now: ReadonlyArray<Shape>,
	dids: ReadonlyArray<Did>,
	later: ReadonlyArray<typeof StepRow.Type>,
): ReadonlyArray<Did> => {
	const steps = [dids, ...later.map((step) => (step.was === null ? [] : parseDids(step.was)))]
	const here = new Map(now.map((shape) => [String(shape["id"]), shape]))
	const level = new Set(
		steps.flat().flatMap((did) => {
			const at = here.get(did.id)
			return did.did === "changed" &&
				at?.["kind"] === "group" &&
				!isTurned(at) &&
				isTurned(parseShape(did.shape))
				? [did.id]
				: []
		}),
	)
	if (level.size === 0) {
		return dids
	}
	// the board as it stood before the step: each step since taken back, the newest first
	const then = new Map(here)
	for (const did of steps.toReversed().flatMap((step) => step.toReversed())) {
		const at = then.get(did.id)
		if (did.did === "made") {
			then.delete(did.id)
		} else if (did.did === "removed") {
			then.set(did.id, { ...parseShape(did.shape), parent: did.parent })
		} else if (did.did === "changed") {
			then.set(did.id, parseShape(did.shape))
		} else if (did.did === "moved" && at !== undefined) {
			then.set(did.id, { ...at, parent: did.parent })
		}
	}
	const places = new Map(
		takenOffAtDoor([...then.values()], level).map(({ id, patch }) => [id, patch]),
	)
	return dids.map((did) => {
		const place = places.get(did.id)
		return place !== undefined && (did.did === "changed" || did.did === "removed")
			? { ...did, shape: JSON.stringify({ ...parseShape(did.shape), ...place }) }
			: did
	})
}

/** What a shape a change names, and that is not here, does to it: refuses it, or is passed over. */
type Missing = "refuses" | "passes"

/** The board itself, as the key of what sits straight on it. */
const TOP = ""

/**
 * A whiteboard's shapes while a step is worked out: where each sits, and what the ones the
 * step touches are. A shape the step leaves alone is never read: a board of long pen strokes
 * costs a step no more than the strokes it changes.
 */
interface Held {
	/** the parent of every shape here (null: the board itself) */
	readonly parents: Map<string, string | null>
	/** ids inside each parent (TOP: the board itself), bottom to top */
	readonly inside: Map<string, Array<string>>
	/** the shapes this step made or changed, as they are to be written */
	readonly written: Map<string, Shape>
	/** the shapes this step made */
	readonly made: Set<string>
	/** the shapes this step moved into another parent, or in the order */
	readonly moved: Set<string>
	/** a shape as it is kept, read when a step first needs it */
	readonly kept: (id: string) => Shape
}

const within = (held: Held, parent: string | null): Array<string> => {
	const key = parent ?? TOP
	const found = held.inside.get(key)
	if (found !== undefined) {
		return found
	}
	const made: Array<string> = []
	held.inside.set(key, made)
	return made
}

/** A shape and everything inside it, however deep. */
const withInside = (held: Held, id: string): ReadonlyArray<string> => [
	id,
	...(held.inside.get(id) ?? []).flatMap((each) => withInside(held, each)),
]

/** A shape as the step has it so far. */
const shapeOf = (held: Held, id: string): Shape => held.written.get(id) ?? held.kept(id)

/** Whether a name is one an id or a kind may be. */
const named = (value: unknown): value is string =>
	typeof value === "string" && value.length >= 1 && value.length <= NAME_LENGTH

/** Refuses a shape too long to keep. */
const fits = (id: string, shape: Shape): string => {
	const written = JSON.stringify(shape)
	if (bytes.encode(written).length > SHAPE_BYTES) {
		throw refusal(
			"BadInput",
			`The shape ${id} is too large to keep: a shape holds at most ${SHAPE_BYTES / 1024} KB.`,
		)
	}
	return written
}

/**
 * What of a change still stands, where someone else took off a shape it names before it came: the
 * shapes that are gone are left out, and one that goes inside something gone goes on the board.
 */
const standing = (held: Held, change: WhiteboardChange): WhiteboardChange => {
	const isHere = (id: string) => held.parents.has(id)
	switch (change._tag) {
		case "Create": {
			const made = new Set(change.shapes.map((shape) => shape["id"]))
			return {
				...change,
				shapes: change.shapes.map((shape) => {
					const { parent } = shape
					return typeof parent === "string" && !isHere(parent) && !made.has(parent)
						? { ...shape, parent: null }
						: shape
				}),
			}
		}
		case "Patch":
			return { ...change, patches: change.patches.filter(({ id }) => isHere(id)) }
		case "Reparent": {
			const parent = change.parent !== null && isHere(change.parent) ? change.parent : null
			const isUnder = change.before !== null && within(held, parent).includes(change.before)
			return {
				...change,
				ids: change.ids.filter(isHere),
				parent,
				before: isUnder ? change.before : null,
			}
		}
		case "Reorder":
		case "Ungroup":
		case "Remove":
		case "Background":
			return change
	}
}

const isTurned = (shape: Shape) => typeof shape["rotation"] === "number" && shape["rotation"] !== 0

const apply = (held: Held, change: WhiteboardChange): void => {
	switch (change._tag) {
		case "Create": {
			for (const shape of change.shapes) {
				const id = shape["id"]
				if (!named(id) || !named(shape["kind"])) {
					throw refusal(
						"BadInput",
						`A shape has an id and a kind, each 1 to ${NAME_LENGTH} characters long.`,
					)
				}
				const parent = shape["parent"] ?? null
				if (parent !== null && typeof parent !== "string") {
					throw refusal("BadInput", `The shape ${id} names its parent by id, or null.`)
				}
				if (held.made.has(id)) {
					throw refusal("IdTaken", `The id ${id} is given to two shapes in this call.`)
				}
				if (held.parents.has(id)) {
					throw refusal("IdTaken", `There is a shape ${id} on this whiteboard already.`)
				}
				if (parent !== null && !held.parents.has(parent)) {
					throw refusal("NotFound", `The shape ${id} goes inside ${parent}, which is not here.`)
				}
				if (held.parents.size >= SHAPES) {
					throw refusal("TooMany", `A whiteboard holds at most ${SHAPES} shapes.`)
				}
				held.parents.set(id, parent)
				held.made.add(id)
				held.written.set(id, { ...shape, parent })
				within(held, parent).push(id)
			}
			return
		}
		case "Patch": {
			const group = change.whileTurned
			if (group !== undefined && !(held.parents.has(group) && isTurned(shapeOf(held, group)))) {
				return
			}
			for (const { id, patch } of change.patches) {
				if (!held.parents.has(id)) {
					throw refusal("NotFound", `There is no shape ${id} on this whiteboard.`)
				}
				if ("id" in patch || "kind" in patch || "parent" in patch) {
					throw refusal(
						"BadInput",
						"A shape's id and kind are never changed, and Reparent moves it into another.",
					)
				}
				// a field given as null is taken off the shape; the rest of the shape stays as it is
				held.written.set(
					id,
					Object.fromEntries([
						...Object.entries(shapeOf(held, id)).filter(([field]) => !(field in patch)),
						...Object.entries(patch).filter(([, value]) => value !== null),
					]),
				)
			}
			return
		}
		case "Ungroup": {
			const { id } = change
			const parent = held.parents.get(id)
			if (parent === undefined) {
				return
			}
			const holder = shapeOf(held, id)
			if (holder["kind"] !== "frame" && holder["kind"] !== "group") {
				throw refusal("BadInput", "Only a frame or group can be ungrouped.")
			}
			// A child may have arrived or left since the page saw the container.
			const ids = [...within(held, id)]
			if (isTurned(holder)) {
				const shapes = withInside(held, id).map((each) => shapeOf(held, each))
				apply(held, { _tag: "Patch", patches: keptAtDoor(shapes, ids, parent) })
			}
			apply(held, { _tag: "Reparent", ids, parent, before: id })
			apply(held, { _tag: "Remove", ids: [id] })
			return
		}
		case "Remove": {
			// one already gone is left out: someone else may have removed it first
			for (const id of change.ids) {
				const parent = held.parents.get(id)
				if (parent !== undefined) {
					const home = within(held, parent)
					home.splice(home.indexOf(id), 1)
					for (const each of withInside(held, id)) {
						held.parents.delete(each)
						held.written.delete(each)
						held.made.delete(each)
						held.moved.delete(each)
						held.inside.delete(each)
					}
				}
			}
			return
		}
		case "Reorder": {
			const { parent } = change
			const moving = new Set(change.moving)
			let before: string | null = null
			for (const id of change.order.toReversed()) {
				if (held.parents.get(id) !== parent) {
					continue
				}
				if (moving.has(id)) {
					apply(held, { _tag: "Reparent", ids: [id], parent, before })
				}
				before = id
			}
			return
		}
		case "Reparent": {
			if (change.parent !== null && !held.parents.has(change.parent)) {
				throw refusal("NotFound", `There is no shape ${change.parent} to move into.`)
			}
			for (const id of change.ids) {
				const parent = held.parents.get(id)
				if (parent === undefined) {
					throw refusal("NotFound", `There is no shape ${id} on this whiteboard.`)
				}
				if (change.parent !== null && withInside(held, id).includes(change.parent)) {
					throw refusal("BadInput", `The shape ${id} cannot go inside itself.`)
				}
				if (change.before === id) {
					throw refusal("BadInput", `The shape ${id} cannot go under itself.`)
				}
				const from = within(held, parent)
				from.splice(from.indexOf(id), 1)
				const into = within(held, change.parent)
				const at = change.before === null ? -1 : into.indexOf(change.before)
				if (change.before !== null && at < 0) {
					throw refusal("NotFound", `There is no shape ${change.before} there to go under.`)
				}
				into.splice(at < 0 ? into.length : at, 0, id)
				held.parents.set(id, change.parent)
				held.moved.add(id)
				// the shape says where it is too
				if (parent !== change.parent) {
					held.written.set(id, { ...shapeOf(held, id), parent: change.parent })
				}
			}
			return
		}
		case "Background":
			// not a shape's: the step keeps it on the whiteboard's own row
			return
	}
}

export const makeWhiteboards = (sql: Sql, records: Records, docs: Docs) => {
	const file = (id: string) => {
		const found = docs.get(id)
		if (found === undefined) {
			throw refusal("NotFound")
		}
		if (found.kind !== "whiteboard") {
			throw refusal("NotAllowedHere", "Only a whiteboard has shapes.")
		}
		return found
	}
	const placed = (id: string) =>
		rows(
			sql,
			Placed,
			"SELECT id, parent, place FROM whiteboard_shapes WHERE doc = ? ORDER BY place",
			id,
		)
	const backgroundOf = (id: string): Background | null =>
		rows(
			sql,
			Schema.Struct({ background: Schema.NullOr(Background) }),
			"SELECT background FROM docs WHERE id = ?",
			id,
		)[0]?.background ?? null
	const whiteboards = {
		/**
		 * A whiteboard's shapes in paint order, and the count of its steps. A reader that says
		 * the count it holds is sent no shapes when that is still the count.
		 */
		read: (id: string, since?: number): WhiteboardRead => {
			const found = file(id)
			if (since === found.canvas) {
				return { shapes: [], mark: found.canvas, same: true }
			}
			const shapes = new Map<string, Shape>()
			const inside = new Map<string, Array<string>>()
			for (const row of rows(
				sql,
				Row,
				"SELECT id, parent, place, shape FROM whiteboard_shapes WHERE doc = ? ORDER BY place",
				id,
			)) {
				shapes.set(row.id, parseShape(row.shape))
				inside.set(row.parent ?? TOP, [...(inside.get(row.parent ?? TOP) ?? []), row.id])
			}
			const under = (parent: string): ReadonlyArray<Shape> =>
				(inside.get(parent) ?? []).flatMap((each): ReadonlyArray<Shape> => {
					const shape = shapes.get(each)
					return shape === undefined ? [] : [shape, ...under(each)]
				})
			const background = backgroundOf(id)
			return {
				shapes: under(TOP),
				mark: found.canvas,
				...(background !== null && { background }),
			}
		},

		/** The ids of a shape and of everything inside it, however deep; none when it is not there. */
		inside: (id: string, shape: string): ReadonlyArray<string> => {
			file(id)
			const under = new Map<string, Array<string>>()
			const here = new Set<string>()
			for (const row of placed(id)) {
				here.add(row.id)
				under.set(row.parent ?? TOP, [...(under.get(row.parent ?? TOP) ?? []), row.id])
			}
			const all = (each: string): ReadonlyArray<string> => [
				each,
				...(under.get(each) ?? []).flatMap(all),
			]
			return here.has(shape) ? all(shape) : []
		},

		/** One shape of a whiteboard as it is kept, if it is there. */
		shape: (id: string, shape: string): Shape | undefined => {
			file(id)
			const kept = rows(
				sql,
				Schema.Struct({ shape: Schema.String }),
				"SELECT shape FROM whiteboard_shapes WHERE doc = ? AND id = ?",
				id,
				shape,
			)[0]
			return kept === undefined ? undefined : parseShape(kept.shape)
		},

		/**
		 * Changes a whiteboard's shapes: every change of the call, in order, or none of them.
		 * Sent again with the same key it does nothing. Answers the count of its steps after.
		 *
		 * A shape it names that is not here refuses it, unless `missing` passes over it: a page sends all
		 * its person drew while it could not reach the board, and that must not be lost for one shape
		 * someone else took off meanwhile.
		 */
		change: (
			id: string,
			changes: ReadonlyArray<WhiteboardChange>,
			actor: Actor,
			key: string,
			missing: Missing = "refuses",
		): { readonly mark: number } =>
			sql.atomically(() => {
				const found = file(id)
				if (records.ran(key) !== undefined || changes.length === 0) {
					return { mark: file(id).canvas }
				}
				// a shape pasted from another whiteboard says which: words from outside there are here too
				const from = changes.flatMap((change) =>
					change._tag === "Create"
						? change.shapes.flatMap(({ copiedFrom }) =>
								typeof copiedFrom === "string" ? [copiedFrom] : [],
							)
						: [],
				)
				const by = pasting(sql, { designs: from, web: false }, actor)
				const mark = step(id, found, changes, by, missing)
				records.edit("doc", id, "canvas", found.canvas, mark, by, key)
				return { mark }
			}),

		/**
		 * Undoes one step of a whiteboard, by its line of history (`seq`), as a new step: each
		 * shape the step made, changed, moved or removed goes back to how it was, unless a later
		 * step changed it too: those are left as they are, and counted. Refused when the step
		 * is no longer kept, or when nothing of it still stands.
		 */
		undo: (
			id: string,
			seq: number,
			mark: number,
			actor: Actor,
			key: string,
		): { readonly putBack: number; readonly left: number } =>
			sql.atomically(() => {
				const found = file(id)
				const steps = rows(
					sql,
					StepRow,
					"SELECT mark, touched, was FROM whiteboard_steps WHERE doc = ? AND mark >= ? ORDER BY mark",
					id,
					mark,
				)
				const [undone, ...later] = steps
				if (undone === undefined || undone.mark !== mark) {
					throw refusal(
						"CannotUndo",
						`That step is no longer kept: only a whiteboard's newest ${STEPS_KEPT} steps can be undone.`,
					)
				}
				if (undone.was === null) {
					throw refusal(
						"CannotUndo",
						`That step changed too much to be kept for undoing: more than ${STEP_BYTES / 1024 / 1024} MB of shapes.`,
					)
				}
				const since = new Set(later.flatMap((each) => parseIds(each.touched)))
				const dids = withoutTurnsBack(whiteboards.read(id).shapes, parseDids(undone.was), later)
				const now = placed(id)
				const here = new Map(now.map((row) => [row.id, row]))
				const madeThen = new Set(dids.filter((each) => each.did === "made").map((each) => each.id))
				// the order as the undo's changes leave it so far, parent by parent
				const lists = new Map<string, Array<string>>()
				const listOf = (parent: string | null) => {
					const list = lists.get(parent ?? TOP) ?? []
					lists.set(parent ?? TOP, list)
					return list
				}
				for (const row of now) {
					listOf(row.parent).push(row.id)
				}
				// a shape the step made and nothing was drawn in since: taken off at the end
				const takeOff = dids
					.filter(
						(did) =>
							did.did === "made" &&
							!since.has(did.id) &&
							here.has(did.id) &&
							whiteboards.inside(id, did.id).every((each) => madeThen.has(each)),
					)
					.map((did) => did.id)
				const going = new Set(takeOff)
				/**
				 * Puts a shape at a place among those inside a parent, counting none that are
				 * about to be taken off: answers the shape it goes under, or null for on top.
				 */
				const placeAt = (parent: string | null, place: number, moving: string): string | null => {
					for (const list of lists.values()) {
						const at = list.indexOf(moving)
						if (at !== -1) {
							list.splice(at, 1)
						}
					}
					const list = listOf(parent)
					const before = list.filter((each) => !going.has(each))[place] ?? null
					list.splice(before === null ? list.length : list.indexOf(before), 0, moving)
					return before
				}
				const back = new Set<string>()
				const left = new Set<string>()
				const again = new Set<string>()
				const changes: Array<WhiteboardChange> = []
				for (const did of dids) {
					if (since.has(did.id)) {
						left.add(did.id)
					} else if (did.did === "background") {
						changes.push({ _tag: "Background", background: did.background })
						back.add(did.id)
					} else if (did.did === "removed") {
						if (here.has(did.id)) {
							left.add(did.id)
						} else {
							// inside what it was inside, if that is here or coming back too; else on the board
							const parent =
								did.parent !== null && (here.has(did.parent) || again.has(did.parent))
									? did.parent
									: null
							changes.push({
								_tag: "Create",
								shapes: [{ ...parseShape(did.shape), parent }],
							})
							const before = placeAt(parent, did.place, did.id)
							if (before !== null) {
								changes.push({ _tag: "Reparent", ids: [did.id], parent, before })
							}
							again.add(did.id)
							back.add(did.id)
						}
					} else if (!here.has(did.id)) {
						// gone since by a step that is no longer kept, or with what held it
						if (did.did !== "made") {
							left.add(did.id)
						}
					} else if (did.did === "changed") {
						const { id: _, kind: __, parent: ___, ...was } = parseShape(did.shape)
						const fields = Object.keys(whiteboards.shape(id, did.id) ?? {}).filter(
							(field) => field !== "id" && field !== "kind" && field !== "parent",
						)
						changes.push({
							_tag: "Patch",
							patches: [
								{
									id: did.id,
									// every field as it was, and none it has gained
									patch: {
										...Object.fromEntries(fields.map((field) => [field, null])),
										...was,
									},
								},
							],
						})
						back.add(did.id)
					} else if (did.did === "moved") {
						if (did.parent !== null && !here.has(did.parent) && !again.has(did.parent)) {
							left.add(did.id)
						} else {
							changes.push({
								_tag: "Reparent",
								ids: [did.id],
								parent: did.parent,
								before: placeAt(did.parent, did.place, did.id),
							})
							back.add(did.id)
						}
					} else if (going.has(did.id)) {
						back.add(did.id)
					} else {
						// a shape made then, holding one drawn in it since: taking it off would take that too
						left.add(did.id)
					}
				}
				for (const each of back) {
					left.delete(each)
				}
				if (back.size === 0) {
					throw refusal(
						"CannotUndo",
						left.size === 0
							? "That step changed nothing that is still on the whiteboard."
							: "Every shape that step changed has been changed since: nothing of it is left to undo.",
					)
				}
				const next = step(
					id,
					found,
					takeOff.length > 0 ? [...changes, { _tag: "Remove", ids: takeOff }] : changes,
					actor,
					"refuses",
				)
				records.undoneTo(seq, found.canvas, next, actor, key)
				return { putBack: back.size, left: left.size }
			}),
	}

	/**
	 * Works out one step and writes it: the shapes that differ, and what the step changed, for
	 * its undo. Answers the count of steps after; the caller writes the line of history.
	 */
	const step = (
		id: string,
		found: ReturnType<typeof file>,
		changes: ReadonlyArray<WhiteboardChange>,
		actor: Actor,
		missing: Missing,
	): number => {
		if (found.archived || found.hidden) {
			throw refusal("Archived")
		}
		docType(sql).mayChange?.({ id }, actor, "body")
		const keptText = (shape: string) =>
			rows(
				sql,
				Schema.Struct({ shape: Schema.String }),
				"SELECT shape FROM whiteboard_shapes WHERE doc = ? AND id = ?",
				id,
				shape,
			)[0]?.shape ?? "{}"
		const order = placed(id)
		const before = new Map(order.map((row) => [row.id, row]))
		const held: Held = {
			parents: new Map(),
			inside: new Map(),
			written: new Map(),
			made: new Set(),
			moved: new Set(),
			kept: (shape) => parseShape(keptText(shape)),
		}
		for (const row of order) {
			held.parents.set(row.id, row.parent)
			within(held, row.parent).push(row.id)
		}
		/** a shape and what was inside it before the step, parents first */
		const wasInside = (shape: string): ReadonlyArray<string> => [
			shape,
			...order.filter((row) => row.parent === shape).flatMap((row) => wasInside(row.id)),
		]
		for (const change of changes) {
			apply(held, missing === "passes" ? standing(held, change) : change)
		}
		// what the step did, shape by shape, read before anything is written over
		const dids: Array<Did> = []
		const gone = order.filter((row) => !held.parents.has(row.id))
		const goneIds = new Set(gone.map((row) => row.id))
		for (const top of gone.filter((row) => row.parent === null || !goneIds.has(row.parent))) {
			for (const each of wasInside(top.id)) {
				const row = before.get(each)
				if (row !== undefined) {
					dids.push({
						id: each,
						did: "removed",
						shape: keptText(each),
						parent: row.parent,
						place: order.filter((other) => other.parent === row.parent).indexOf(row),
					})
				}
			}
		}
		for (const each of held.made) {
			// one removed and drawn again in the same step is a change of it
			if (!before.has(each)) {
				dids.push({ id: each, did: "made" })
			}
		}
		for (const each of held.written.keys()) {
			if (before.has(each)) {
				dids.push({ id: each, did: "changed", shape: keptText(each) })
			}
		}
		for (const each of held.moved) {
			const row = before.get(each)
			if (row !== undefined) {
				dids.push({
					id: each,
					did: "moved",
					parent: row.parent,
					place: order.filter((other) => other.parent === row.parent).indexOf(row),
				})
			}
		}
		const painted = changes.findLast((change) => change._tag === "Background")
		if (painted !== undefined) {
			const background = backgroundOf(id)
			if (painted.background !== background) {
				dids.push({ id: TOP, did: "background", background })
				sql.run("UPDATE docs SET background = ? WHERE id = ?", painted.background, id)
			}
		}
		// only what differs is written: a step of many small patches touches few rows
		for (const row of gone) {
			sql.run("DELETE FROM whiteboard_shapes WHERE doc = ? AND id = ?", id, row.id)
		}
		for (const [parent, ids] of held.inside) {
			const home = parent === TOP ? null : parent
			ids.forEach((each, place) => {
				const shape = held.written.get(each)
				const was = before.get(each)
				if (shape !== undefined) {
					sql.run(
						`INSERT INTO whiteboard_shapes (doc, id, parent, place, shape) VALUES (?, ?, ?, ?, ?)
						ON CONFLICT (doc, id) DO UPDATE SET parent = excluded.parent, place = excluded.place, shape = excluded.shape`,
						id,
						each,
						home,
						place,
						fits(each, shape),
					)
				} else if (was !== undefined && (was.place !== place || was.parent !== home)) {
					sql.run(
						"UPDATE whiteboard_shapes SET parent = ?, place = ? WHERE doc = ? AND id = ?",
						home,
						place,
						id,
						each,
					)
				}
			})
		}
		// what a search finds a whiteboard by, besides its title: the words on its shapes. Read
		// again only when the step touched a shape that has words
		const worded =
			[...held.written.values()].some((shape) => typeof shape["text"] === "string") ||
			dids.some((did) => "shape" in did && did.shape.includes('"text"'))
		if (worded) {
			const words = rows(
				sql,
				Schema.Struct({ text: Schema.NullOr(Schema.String) }),
				// the first test passes over ink and pictures without reading them as JSON
				`SELECT CASE WHEN json_type(shape, '$.text') = 'text' THEN json_extract(shape, '$.text') END AS text
				FROM whiteboard_shapes WHERE doc = ? AND instr(shape, '"text"') > 0 ORDER BY parent, place`,
				id,
			)
				.flatMap((row) => (row.text === null || row.text.trim() === "" ? [] : [row.text.trim()]))
				.join(" ")
				.slice(0, WORDS)
			sql.run("UPDATE docs SET words = ?1 WHERE id = ?2 AND words <> ?1", words, id)
		}
		const mark = found.canvas + 1
		const was = writeDids(dids)
		sql.run(
			"INSERT INTO whiteboard_steps (doc, mark, touched, was) VALUES (?, ?, ?, ?)",
			id,
			mark,
			writeIds([...new Set(dids.map((each) => each.id))]),
			// a step too large to keep is still known to have touched its shapes
			bytes.encode(was).length > STEP_BYTES ? null : was,
		)
		sql.run("DELETE FROM whiteboard_steps WHERE doc = ? AND mark <= ?", id, mark - STEPS_KEPT)
		return mark
	}
	return whiteboards
}

export type Whiteboards = ReturnType<typeof makeWhiteboards>
