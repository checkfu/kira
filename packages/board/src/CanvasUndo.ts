import { modesOf, saidByMode, valueIn } from "./TokenKinds.ts"
import {
	apply,
	modeRenamed,
	tokenPatch,
	tokensOf,
	TEXT_STYLE_PARTS,
	TEXT_STYLE_PROPS,
} from "./Canvas.ts"
import { sameFaces } from "./FontFile.ts"
import { sameSteps } from "./Motion.ts"
import { sameRuns } from "./Runs.ts"
import type { Canvas, Home, Layer, MayLoad, Op, Page, TextStyle, TextStyleValue } from "./Canvas.ts"

// Undoing one edit of a canvas that others have edited since.
//
// An edit took the canvas from `was` to `now`. Its undo is the parts that edit moved, each put
// back as a strict op: refused as Changed when the part no longer holds what the edit left, so
// a later edit by anyone is kept, and the part is listed as left alone. The engine checks every
// op as it checks any other, so an undo never breaks the canvas: a part whose parent has gone,
// that would make a loop or that shows a file no longer attached is left alone too.

const FLAGS = ["deleted", "hidden", "locked", "component", "opening"] as const

const homeOf = (layer: Layer): Home =>
	layer.parent === null ? { page: layer.page ?? "" } : { parent: layer.parent }

const sameHome = (one: Layer, other: Layer) =>
	one.parent === other.parent && one.page === other.page && one.place === other.place

const valueOf = (style: TextStyle | undefined): TextStyleValue | null =>
	style === undefined || style.deleted
		? null
		: {
				fontFamily: style.fontFamily,
				fontSize: style.fontSize,
				fontWeight: style.fontWeight,
				lineHeight: style.lineHeight,
				letterSpacing: style.letterSpacing,
			}

const sameValue = (one: TextStyleValue | null, other: TextStyleValue | null) =>
	JSON.stringify(one) === JSON.stringify(other)

/** A part missing from a version is not there: a layer or page as deleted, a token or font as none. */
const gone = (layer: Layer): Layer => ({ ...layer, deleted: true })
const gonePage = (page: Page): Page => ({ ...page, deleted: true })

/** Every part `now` holds, and each only `was` holds as gone from `now`. */
const everyOf = <A extends { readonly id: string }>(
	now: ReadonlyMap<string, A>,
	was: ReadonlyMap<string, A>,
	goneFrom: (part: A) => A,
): ReadonlyArray<A> => [
	...now.values(),
	...[...was.values()].flatMap((part) => (now.has(part.id) ? [] : [goneFrom(part)])),
]

/**
 * The moves in an order the engine takes: a layer goes back into a frame only once that frame is no
 * longer inside it. Two frames the edit turned inside out would otherwise be refused as a loop,
 * whichever went first in the file's own order. What no order frees keeps its place at the end.
 */
const unlooped = (moves: ReadonlyArray<Op>, now: ReadonlyMap<string, Layer>): ReadonlyArray<Op> => {
	const parents = new Map([...now].map(([id, layer]) => [id, layer.parent]))
	const inside = (frame: string, layer: string) => {
		const seen = new Set<string>()
		let at: string | null | undefined = frame
		while (at !== null && at !== undefined && !seen.has(at)) {
			if (at === layer) {
				return true
			}
			seen.add(at)
			at = parents.get(at)
		}
		return false
	}
	const waiting = [...moves]
	const ordered: Array<Op> = []
	while (waiting.length > 0) {
		const next = waiting.findIndex((op) => {
			return (
				op._tag !== "MoveLayer" || op.home.parent === undefined || !inside(op.home.parent, op.layer)
			)
		})
		const [op] = waiting.splice(next === -1 ? 0 : next, 1)
		if (op === undefined) {
			break
		}
		ordered.push(op)
		if (op._tag === "MoveLayer") {
			parents.set(op.layer, op.home.parent ?? null)
		}
	}
	return ordered
}

/** What a canvas plays by a name; null for a motion it has none of. */
const stepsIn = (canvas: Canvas, name: string) => {
	const motion = canvas.motions.get(name)
	return motion === undefined || motion.deleted ? null : motion.steps
}

/** History keeps snapshots. Only an exact move of the values and frames is a rename. */
const inverseRename = (was: Canvas, now: Canvas, id: string) => {
	const before = modesOf(tokensOf(was))
	const after = modesOf(tokensOf(now))
	const added = after.filter((mode) => !before.includes(mode))
	const removed = before.filter((mode) => !after.includes(mode))
	const from = added[0]
	const to = removed[0]
	if (from === undefined || to === undefined || added.length !== 1 || removed.length !== 1) {
		return undefined
	}
	const old = modeRenamed(was, to, from)
	if (typeof old === "string") {
		return undefined
	}
	const op = { ...old, from, to, id }
	const result = apply(now, op)
	return result.outcome === "applied" ? { op, canvas: result.canvas } : undefined
}

/**
 * The strict ops that put back what taking a canvas from `was` to `now` moved, in an order
 * the engine takes: pages and layers brought back first, so what moves into them finds them,
 * and pages and layers taken away last. `stem` names the ops; it must be new to the file.
 */
export const undoOps = (was: Canvas, changed: Canvas, stem: string): ReadonlyArray<Op> => {
	const rename = inverseRename(was, changed, `${stem}mode`)
	const now = rename?.canvas ?? changed
	let made = 0
	const id = (part: string) => {
		made += 1
		return `${stem}${made}:${part}`
	}
	const back: Array<Op> = []
	const freed: Array<Op> = []
	const moves: Array<Op> = []
	const sets: Array<Op> = []
	// an instance's changes to its component's layers: they go back after the instance is one again
	const changes: Array<Op> = []
	const away: Array<Op> = []
	// A text style writes its type through to its texts, and a text whose type moves off its style
	// drops the style's name. So in turn: a style that went comes back; a text the edit gave a style
	// has it taken off, or its old one put on, which writes its type; a style that stayed goes back;
	// the type of each text; the name of a style the edit took off a text, once its type is what it
	// was; and last, a style the edit made goes.
	const styleBack: Array<Op> = []
	const renamed: Array<Op> = []
	const styled: Array<Op> = []
	const named: Array<Op> = []
	const styleAway: Array<Op> = []
	const restyled = new Set(
		[...new Set([...was.textStyles.keys(), ...now.textStyles.keys()])].filter(
			(name) => !sameValue(valueOf(was.textStyles.get(name)), valueOf(now.textStyles.get(name))),
		),
	)
	for (const name of restyled) {
		const value = valueOf(was.textStyles.get(name))
		const held = valueOf(now.textStyles.get(name))
		;(value === null ? styleAway : held === null ? styleBack : styled).push({
			id: id("text-style"),
			_tag: "SetTextStyle",
			style: name,
			value,
			strict: true,
			before: held,
		})
	}
	// a motion that went comes back before the layers that play it, and one the edit made goes last
	const motionBack: Array<Op> = []
	const motionAway: Array<Op> = []
	for (const name of new Set([...was.motions.keys(), ...now.motions.keys()])) {
		const steps = stepsIn(was, name)
		const held = stepsIn(now, name)
		if (!sameSteps(steps, held)) {
			;(steps === null ? motionAway : motionBack).push({
				id: id("motion"),
				_tag: "SetMotion",
				motion: name,
				steps,
				strict: true,
				before: held,
			})
		}
	}
	// a part only one side holds is gone on the other: so a redo, which goes from a version
	// without a layer to one with it, brings the layer back as an undo takes one away
	for (const after of everyOf(now.pages, was.pages, gonePage)) {
		const before = was.pages.get(after.id) ?? gonePage(after)
		for (const slot of ["name", "place", "background", "guides"] as const) {
			// a page with no background or guides holds "", as the op that clears one says
			const was = before[slot] ?? ""
			const now = after[slot] ?? ""
			if (was !== now) {
				sets.push({
					id: id("page"),
					_tag: "SetPage",
					page: after.id,
					slot,
					value: was,
					strict: true,
					before: now,
				})
			}
		}
		if (before.deleted !== after.deleted) {
			;(before.deleted ? away : back).push({
				id: id("page"),
				_tag: "SetPage",
				page: after.id,
				slot: "deleted",
				value: before.deleted ? "1" : "",
				strict: true,
				before: after.deleted ? "1" : "",
			})
		}
	}
	for (const after of everyOf(now.layers, was.layers, gone)) {
		const before = was.layers.get(after.id) ?? gone(after)
		for (const slot of FLAGS) {
			if (before[slot] !== after[slot]) {
				const op: Op = {
					id: id("layer"),
					_tag: "SetLayer",
					layer: after.id,
					slot,
					value: before[slot] ? "1" : "",
					strict: true,
					before: after[slot] ? "1" : "",
				}
				;(slot !== "deleted" ? sets : before.deleted ? away : back).push(op)
			}
		}
		if (before.deleted && !after.deleted) {
			// a layer the edit made is taken away whole: its parts go with it
			continue
		}
		if (!sameHome(before, after)) {
			moves.push({
				id: id("move"),
				_tag: "MoveLayer",
				layer: after.id,
				home: homeOf(before),
				place: before.place,
				strict: true,
				before: { home: homeOf(after), place: after.place },
			})
		}
		if (before.name !== after.name) {
			sets.push({
				id: id("layer"),
				_tag: "SetLayer",
				layer: after.id,
				slot: "name",
				value: before.name,
				strict: true,
				before: after.name,
			})
		}
		// a text's words and how parts of them are drawn go back together, or neither does
		if (before.content !== after.content || !sameRuns(before.runs, after.runs)) {
			sets.push({
				id: id("layer"),
				_tag: "SetLayer",
				layer: after.id,
				slot: "content",
				value: before.content,
				runs: before.runs,
				strict: true,
				before: after.content,
				beforeRuns: after.runs ?? [],
			})
		}
		if (before.master !== after.master) {
			// an instance takes no layers: one the edit made is a plain frame again before any moves back
			;(before.master === null ? freed : sets).push({
				id: id("layer"),
				_tag: "SetLayer",
				layer: after.id,
				slot: "master",
				value: before.master ?? "",
				strict: true,
				before: after.master ?? "",
			})
		}
		if (before.link !== after.link) {
			sets.push({
				id: id("layer"),
				_tag: "SetLayer",
				layer: after.id,
				slot: "link",
				value: before.link ?? "",
				strict: true,
				before: after.link ?? "",
			})
		}
		for (const slot of ["guides", "exportSettings"] as const) {
			if ((before[slot] ?? "") === (after[slot] ?? "")) {
				continue
			}
			sets.push({
				id: id("layer"),
				_tag: "SetLayer",
				layer: after.id,
				slot,
				value: before[slot] ?? "",
				strict: true,
				before: after[slot] ?? "",
			})
		}
		// a component's props and code link go back whole: one edit wrote them whole
		if (JSON.stringify(before.props ?? []) !== JSON.stringify(after.props ?? [])) {
			sets.push({
				id: id("props"),
				_tag: "SetLayer",
				layer: after.id,
				slot: "props",
				value: JSON.stringify(before.props ?? []),
				strict: true,
				before: JSON.stringify(after.props ?? []),
			})
		}
		if (JSON.stringify(before.source ?? null) !== JSON.stringify(after.source ?? null)) {
			sets.push({
				id: id("source"),
				_tag: "SetLayer",
				layer: after.id,
				slot: "source",
				value: JSON.stringify(before.source ?? null),
				strict: true,
				before: JSON.stringify(after.source ?? null),
			})
		}
		if (before.textStyle !== after.textStyle) {
			;(after.textStyle === null ? named : renamed).push({
				id: id("layer"),
				_tag: "SetLayer",
				layer: after.id,
				slot: "textStyle",
				value: before.textStyle ?? "",
				strict: true,
				before: after.textStyle ?? "",
			})
		}
		// the type a text style writes back is not put back a second time
		const written =
			before.textStyle !== null &&
			(before.textStyle === after.textStyle
				? restyled.has(before.textStyle)
				: after.textStyle !== null)
				? valueOf(was.textStyles.get(before.textStyle))
				: null
		for (const prop of new Set([...before.styles.keys(), ...after.styles.keys()])) {
			const value = before.styles.get(prop) ?? null
			const held = after.styles.get(prop) ?? null
			const writes =
				written !== null &&
				TEXT_STYLE_PARTS.some((part) => TEXT_STYLE_PROPS[part] === prop && written[part] === value)
			if (value !== held && !writes) {
				sets.push({
					id: id("style"),
					_tag: "SetStyle",
					layer: after.id,
					prop,
					value,
					strict: true,
					before: held,
				})
			}
		}
	}
	for (const after of everyOf(now.layers, was.layers, gone)) {
		const before = was.layers.get(after.id) ?? gone(after)
		// prop values, the instance's own and each part's, go back alone
		// by the paths either side has: a part emptied since has none now, and its values go back
		const givens: ReadonlyArray<readonly [string, ReadonlyMap<string, string> | undefined]> = [
			["", after.given],
			...[...new Set([...before.parts.keys(), ...after.parts.keys()])].map(
				(path) => [path, after.parts.get(path)?.given] as const,
			),
		]
		for (const [path, given] of givens) {
			const wasGiven = path === "" ? before.given : (before.parts.get(path)?.given ?? undefined)
			for (const prop of new Set([...(wasGiven?.keys() ?? []), ...(given?.keys() ?? [])])) {
				const value = wasGiven?.get(prop) ?? null
				const now = given?.get(prop) ?? null
				if (value !== now) {
					changes.push({
						id: id("given"),
						_tag: "SetGiven",
						layer: after.id,
						part: path,
						prop,
						value,
						strict: true,
						before: now,
					})
				}
			}
		}
		for (const path of new Set([...before.parts.keys(), ...after.parts.keys()])) {
			const past = before.parts.get(path)
			const held = after.parts.get(path)
			for (const prop of new Set([
				...(past?.styles?.keys() ?? []),
				...(held?.styles?.keys() ?? []),
			])) {
				const value = past?.styles?.get(prop) ?? null
				const now = held?.styles?.get(prop) ?? null
				if (value !== now) {
					changes.push({
						id: id("part"),
						_tag: "SetPartStyle",
						layer: after.id,
						part: path,
						prop,
						value,
						strict: true,
						before: now,
					})
				}
			}
			if (
				(past?.content ?? null) !== (held?.content ?? null) ||
				!sameRuns(past?.runs, held?.runs)
			) {
				changes.push({
					id: id("part"),
					_tag: "SetPartLayer",
					layer: after.id,
					part: path,
					slot: "content",
					value: past?.content ?? null,
					...(past?.runs !== undefined && { runs: past.runs }),
					strict: true,
					before: held?.content ?? null,
					beforeRuns: held?.runs ?? [],
				})
			}
			if ((past?.hidden ?? undefined) !== (held?.hidden ?? undefined)) {
				changes.push({
					id: id("part"),
					_tag: "SetPartLayer",
					layer: after.id,
					part: path,
					slot: "hidden",
					value: past?.hidden === undefined ? null : past.hidden ? "1" : "",
					strict: true,
					before: held?.hidden === undefined ? null : held.hidden ? "1" : "",
				})
			}
			if ((past?.master ?? null) !== (held?.master ?? null)) {
				changes.push({
					id: id("part"),
					_tag: "SetPartLayer",
					layer: after.id,
					part: path,
					slot: "master",
					value: past?.master ?? null,
					strict: true,
					before: held?.master ?? null,
				})
			}
		}
	}
	for (const name of new Set([...was.tokens.keys(), ...now.tokens.keys()])) {
		const before = was.tokens.get(name)
		const after = now.tokens.get(name)
		if (before !== undefined && !before.deleted && after !== undefined && !after.deleted) {
			if (before.value !== after.value) {
				sets.push({
					id: id("token"),
					_tag: "SetToken",
					token: name,
					value: before.value,
					strict: true,
					before: after.value,
				})
			}
			if ((before.description ?? "") !== (after.description ?? "")) {
				sets.push({
					id: id("token"),
					...tokenPatch(after, { description: before.description ?? "" }),
				})
			}
			for (const mode of modesOf([before, after])) {
				const value = valueIn(before, mode)
				if (value !== valueIn(after, mode)) {
					sets.push({
						id: id("token"),
						...tokenPatch(after, saidByMode({ [mode]: value ?? null })),
					})
				}
			}
		} else if (after !== undefined && !after.deleted) {
			sets.push({
				id: id("token"),
				_tag: "SetToken",
				token: name,
				value: null,
				strict: true,
				before: after.value,
				beforeDark: after.dark ?? null,
				beforeModes: after.modes ?? {},
				beforeDescription: after.description ?? "",
			})
		} else if (before !== undefined && !before.deleted) {
			sets.push({
				id: id("token"),
				_tag: "SetToken",
				token: name,
				value: before.value,
				strict: true,
				before: null,
				dark: before.dark,
				modes: before.modes,
				description: before.description,
			})
		}
	}
	for (const family of new Set([...was.fonts.keys(), ...now.fonts.keys()])) {
		const before = was.fonts.get(family)
		const after = now.fonts.get(family)
		const file = before === undefined || before.deleted ? null : before.file
		const held = after === undefined || after.deleted ? null : after.file
		const faces = file === null ? undefined : before?.faces
		const heldFaces = held === null ? undefined : after?.faces
		if (file !== held || !sameFaces(faces, heldFaces)) {
			sets.push({
				id: id("font"),
				_tag: "SetFont",
				family,
				file,
				...(faces !== undefined && { faces }),
				strict: true,
				before: held,
				beforeFaces: heldFaces ?? null,
			})
		}
	}
	// a layer in a frame that is an instance has to wait for that frame to be plain again
	const inInstance = (op: Op) => {
		const parent = op._tag === "SetLayer" ? now.layers.get(op.layer)?.parent : null
		return (
			parent !== null && parent !== undefined && (now.layers.get(parent)?.master ?? null) !== null
		)
	}
	return [
		...(rename === undefined ? [] : [rename.op]),
		...back.filter((op) => !inInstance(op)),
		...freed,
		...back.filter(inInstance),
		...unlooped(moves, now.layers),
		...motionBack,
		...styleBack,
		...renamed,
		...styled,
		...sets,
		...changes,
		...named,
		...styleAway,
		...motionAway,
		...away,
	]
}

/** Undo and redo of removing one mode keep its frames and values together. */
const wholeMode = (ops: ReadonlyArray<Op>): string | undefined => {
	const names = ops.map((op) =>
		op._tag === "SetToken" && op.patch === true && op.modes !== undefined
			? Object.keys(op.modes)[0]
			: (op._tag === "SetStyle" || op._tag === "SetPartStyle") && op.prop === "mode"
				? (op.value ?? op.before)
				: undefined,
	)
	const [name] = names
	return name !== null && name !== undefined && names.every((each) => each === name)
		? name
		: undefined
}

/** An edit undone over later ones: the canvas it leaves, and how many parts went back or stayed. */
interface UndoneOver {
	readonly canvas: Canvas
	readonly putBack: number
	readonly leftAlone: number
}

/**
 * The canvas with one edit undone over what came after it: each part put back that still holds
 * what the edit left, and how many were left alone because someone has changed them since or
 * the canvas would not take them.
 */
export const undoneOver = (
	was: Canvas,
	now: Canvas,
	current: Canvas,
	stem: string,
	mayLoad: MayLoad,
) => {
	let canvas = current
	let putBack = 0
	let leftAlone = 0
	// what someone has changed since, or put in since, and every layer it sits in: none of it is
	// taken away, though the edit made it. Taking the frame would take the text a person restyled.
	const kept = new Set<string>()
	for (const op of undoOps(now, current, `${stem}since:`)) {
		const layers = op._tag === "RenameMode" ? op.frames : "layer" in op ? [op] : []
		for (const each of layers) {
			let layer = current.layers.get(each.layer)
			while (layer !== undefined && !kept.has(layer.id)) {
				kept.add(layer.id)
				layer = layer.parent === null ? undefined : current.layers.get(layer.parent)
			}
		}
	}
	const ops = undoOps(was, now, stem)
	// what someone has taken away since, itself or a frame it is in, and this undo does not bring
	// back: an op on it would change nothing anyone sees, so it is left, and said to be
	const comingBack = new Set(
		ops.flatMap((op) =>
			op._tag === "SetLayer" && op.slot === "deleted" && op.value === "" ? [op.layer] : [],
		),
	)
	const away = (id: string) => {
		let layer = current.layers.get(id)
		while (layer !== undefined) {
			if (
				layer.deleted &&
				now.layers.get(layer.id)?.deleted === false &&
				!comingBack.has(layer.id)
			) {
				return true
			}
			layer = layer.parent === null ? undefined : current.layers.get(layer.parent)
		}
		return false
	}
	for (const op of ops) {
		if (op._tag === "SetLayer" && op.slot === "deleted" && op.value === "1" && kept.has(op.layer)) {
			leftAlone += 1
			continue
		}
		if (
			("layer" in op && away(op.layer)) ||
			(op._tag === "RenameMode" && op.frames.some(({ layer }) => away(layer)))
		) {
			leftAlone += 1
			continue
		}
		const result = apply(canvas, op, mayLoad)
		if (result.outcome === "applied") {
			canvas = result.canvas
			putBack += 1
		} else {
			leftAlone += 1
		}
	}
	const mode = putBack === 0 ? undefined : wholeMode(ops)
	if (mode !== undefined) {
		const present = (source: Canvas) =>
			tokensOf(source).some((token) => valueIn(token, mode) !== undefined)
		const held = present(now)
		if (present(was) !== held && (leftAlone > 0 || (!held && present(current)))) {
			return { canvas: current, putBack: 0, leftAlone: ops.length }
		}
	}
	return { canvas, putBack, leftAlone } satisfies UndoneOver
}
