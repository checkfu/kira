import { piecesIn, restyled, Run, RUN_PROPS, without } from "@kira/board/Runs"
import type { Part, Rich } from "@kira/board/Runs"
import { Component } from "effect/ui"
import { Effect, Schema } from "effect"
import { ownerOf } from "@kira/board/Instances"
import { AppCommand } from "../AppCommand.ts"
import type { Change } from "./DesignPageRead.ts"
import type { Mode } from "./Mode.ts"
import type { Layer } from "./Stage.ts"
import { drawText } from "./TextDom.ts"
import type { TextMark } from "./TextMarks.ts"
import { isBold } from "./Keys.ts"

/**
 * Drawing part of a text differently from the rest of it. While some of a text's words are
 * picked, what sets a text's type or color sets it on those words alone; with none picked it is
 * set on the whole text, and what its parts had of their own for it goes.
 */

/** The text being typed in: what it holds as typed so far, and the part of it picked, if only a part is. */
export interface Typed {
	readonly layer: Layer
	readonly rich: Rich
	readonly part: Part | null
}

/**
 * The text being typed in, when parts of it may be drawn differently: a text of the canvas, not
 * one an instance has its own words for. `layers` are as the page draws them.
 */
export const typedIn = (mode: Mode, layers: ReadonlyArray<Layer>): Typed | null => {
	if (mode._tag !== "Typing" || mode.layer !== ownerOf(mode.layer)) {
		return null
	}
	const layer = layers.find((each) => each.id === mode.layer)
	if (layer === undefined) {
		return null
	}
	const rich: Rich =
		mode.words === undefined
			? { content: layer.content, runs: layer.runs }
			: { content: mode.words, runs: mode.runs }
	const from = Math.min(mode.part?.from ?? 0, rich.content.length)
	const to = Math.min(mode.part?.to ?? 0, rich.content.length)
	// every word picked is the text itself: what is set then is the text's own
	const whole = from === 0 && to === rich.content.length
	return { layer, rich, part: from < to && !whole ? { from, to } : null }
}

/** The edit that gives a text its words, and how parts of them are drawn. */
export const wordsSet = (layer: string, { content, runs }: Rich): Change => ({
	_tag: "SetLayer",
	layer,
	slot: "content",
	value: content,
	...(runs !== undefined && { runs }),
})

/** How a text draws the breaks in its words; one that says nothing draws them as spaces. */
const BREAKING: ReadonlyMap<string, string> = new Map([
	["", "pre-wrap"],
	["normal", "pre-wrap"],
	["nowrap", "pre"],
])

/** The edit that keeps the words typed in a text: with a line broken in them, it is drawn broken. */
export const wordsTypedIn = (text: Layer, rich: Rich): ReadonlyArray<Change> => {
	const value = rich.content.includes("\n")
		? BREAKING.get(text.styles["white-space"] ?? "")
		: undefined
	return [
		wordsSet(text.id, rich),
		...(value === undefined
			? []
			: [{ _tag: "SetStyle" as const, layer: text.id, prop: "white-space", value }]),
	]
}

/** What an edit comes to: what is sent, and the text being typed as it is then drawn, if it changes. */
export interface Divided {
	readonly sent: ReadonlyArray<Change>
	readonly rich: Rich | null
}

/**
 * An edit with what it sets of a text's type and color put where it belongs: on the part of the
 * text picked, or on the whole text and over what its parts had.
 */
export const divided = (
	changes: ReadonlyArray<Change>,
	layers: ReadonlyArray<Layer>,
	typed: Typed | null,
): Divided => {
	const onPart: Array<readonly [string, string | null]> = []
	const sent: Array<Change> = []
	const whole = new Map<string, Array<string>>()
	const worded = new Set(
		changes.flatMap((change) =>
			change._tag === "SetLayer" && change.slot === "content" ? [change.layer] : [],
		),
	)
	for (const change of changes) {
		if (change._tag !== "SetStyle" || !RUN_PROPS.has(change.prop)) {
			// a fill takes off what the text does not have: with a part picked, that is nothing to send
			const idle =
				typed?.part !== null &&
				typed?.part !== undefined &&
				change._tag === "SetStyle" &&
				change.layer === typed.layer.id &&
				change.value === null &&
				typed.layer.styles[change.prop] === undefined
			if (!idle) {
				sent.push(change)
			}
			continue
		}
		if (typed !== null && typed.part !== null && change.layer === typed.layer.id) {
			onPart.push([change.prop, change.value])
			continue
		}
		sent.push(change)
		whole.set(change.layer, [...(whole.get(change.layer) ?? []), change.prop])
	}
	let rich: Rich | null = null
	if (typed !== null && typed.part !== null && onPart.length > 0) {
		rich = restyled(typed.rich, typed.part, onPart, typed.layer.styles)
	}
	for (const [id, props] of whole) {
		const runs =
			typed?.layer.id === id ? typed.rich.runs : layers.find((each) => each.id === id)?.runs
		const layer = layers.find((each) => each.id === id)
		if (
			layer === undefined ||
			worded.has(id) ||
			!(runs ?? []).some((run) => props.some((prop) => prop in run.styles))
		) {
			continue
		}
		if (typed?.layer.id === id) {
			rich = without(typed.rich, props)
		} else {
			sent.push(wordsSet(id, without({ content: layer.content, runs: layer.runs }, props)))
		}
	}
	return { sent, rich }
}

/** The property a mark sets on the words picked: taken off once every one of them has it. */
export const marked = (typed: Typed, mark: TextMark): readonly [string, string] => {
	const all = piecesIn(typed.rich, typed.part ?? { from: 0, to: typed.rich.content.length })
	const every = (prop: string, has: (value: string | undefined) => boolean) =>
		all.length > 0 && all.every(({ styles }) => has(styles.get(prop) ?? typed.layer.styles[prop]))
	switch (mark) {
		case "bold":
			return ["font-weight", every("font-weight", isBold) ? "400" : "700"]
		case "italic":
			return [
				"font-style",
				every("font-style", (value) => value === "italic") ? "normal" : "italic",
			]
		case "underline":
			return [
				"text-decoration-line",
				every("text-decoration-line", (value) => value?.includes("underline") === true)
					? "none"
					: "underline",
			]
	}
}

/** A text as the inspector shows it, and the properties its words, or those picked, differ in. */
export interface Shown {
	readonly layer: Layer
	readonly mixed: ReadonlySet<string>
}

/**
 * A layer as the inspector shows it: a text with how the words picked are drawn, or all of them
 * with none picked. What they differ in is left unset, and named in `mixed`.
 */
export const shownAs = (layer: Layer, typed: Typed | null): Shown => {
	const on = typed !== null && typed.layer.id === layer.id ? typed : null
	const rich: Rich = on?.rich ?? { content: layer.content, runs: layer.runs }
	if (layer.kind !== "text" || rich.runs === undefined) {
		return { layer, mixed: new Set() }
	}
	const pieces = piecesIn(rich, on?.part ?? { from: 0, to: rich.content.length })
	const styles = { ...layer.styles }
	const mixed = new Set<string>()
	for (const prop of RUN_PROPS) {
		const values = new Set(
			pieces.map((piece) => piece.styles.get(prop) ?? layer.styles[prop] ?? ""),
		)
		const [only = ""] = values
		if (values.size > 1) {
			mixed.add(prop)
		}
		if (values.size > 1 || only === "") {
			delete styles[prop]
		} else {
			styles[prop] = only
		}
	}
	return { layer: { ...layer, styles }, mixed }
}

/** Draws the text being typed as the page now has it, where the caret is in it. */
export const DrawText = AppCommand.make(
	"design/DrawText",
	{
		args: {
			layer: Schema.String,
			content: Schema.String,
			runs: Schema.optional(Schema.Array(Run)),
			part: Schema.NullOr(Schema.Struct({ from: Schema.Int, to: Schema.Int })),
		},
	},
	({ layer, content, runs, part }) =>
		Effect.sync(() => {
			// a page being tested has no document to draw in
			if (typeof document !== "undefined") {
				drawText(layer, { content, runs }, part)
			}
			return Component.noop
		}),
)
