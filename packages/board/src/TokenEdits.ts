import { TEXT_STYLE_PARTS } from "./Canvas.ts"
import type { CanvasChange, CanvasEdited } from "./Designs.ts"
import { renamedIn, spelledOut } from "./TokenKinds.ts"

// What renaming or deleting a token does to the rest of a design, as edits: the Theme tab and the
// door share these, so a layer that names a token never ends up drawing nothing.

type Change = typeof CanvasChange.Type
type Design = Pick<CanvasEdited, "pages" | "layers" | "tokens" | "textStyles">

/** The edits that have everything in the design but the token itself say what `now` makes of it. */
const restated = (
	design: Design,
	token: string,
	now: (css: string) => string,
	inDark = now,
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
		const runs = layer.runs?.map((run) => ({
			...run,
			styles: Object.fromEntries(
				Object.entries(run.styles).map(([prop, value]) => [prop, now(value)] as const),
			),
		}))
		return [
			...Object.entries(layer.styles).flatMap(([prop, value]) =>
				now(value) === value
					? []
					: [{ _tag: "SetStyle" as const, layer: layer.id, prop, value: now(value) }],
			),
			...(JSON.stringify(runs) === JSON.stringify(layer.runs)
				? []
				: [
						{
							_tag: "SetLayer" as const,
							layer: layer.id,
							slot: "content" as const,
							value: layer.content,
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

/** The edit that takes a token away: what named it looks as it did, with the value as its own. */
export const tokenDeleted = (design: Design, name: string): ReadonlyArray<Change> => {
	const token = design.tokens.find((each) => each.name === name && !each.deleted)
	return token === undefined
		? []
		: [
				...restated(
					design,
					name,
					(css) => spelledOut(css, name, token.value),
					(css) => spelledOut(css, name, token.dark ?? token.value),
				),
				{ _tag: "SetToken", token: name, value: null },
			]
}
