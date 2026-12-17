import { DesignPageSpec } from "./DesignPageSpec.ts"
import { scopeOf } from "./DesignPageScope.ts"
import type { PageUpdate } from "./DesignPageScope.ts"
import type { PropDef } from "@kira/board/Canvas"
import type { Layer } from "./StageTypes.ts"

// A component's props, authored here: a layer of the component is made a prop (its menu offers
// the kinds that fit it), and the component's own list renames, deletes, and sets defaults.
// Every edit writes the whole definitions, so names stay unique and paths are checked whole.

/** The component a layer belongs to: the nearest frame up that is one, or none. */
const componentOf = (layers: ReadonlyArray<Layer>, layer: string | null): string | null => {
	let at = layer
	while (at !== null) {
		const held = layers.find((each) => each.id === at)
		if (held === undefined) {
			return null
		}
		if (held.component) {
			return held.id
		}
		at = held.parent
	}
	return null
}

/** A prop name from a layer's name: lower camel, unique among the names the component has. */
const camelCase = (what: string): string =>
	what
		.split(/[^A-Za-z0-9]+/u)
		.filter((word) => word !== "")
		.map((word, at) =>
			at === 0 ? word.toLowerCase() : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase(),
		)
		.join("") || "prop"

const nameFor = (defs: ReadonlyArray<PropDef>, what: string): string => {
	const base = camelCase(what)
	let name = base
	for (let n = 2; defs.some((each) => each.name === name); n += 1) {
		name = `${base}${n}`
	}
	return name
}

const withDefs = (
	$: PageUpdate,
	component: string,
	next: (defs: ReadonlyArray<PropDef>) => ReadonlyArray<PropDef> | null,
) => {
	const { made, layers, edit } = scopeOf($)
	const held = layers.find((each) => each.id === component)
	if (held === undefined || !held.component) {
		return $.model
	}
	const defs = next(held.props ?? [])
	return defs === null || defs === held.props
		? $.model
		: edit([
				{
					_tag: "SetLayer",
					layer: component,
					slot: "props",
					value: JSON.stringify(defs),
				},
			]).evolve({ made })
}

/** The bound layer a kind of prop is made from, as its definition. */
const definitionFor = (
	kind: "text" | "toggle" | "swap" | "picture",
	id: string,
	name: string,
	layer: string,
): PropDef => {
	switch (kind) {
		case "toggle":
			return { _tag: "Toggle", id, name, layers: [layer], shown: true }
		case "swap":
			return { _tag: "Swap", id, name, layer, among: [] }
		case "picture":
			return { _tag: "Picture", id, name, layer }
		default:
			return { _tag: "Text", id, name, layer }
	}
}

export const propsUpdates = {
	ClickedMakeProp: DesignPageSpec.update(
		"ClickedMakeProp",
		(
			$,
			{ layer: bound, kind }: { layer: string; kind: "text" | "toggle" | "swap" | "picture" },
		) => {
			const { minted, layers } = scopeOf($)
			const component = componentOf(layers, bound)
			const held = layers.find((each) => each.id === component)
			if (component === null || held === undefined) {
				return $.model
			}
			const id = `prop-${minted}`
			const name = nameFor(held.props ?? [], layers.find((each) => each.id === bound)?.name ?? "")
			const def = definitionFor(kind, id, name, bound)
			return withDefs($, component, (defs) => [...defs, def])
		},
	),
	RenamedProp: DesignPageSpec.update(
		"RenamedProp",
		($, { component, prop, name }: { component: string; prop: string; name: string }) =>
			withDefs($, component, (defs) =>
				defs.some((each) => each.id === prop) &&
				name !== "" &&
				!defs.some((each) => each.name === name)
					? defs.map((each): PropDef => (each.id === prop ? { ...each, name } : each))
					: null,
			),
	),
	ClickedDeleteProp: DesignPageSpec.update(
		"ClickedDeleteProp",
		($, { component, prop }: { component: string; prop: string }) =>
			withDefs($, component, (defs) =>
				defs.some((each) => each.id === prop) ? defs.filter((each) => each.id !== prop) : null,
			),
	),
	ClickedMakeDefault: DesignPageSpec.update(
		"ClickedMakeDefault",
		($, { component, prop, option }: { component: string; prop: string; option: string }) =>
			withDefs($, component, (defs) =>
				defs.map((each) =>
					each.id === prop &&
					each._tag === "Choice" &&
					each.options.some((one) => one.id === option)
						? { ...each, default: option }
						: each,
				),
			),
	),
	ClickedAddOption: DesignPageSpec.update(
		"ClickedAddOption",
		($, { component, prop }: { component: string; prop: string }) => {
			const { minted } = scopeOf($)
			return withDefs($, component, (defs) =>
				defs.map((each) =>
					each.id === prop && each._tag === "Choice"
						? {
								...each,
								options: [
									...each.options,
									{
										id: `opt-${prop}-${minted}`,
										name: `Option ${each.options.length + 1}`,
										parts: {},
									},
								],
							}
						: each,
				),
			)
		},
	),
	RenamedOption: DesignPageSpec.update(
		"RenamedOption",
		(
			$,
			{
				component,
				prop,
				option,
				name,
			}: { component: string; prop: string; option: string; name: string },
		) =>
			withDefs($, component, (defs) =>
				name === ""
					? null
					: defs.map((each) =>
							each.id === prop && each._tag === "Choice"
								? {
										...each,
										options: each.options.map((one) =>
											one.id === option ? { ...one, name } : one,
										),
									}
								: each,
						),
			),
	),
	PickedVariant: DesignPageSpec.update(
		"PickedVariant",
		($, { component, prop, option }: { component: string; prop: string; option: string | null }) =>
			option === null
				? $.evolve({ editing: undefined })
				: $.evolve({ editing: { component, prop, option } }),
	),
	ClickedDeleteOption: DesignPageSpec.update(
		"ClickedDeleteOption",
		($, { component, prop, option }: { component: string; prop: string; option: string }) =>
			withDefs($, component, (defs) =>
				defs.map((each) => {
					if (each.id !== prop || each._tag !== "Choice" || each.options.length < 2) {
						return each
					}
					const options = each.options.filter((one) => one.id !== option)
					return {
						...each,
						options,
						default: each.default === option ? (options[0]?.id ?? "") : each.default,
					}
				}),
			),
	),
}
