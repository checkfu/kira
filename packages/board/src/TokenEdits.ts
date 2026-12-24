import { applyAll, empty, frameMode, TEXT_STYLE_PARTS } from "./Canvas.ts"
import { engineLayer } from "./Designs.ts"
import { drawnCanvas, ownerOf, pathOf } from "./Instances.ts"
import { sameRuns } from "./Runs.ts"
import type { Run } from "./Runs.ts"
import type { CanvasChange, CanvasEdited } from "./Designs.ts"
import { renamedIn, spelledOut } from "./TokenKinds.ts"

// What renaming or deleting a token does to the rest of a design, as edits: the Theme tab and the
// door share these, so a layer that names a token never ends up drawing nothing.

type Change = typeof CanvasChange.Type
type Design = Pick<CanvasEdited, "pages" | "layers" | "tokens" | "textStyles">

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
	now: (css: string) => string,
	inDark = now,
	dark: (id: string) => boolean = () => false,
): ReadonlyArray<Change> => [
	...design.tokens.flatMap((each): ReadonlyArray<Change> => {
		const value = now(each.value)
		const dark = inDark(each.dark ?? each.value)
		const changed = each.dark === undefined ? dark !== value : dark !== each.dark
		return each.deleted || each.name === token || (value === each.value && !changed)
			? []
			: [{ _tag: "SetToken", token: each.name, value, ...(changed && { dark }) }]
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
		const replace = dark(layer.id) ? inDark : now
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

/**
 * The edit that gives a token another name: the token under it, everything in the design that
 * named the old one naming the new, and the old one gone, as one undo.
 */
export const tokenRenamed = (design: Design, from: string, to: string): ReadonlyArray<Change> => {
	const token = design.tokens.find((each) => each.name === from && !each.deleted)
	return token === undefined
		? []
		: [
				{
					_tag: "SetToken",
					token: to,
					value: token.value,
					...(token.dark !== undefined && { dark: token.dark }),
					description: token.description ?? "",
				},
				...restated(design, from, (css) => renamedIn(css, from, to)),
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
	const light = (css: string) => spelledOut(css, name, token.value)
	const dark = (css: string) => spelledOut(css, name, token.dark ?? token.value)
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
						Object.values(part.styles ?? {}).some((value) => light(value) !== value) ||
						!sameRuns(part.runs, rewritten(part.runs, light))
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
	}
	const before = drawnCanvas(stored)
	const isDark = (id: string) => {
		const layer = before.layers.get(id)
		return layer !== undefined && frameMode(before, layer) === "dark"
	}
	const edits = [...restated(design, name, light, dark, isDark)]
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
			const replace = isDark(layer.id) ? dark : light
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
					return "This token colors shared rich text in both light and dark frames. Change the text color before deleting it."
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
	return [...edits, { _tag: "SetToken", token: name, value: null }]
}
