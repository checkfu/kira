import { Predicate } from "effect"

/**
 * How a layer looks while it is pointed at, focused, pressed or disabled, and a control while it is
 * checked or shows its placeholder.
 *
 * A state's look is more of the layer's own styles, each named with its state before it:
 * `hover:background-color`. So a component's instances, its choices, undo, versions and copies carry
 * it as they carry any other style. A name with a state no one here knows is kept and not drawn.
 *
 * A frame is pressed when its `press` style says so. It is not CSS: it says the frame is a button,
 * or a disabled one, and is held among the styles so that a choice or an instance can change it. What
 * is inside a button shows the button's states, not its own: a label changes when its button is
 * pointed at.
 */

/**
 * In the order they win: disabled over pressed, over focus, over hover. The first two are a control's
 * (Control.ts): how its placeholder looks, and how it looks while it is checked.
 */
export const STATES = ["placeholder", "checked", "hover", "focus", "pressed", "disabled"] as const
export type State = (typeof STATES)[number]

type Styles = Iterable<readonly [string, string]>

/** What a style's name says: the property, and the state it is for, when it is for one. */
export const readKey = (key: string): { readonly state?: State; readonly prop: string } => {
	const state = STATES.find((each) => key.startsWith(`${each}:`))
	return state === undefined ? { prop: key } : { state, prop: key.slice(state.length + 1) }
}

/** The name a property goes by in a state. */
export const inKey = (state: State, prop: string): string => `${state}:${prop}`

/** What a layer is, not how it looks: the same in every state. */
export const SAME_IN_ALL: ReadonlySet<string> = new Set(["press", "mode", "color-scheme"])

/** Whether a style is CSS as it is named: not a state's, nor what only the canvas reads. */
export const isPlain = (key: string): boolean =>
	key !== "press" && key !== "mode" && !key.includes(":")

/** A layer's styles as CSS. A frame that names its mode is dark or light by it, unless it says which. */
export const plain = (styles: Styles): Map<string, string> => {
	const all = new Map(styles)
	const mode = all.get("mode")
	return new Map(
		[
			...(mode === undefined
				? []
				: [["color-scheme", mode === "dark" ? "dark" : "light"] as const]),
			...all,
		].filter(([key]) => isPlain(key)),
	)
}

/** What a state changes, by property. */
export const changedIn = (styles: Styles, state: State): Map<string, string> =>
	new Map(
		[...styles].flatMap(([key, value]) => {
			const read = readKey(key)
			return read.state === state ? [[read.prop, value] as const] : []
		}),
	)

/** A layer's styles while it is in a state, its other states still said. */
export const shownIn = (styles: Styles, state: State): Map<string, string> => {
	const all = [...styles]
	return new Map([...all, ...changedIn(all, state)])
}

/** What the walk up from a layer reads of each frame. */
interface Pressable {
	readonly id: string
	readonly kind: string
	readonly parent: string | null
	readonly styles: ReadonlyMap<string, string> | Readonly<Record<string, string>>
}

/** The engine holds a layer's styles as a map, a page as it was told them. */
const isMapped = (styles: Pressable["styles"]): styles is ReadonlyMap<string, string> =>
	Predicate.isMap(styles)

const styleOf = ({ styles }: Pressable, prop: string): string | undefined =>
	isMapped(styles) ? styles.get(prop) : styles[prop]

/** Whether a layer is a button, and whether it is a disabled one. */
export const pressOf = (layer: Pressable): "button" | "disabled" | undefined => {
	const press = layer.kind === "frame" ? styleOf(layer, "press") : undefined
	return press === "button" || press === "disabled" ? press : undefined
}

/**
 * The button a layer is, or is in: whose states it shows. A button holds no other button, so of two
 * it is the outer one.
 */
export const buttonOf = <L extends Pressable>(
	layer: L,
	find: (id: string) => L | undefined,
): L | undefined => {
	let button: L | undefined
	const seen = new Set<string>()
	for (let at: L | undefined = layer; at !== undefined && !seen.has(at.id);) {
		seen.add(at.id)
		button = pressOf(at) === undefined ? button : at
		at = at.parent === null ? undefined : find(at.parent)
	}
	return button
}

/** The button each layer is in, of those written with `root`: what holds it is not. */
export const buttonsIn =
	<L extends Pressable>(layers: ReadonlyMap<string, L>, root: L) =>
	(layer: L): L | undefined =>
		buttonOf(layer, (id) => (id === root.parent ? undefined : layers.get(id)))

/** When a browser shows each state: a disabled button is only ever disabled. */
const WHEN = {
	placeholder: "::placeholder",
	checked: ":checked",
	hover: ":hover:not(:disabled)",
	focus: ":focus-visible",
	pressed: ":active:not(:disabled)",
	disabled: ":disabled",
} as const satisfies Record<State, string>

/** What a button looks like of its own in a browser, taken off: its styles are its whole look. */
const BARE =
	"all: unset; outline: revert; box-sizing: border-box; display: grid; align-content: start;"

/**
 * The style sheet that draws a layer's states, and what is in it, on HTML that carries the rest
 * inline: "" when nothing in it has any. `named` is the selector a layer's element is found by.
 */
export const stateRules = <L extends Pressable & { readonly styles: ReadonlyMap<string, string> }>(
	layers: ReadonlyArray<L>,
	button: (layer: L) => L | undefined,
	named: (layer: L) => string,
): string =>
	[
		...layers.flatMap((layer) => (button(layer) === layer ? [`${named(layer)} { ${BARE} }`] : [])),
		// a state's rules follow all of the one before it, and all weigh the same: the later wins
		...STATES.flatMap((state) =>
			layers.flatMap((layer) => {
				const changed = changedIn(layer.styles, state)
				const from = button(layer) ?? layer
				if (changed.size === 0) {
					return []
				}
				const at =
					state === "placeholder"
						? // a part of the element, which :where can't hold
							`${named(layer)}${WHEN[state]}`
						: from === layer
							? `${named(layer)}:where(${WHEN[state]})`
							: `:where(${named(from)}${WHEN[state]}) ${named(layer)}`
				const said = [...changed].map(([prop, value]) => `${prop}: ${value} !important;`)
				return [`${at} { ${said.join(" ")} }`]
			}),
		),
	].join("\n")
