import { fontsOf, layersIn, pagesOf, tokensFor, tokensOf } from "@kira/board/Canvas"
import type { Canvas, Layer } from "@kira/board/Canvas"
import { layerHtml } from "@kira/board/CanvasHtml"
import { Schema } from "effect"

export const ChangeList = Schema.Struct({
	tokens: Schema.Array(Schema.String),
	frames: Schema.Array(
		Schema.Struct({
			id: Schema.String,
			name: Schema.String,
			renamedFrom: Schema.NullOr(Schema.String),
			change: Schema.Literals(["Added", "Removed", "Changed"]),
		}),
	),
})

const nameOf = (layer: Layer | undefined) => layer?.name || "Untitled frame"

const tops = (canvas: Canvas) =>
	new Map(
		pagesOf(canvas)
			.flatMap((page) => layersIn(canvas, { page: page.id }))
			.filter((layer) => layer.kind === "frame" && !layer.hidden)
			.map((layer) => [layer.id, layer]),
	)
const values = (canvas: Canvas) =>
	new Map(
		tokensOf(canvas).map((token) => [
			token.name,
			JSON.stringify([token.value, token.dark, token.modes]),
		]),
	)

// Compare the expanded instance and only the definitions its styles transitively reference.
const appearance = (canvas: Canvas, layer: Layer) => {
	const values = new Map(
		tokensFor(canvas, layer).map((token) => [
			token.name,
			// a frame within it may be drawn in any of the modes
			JSON.stringify([token.value, token.dark, token.modes]),
		]),
	)
	const html = layerHtml(canvas, layer, { pictures: true })
	const used = new Map<string, string | undefined>()
	const collect = (text: string) => {
		for (const match of text.matchAll(/var\(\s*--([\w-]+)/gu)) {
			const name = match[1]
			if (name !== undefined && !used.has(name)) {
				used.set(name, values.get(name))
			}
		}
	}
	collect(html)
	for (const value of used.values()) {
		if (value !== undefined) {
			collect(value)
		}
	}
	return JSON.stringify([
		html,
		[...used],
		fontsOf(canvas).filter((font) => html.includes(font.family)),
	])
}

export const frameChanges = (before: Canvas, after: Canvas): typeof ChangeList.Type => {
	const from = tops(before)
	const to = tops(after)
	const old = values(before)
	const now = values(after)
	const frames: Array<(typeof ChangeList.Type)["frames"][number]> = []
	for (const id of new Set([...from.keys(), ...to.keys()])) {
		const a = from.get(id)
		const b = to.get(id)
		if (a !== undefined && b !== undefined && appearance(before, a) === appearance(after, b)) {
			continue
		}
		frames.push({
			id,
			name: nameOf(b ?? a),
			renamedFrom: a && b && nameOf(a) !== nameOf(b) ? nameOf(a) : null,
			change: a === undefined ? "Added" : b === undefined ? "Removed" : "Changed",
		})
	}
	return {
		frames,
		tokens: [...new Set([...old.keys(), ...now.keys()])].filter(
			(name) => old.get(name) !== now.get(name),
		),
	}
}
