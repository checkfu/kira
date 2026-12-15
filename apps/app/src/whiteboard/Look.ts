import type { Html, HtmlSubscription } from "effect/ui/html"
import { applyChanges } from "../ui/uicontext/components/canvas/Scene.ts"
import type { CanvasChange, Shape } from "../ui/uicontext/components/canvas/Scene.ts"
import type { DrawStyle } from "../ui/uicontext/components/canvas/Viewport.ts"
import {
	applyPick,
	styleOf,
	styleRows,
	styleTargets,
} from "../ui/uicontext/components/whiteboard/style.ts"
import type { StylePick } from "../ui/uicontext/components/whiteboard/style.ts"

// A look copied from one shape and put on others: the picks the look panel offers for that shape,
// at the values it shows there, put on the picked shapes as if each were picked in the panel, all
// in one step.

/**
 * The keys that copy a look and paste it: the board hears them and the keys sheet says them, both
 * from here. Matched by the key's place, as on a Mac Alt turns C into ç.
 */
export const LOOK_KEYS = [
	{ keys: ["mod+alt+c"], code: "KeyC", does: "Copy the look", look: "copy" },
	{ keys: ["mod+alt+v"], code: "KeyV", does: "Paste the copied look", look: "paste" },
] as const

/**
 * Which look key was pressed: Mod and Alt held, not Shift, and not typing, held down or behind a
 * dialog. Whether the default was cancelled is not asked: the canvas cancels it for every Mod+C,
 * Alt held or not, and does nothing with Mod+Alt+C.
 */
export const lookKeyOf = (payload: HtmlSubscription.GlobalPayload<Html.KeyPayload>) =>
	payload.ctrl !== payload.meta &&
	payload.alt &&
	!payload.shift &&
	!payload.editable &&
	!payload.composing &&
	!payload.repeat &&
	!payload.modal
		? LOOK_KEYS.find((each) => each.code === payload.code)?.look
		: undefined

/** The pick, when its row is offered. */
const when = (offered: boolean, pick: StylePick): ReadonlyArray<StylePick> =>
	offered ? [pick] : []

/**
 * The look of the first picked shape, as the picks that give it: a row the panel shows for that
 * shape, at the value it shows. Nothing with nothing picked, or a shape with no look of its own.
 */
export const lookOf = (
	style: DrawStyle,
	shapes: ReadonlyArray<Shape>,
	selection: ReadonlyArray<string>,
): ReadonlyArray<StylePick> => {
	const shape = shapes.find((each) => each.id === selection[0])
	if (shape === undefined) {
		return []
	}
	const reached = styleTargets(shapes, [shape.id])
	const rows = styleRows("select", [shape], reached)
	const value = styleOf(style, [shape], reached)
	return [
		...when(rows.stroke, { _tag: "stroke", color: value.stroke }),
		...when(rows.background, { _tag: "background", color: value.fill }),
		...when(rows.background && value.fill !== null, {
			_tag: "fillStyle",
			fillStyle: value.fillStyle ?? "solid",
		}),
		...when(rows.sticky, { _tag: "sticky", color: value.sticky }),
		...when(rows.strokeWidth, { _tag: "strokeWidth", width: value.strokeWidth }),
		...when(rows.dash, { _tag: "dash", dash: value.dash }),
		...when(rows.roughness, { _tag: "roughness", roughness: value.roughness ?? 1 }),
		...when(rows.edges, { _tag: "edges", edges: value.edges ?? "round" }),
		...when(rows.arrow, { _tag: "route", route: value.route }),
		...when(rows.heads, { _tag: "startHead", head: value.startHead ?? "none" }),
		...when(rows.heads, { _tag: "endHead", head: value.endHead ?? "arrow" }),
		...(value.font === undefined ? [] : when(rows.font, { _tag: "font", font: value.font })),
		...when(rows.font, { _tag: "fontSize", size: value.fontSize }),
		...when(rows.align, { _tag: "align", align: value.align ?? "left" }),
		...when(rows.valign, { _tag: "valign", valign: value.valign ?? "middle" }),
		...when(rows.any, { _tag: "opacity", opacity: value.opacity ?? 1 }),
	]
}

/**
 * A copied look put on the picked shapes, each of its picks as the panel puts one on (`applyPick`),
 * each after the one before: the style new shapes take after it, and the changes, for one step.
 */
export const withLook = (
	style: DrawStyle,
	shapes: ReadonlyArray<Shape>,
	selection: ReadonlyArray<string>,
	look: ReadonlyArray<StylePick>,
) =>
	look.reduce<{
		readonly style: DrawStyle
		readonly shapes: ReadonlyArray<Shape>
		readonly changes: ReadonlyArray<CanvasChange>
	}>(
		(put, pick) => {
			const result = applyPick(put.style, put.shapes, selection, pick)
			return {
				style: result.style,
				shapes: applyChanges(put.shapes, result.changes),
				changes: [...put.changes, ...result.changes],
			}
		},
		{ style, shapes, changes: [] },
	)
