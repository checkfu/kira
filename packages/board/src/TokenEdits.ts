import { applyAll, empty, frameMode, TAKEN, TEXT_STYLE_PARTS } from "./Canvas.ts"
import { engineLayer } from "./Designs.ts"
import { sameSteps } from "./Motion.ts"
import { drawnCanvas, ownerOf, pathOf } from "./Instances.ts"
import { sameRuns } from "./Runs.ts"
import type { Run } from "./Runs.ts"
import { inKey, readKey } from "./States.ts"
import type { Width } from "./States.ts"
import { widthNamed, widthOfToken } from "./Widths.ts"
import type { CanvasChange, CanvasEdited } from "./Designs.ts"
import { modesOf, renamedIn, saidByMode, spelledOut, valueIn } from "./TokenKinds.ts"

// What renaming or deleting a token does to the rest of a design, as edits: the Theme tab and the
// door share these, so a layer that names a token never ends up drawing nothing.

type Change = typeof CanvasChange.Type
type Design = Pick<CanvasEdited, "pages" | "layers" | "tokens" | "textStyles" | "motions">

const rewritten = (runs: ReadonlyArray<Run> | undefined, replace: (css: string) => string) =>
	runs?.map((run) => ({
		...run,
		styles: Object.fromEntries(
			Object.entries(run.styles).map(([prop, value]) => [prop, replace(value)]),
		),
	}))

/** The edits that have everything in the design but the token itself say what `now` makes of it. */
const restated = (
	design: Design,
	token: string,
	/** the CSS as it is to be, where it is drawn in this mode */
	inMode: (css: string, mode?: string) => string,
	/** the mode a layer is drawn in */
	modeOf: (id: string) => string | undefined = () => undefined,
): ReadonlyArray<Change> => {
	const now = (css: string) => inMode(css)
	const modes = modesOf(design.tokens.filter((each) => !each.deleted))
	return [
		...design.tokens.flatMap((each): ReadonlyArray<Change> => {
			const value = now(each.value)
			// a value that names the token through its default comes to another in a mode of the token's
			const said = Object.fromEntries(
				modes.flatMap((mode) => {
					const own = valueIn(each, mode)
					const after = inMode(own ?? each.value, mode)
					return after === (own ?? value) ? [] : [[mode, after]]
				}),
			)
			return each.deleted ||
				each.name === token ||
				(value === each.value && Object.keys(said).length === 0)
				? []
				: [{ _tag: "SetToken", token: each.name, value, ...saidByMode(said) }]
		}),
		// a text style first: it writes its texts' type itself, and they go on using it
		...design.textStyles.flatMap(({ name, deleted, ...style }): ReadonlyArray<Change> => {
			const value = {
				fontFamily: now(style.fontFamily),
				fontSize: now(style.fontSize),
				fontWeight: now(style.fontWeight),
				lineHeight: now(style.lineHeight),
				letterSpacing: now(style.letterSpacing),
			}
			return deleted || TEXT_STYLE_PARTS.every((part) => value[part] === style[part])
				? []
				: [{ _tag: "SetTextStyle", style: name, value }]
		}),
		...design.motions.flatMap(({ name, steps, deleted }): ReadonlyArray<Change> => {
			const after = steps.map(({ at, styles }) => ({
				at,
				styles: Object.fromEntries(
					Object.entries(styles).map(([prop, value]) => [prop, now(value)]),
				),
			}))
			return deleted || sameSteps(after, steps)
				? []
				: [{ _tag: "SetMotion", motion: name, steps: after }]
		}),
		...design.pages.flatMap((page): ReadonlyArray<Change> => {
			const value = now(page.background ?? "")
			return page.deleted || value === (page.background ?? "")
				? []
				: [{ _tag: "SetPage", page: page.id, slot: "background", value }]
		}),
		...design.layers.flatMap((layer): ReadonlyArray<Change> => {
			if (layer.deleted) {
				return []
			}
			const mode = modeOf(layer.id)
			const replace = (css: string) => inMode(css, mode)
			const runs = rewritten(layer.runs, replace)
			// a drawing names tokens in its markup: its stroke, its fill
			const content = layer.kind === "vector" ? replace(layer.content) : layer.content
			return [
				...Object.entries(layer.styles).flatMap(([prop, value]) =>
					replace(value) === value
						? []
						: [{ _tag: "SetStyle" as const, layer: layer.id, prop, value: replace(value) }],
				),
				...(content === layer.content && sameRuns(runs, layer.runs)
					? []
					: [
							{
								_tag: "SetLayer" as const,
								layer: layer.id,
								slot: "content" as const,
								value: content,
								...(runs !== undefined && { runs }),
							},
						]),
			]
		}),
	]
}

/** The name of a width `now`, in a style's key; null where the key names another, or none. */
const widthMoved = (key: string, from: Width, now: Width): string | null => {
	const read = readKey(key)
	return read.width === from ? inKey({ state: read.state, width: now }, read.prop) : null
}

/**
 * What changes from the width a breakpoint token names, to change from what it is called `now`: `to`,
 * where that is a breakpoint too, or as many pixels as it was. A choice of a component's can't be
 * followed, so it says so.
 */
const widthsMoved = (
	design: Design,
	from: string,
	to: string | null,
	written: (css: string) => string,
): ReadonlyArray<Change> | string => {
	const was = widthOfToken(from)
	const pixels = was === undefined ? undefined : widthNamed(was, design.tokens)
	if (was === undefined || pixels === undefined) {
		return []
	}
	const now = (to === null ? undefined : widthOfToken(to)) ?? String(Math.round(pixels))
	const layers = design.layers.filter((layer) => !layer.deleted)
	for (const layer of layers) {
		for (const prop of layer.props ?? []) {
			const option =
				prop._tag === "Choice"
					? prop.options.find((each) =>
							Object.values(each.parts).some((part) =>
								Object.keys(part.styles ?? {}).some((key) => widthMoved(key, was, now) !== null),
							),
						)
					: undefined
			if (option !== undefined) {
				return `The ${option.name} choice of ${prop.name} changes from this width. Change the choice first.`
			}
		}
	}
	const moved = (styles: Readonly<Record<string, string>>) =>
		Object.entries(styles).flatMap(([key, value]) => {
			const next = widthMoved(key, was, now)
			return next === null
				? []
				: [
						{ prop: key, value: null },
						// what is taken off a part is a mark, not CSS
						{ prop: next, value: value === TAKEN ? value : written(value) },
					]
		})
	return layers.flatMap((layer): ReadonlyArray<Change> => [
		...moved(layer.styles).map((each) => ({
			_tag: "SetStyle" as const,
			layer: layer.id,
			...each,
		})),
		...Object.entries(layer.parts ?? {}).flatMap(([part, change]) =>
			moved(change.styles ?? {}).map((each) => ({
				_tag: "SetPartStyle" as const,
				layer: layer.id,
				part,
				...each,
			})),
		),
	])
}

/**
 * The edit that gives a token another name: the token under it, everything in the design that
 * named the old one naming the new, and the old one gone, as one undo.
 */
export const tokenRenamed = (
	design: Design,
	from: string,
	to: string,
): ReadonlyArray<Change> | string => {
	const token = design.tokens.find((each) => each.name === from && !each.deleted)
	const widths = widthsMoved(design, from, to, (css) => renamedIn(css, from, to))
	if (typeof widths === "string") {
		return widths
	}
	return token === undefined
		? []
		: [
				{
					_tag: "SetToken",
					token: to,
					value: token.value,
					...(token.dark !== undefined && { dark: token.dark }),
					...(token.modes !== undefined && { modes: token.modes }),
					description: token.description ?? "",
				},
				...restated(design, from, (css) => renamedIn(css, from, to)),
				...widths,
				{ _tag: "SetToken", token: from, value: null },
			]
}

/** A part can override a color without losing its link to the component. Overriding a
 * shared text's runs would also freeze its words, so refuse that deletion before any writes. */
export const tokenDeleted = (design: Design, name: string): ReadonlyArray<Change> | string => {
	const token = design.tokens.find((each) => each.name === name && !each.deleted)
	if (token === undefined) {
		return []
	}
	const spelled = (css: string, mode?: string) =>
		spelledOut(css, name, (mode === undefined ? undefined : valueIn(token, mode)) ?? token.value)
	// Inactive choices have no drawn layer to override. Leaving their references behind
	// would break the next instance that switches to that choice.
	for (const layer of design.layers) {
		for (const prop of layer.props ?? []) {
			if (layer.deleted || prop._tag !== "Choice") {
				continue
			}
			for (const option of prop.options) {
				for (const part of Object.values(option.parts)) {
					if (
						Object.values(part.styles ?? {}).some((value) => spelled(value) !== value) ||
						!sameRuns(part.runs, rewritten(part.runs, spelled))
					) {
						return `The ${option.name} choice of ${prop.name} uses this token. Change the choice before deleting it.`
					}
				}
			}
		}
	}
	const stored = {
		...empty,
		layers: new Map(design.layers.map((layer) => [layer.id, engineLayer(layer)])),
		// which modes there are is read from them
		tokens: new Map(design.tokens.map((each) => [each.name, each])),
	}
	const before = drawnCanvas(stored)
	const modeOf = (id: string) => {
		const layer = before.layers.get(id)
		return layer === undefined ? undefined : frameMode(before, layer)
	}
	const widths = widthsMoved(design, name, null, spelled)
	if (typeof widths === "string") {
		return widths
	}
	const edits = [...restated(design, name, spelled, modeOf)]
	if (design.layers.some((layer) => !layer.deleted && layer.master !== null)) {
		const own = edits.flatMap((edit, i) =>
			edit._tag === "SetStyle" || edit._tag === "SetLayer" ? [{ ...edit, id: String(i) }] : [],
		)
		const after = drawnCanvas(applyAll(stored, own).canvas)
		for (const layer of before.layers.values()) {
			if (layer.deleted) {
				continue
			}
			const instance = ownerOf(layer.id)
			const kept = stored.layers.get(instance)
			if (!kept?.master) {
				continue
			}
			const mode = modeOf(layer.id)
			const replace = (css: string) => spelled(css, mode)
			const projected = after.layers.get(layer.id)
			const part = pathOf(layer.id, instance)
			for (const [prop, css] of layer.styles) {
				const value = replace(css)
				if (value === css || projected?.styles.get(prop) === value) {
					continue
				}
				edits.push(
					instance === layer.id
						? { _tag: "SetStyle", layer: instance, prop, value }
						: { _tag: "SetPartStyle", layer: instance, part, prop, value },
				)
			}
			const drawing = layer.kind === "vector" ? replace(layer.content) : layer.content
			if (drawing !== layer.content && projected?.content !== drawing) {
				edits.push(
					instance === layer.id
						? { _tag: "SetLayer", layer: instance, slot: "content", value: drawing }
						: { _tag: "SetPartLayer", layer: instance, part, slot: "content", value: drawing },
				)
			}
			const runs = rewritten(layer.runs, replace)
			if (!sameRuns(runs, projected?.runs)) {
				const content = kept.parts.get(part)?.content
				if (content === undefined) {
					return "This token colors shared rich text in frames of different modes. Change the text color before deleting it."
				}
				edits.push({
					_tag: "SetPartLayer",
					layer: instance,
					part,
					slot: "content",
					value: content,
					...(runs !== undefined && { runs }),
				})
			}
		}
	}
	return [...edits, ...widths, { _tag: "SetToken", token: name, value: null }]
}

/**
 * The edits that give a mode another name, or with none take it away: the values tokens have in it,
 * and every frame drawn in it. A choice of a component's that names it can't be followed, so it says so.
 */
export const modeRenamed = (
	design: Design,
	from: string,
	to: string | null,
): ReadonlyArray<Change> | string => {
	const layers = design.layers.filter((layer) => !layer.deleted)
	for (const layer of layers) {
		for (const prop of layer.props ?? []) {
			const option =
				prop._tag === "Choice"
					? prop.options.find((each) =>
							Object.values(each.parts).some((part) => part.styles?.["mode"] === from),
						)
					: undefined
			if (option !== undefined) {
				return `The ${option.name} choice of ${prop.name} is drawn in this mode. Change the choice first.`
			}
		}
	}
	return [
		...design.tokens.flatMap((token): ReadonlyArray<Change> => {
			const value = token.deleted ? undefined : valueIn(token, from)
			return value === undefined
				? []
				: [
						{
							_tag: "SetToken",
							token: token.name,
							value: token.value,
							...saidByMode({ [from]: null, ...(to !== null && { [to]: value }) }),
						},
					]
		}),
		...layers.flatMap((layer): ReadonlyArray<Change> => [
			...(layer.styles["mode"] === from
				? [{ _tag: "SetStyle" as const, layer: layer.id, prop: "mode", value: to }]
				: []),
			...Object.entries(layer.parts ?? {}).flatMap(([part, change]) =>
				change.styles?.["mode"] === from
					? [{ _tag: "SetPartStyle" as const, layer: layer.id, part, prop: "mode", value: to }]
					: [],
			),
		]),
	]
}
