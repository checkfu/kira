import { childrenIndex } from "@kira/board/Canvas"
import type { Canvas, Layer } from "@kira/board/Canvas"
import { drawnOf, ownerOf, pathOf } from "@kira/board/Instances"
import { Schema } from "effect"

export const Trial = Schema.Struct({
	frame: Schema.String,
	instance: Schema.String,
	master: Schema.String,
	prop: Schema.String,
	value: Schema.String,
	other: Schema.String,
})
export type Trial = typeof Trial.Type

// Change just the input to the renderer. A nested instance gets its value from the
// outer instance's parts, so its component and the other instances stay untouched.
const withValue = (canvas: Canvas, trial: Trial): Canvas => {
	const id = ownerOf(trial.instance)
	const owner = canvas.layers.get(id)
	if (!owner) {
		return canvas
	}
	const layers = new Map(canvas.layers)
	if (id === trial.instance) {
		layers.set(id, { ...owner, given: new Map(owner.given).set(trial.prop, trial.value) })
	} else {
		const path = pathOf(trial.instance, id)
		const parts = new Map(owner.parts)
		const part = parts.get(path)
		parts.set(path, { ...part, given: new Map(part?.given).set(trial.prop, trial.value) })
		layers.set(id, { ...owner, parts })
	}
	return { ...canvas, layers }
}

/** A canvas with one of its frames drawn in a mode, whichever it is in; as it is with none. */
export const inMode = (canvas: Canvas, frame: string, mode: string | undefined): Canvas => {
	const layer = canvas.layers.get(frame)
	return mode === undefined || layer === undefined
		? canvas
		: {
				...canvas,
				layers: new Map(canvas.layers).set(frame, {
					...layer,
					styles: new Map(layer.styles).set("mode", mode),
				}),
			}
}

export const tryChoices = (canvas: Canvas, frame: string, trial?: Trial) => {
	const drawn = drawnOf(canvas, frame)
	const children = childrenIndex(drawn.layers.values())
	const choices: Array<{ label: string; trial: Trial }> = []
	const visit = (layer: Layer) => {
		if (layer.hidden || layer.deleted || layer.link) {
			return
		}
		const master = layer.master === null ? undefined : canvas.layers.get(layer.master)
		if (master?.component && !master.deleted) {
			for (const prop of master.props) {
				if (prop._tag !== "Choice" || prop.options.length !== 2) {
					continue
				}
				const [a, b] = prop.options
				if (!a || !b || a.id === b.id) {
					continue
				}
				const value = layer.given.get(prop.id) ?? prop.default
				if (value !== a.id && value !== b.id) {
					continue
				}
				choices.push({
					label: `${layer.name || master.name} · ${prop.name}`,
					trial: {
						frame,
						instance: layer.id,
						master: master.id,
						prop: prop.id,
						value,
						other: value === a.id ? b.id : a.id,
					},
				})
			}
		}
		for (const child of children.get(layer.id) ?? []) {
			visit(child)
		}
	}
	const root = drawn.layers.get(frame)
	if (root) {
		visit(root)
	}
	const selected = choices.findIndex(
		({ trial: t }) =>
			trial?.frame === frame &&
			trial.instance === t.instance &&
			trial.master === t.master &&
			trial.prop === t.prop &&
			((trial.value === t.value && trial.other === t.other) ||
				(trial.value === t.other && trial.other === t.value)),
	)
	const active = selected === -1 ? undefined : trial
	const property = active
		? canvas.layers.get(active.master)?.props.find((p) => p.id === active.prop)
		: undefined
	const option =
		property?._tag === "Choice"
			? property.options.find((o) => o.id === active?.value)?.name
			: undefined
	return { choices, selected, active, option, canvas: active ? withValue(canvas, active) : canvas }
}
export type PresentationChoices = ReturnType<typeof tryChoices>
