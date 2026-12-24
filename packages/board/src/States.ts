import { Predicate } from "effect"

/**
 * How a layer looks while it is pointed at, focused, pressed or disabled, and a control while it is
 * checked or shows its placeholder.
 *
 * A state's look is more of the layer's own styles, each named with its state before it:
 * `hover:background-color`. So a component's instances, its choices, undo, versions and copies carry
 * it as they carry any other style. A name with a state no one here knows is kept and not drawn.
 * A look from a width up is named the same way, `wide-md:gap`, alone or with a state (Widths.ts).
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

/** A width a style is for, and from there up: a breakpoint token's short name, or pixels (Widths.ts). */
export type Width = string

/** When a style counts: in a state, from a width up, both or always. */
export interface When {
	readonly state?: State | undefined
	readonly width?: Width | undefined
}

const WIDE = /^wide-([a-z0-9]+(?:-[a-z0-9]+)*)(?:\+([a-z]+))?:/u

/** What a style's name says: the property, and the state and the width it is for, when it is. */
export const readKey = (key: string): When & { readonly prop: string } => {
	const wide = WIDE.exec(key)
	if (wide === null) {
		const state = STATES.find((each) => key.startsWith(`${each}:`))
		return state === undefined ? { prop: key } : { state, prop: key.slice(state.length + 1) }
	}
	const [start, width, named] = wide
	const state = STATES.find((each) => each === named)
	const prop = key.slice(start.length)
	return named === undefined
		? { width, prop }
		: state === undefined
			? { prop: key }
			: { width, state, prop }
}

/** The name a property goes by in a state, from a width up, or both. */
export const inKey = ({ state, width }: When, prop: string): string =>
	width === undefined
		? state === undefined
			? prop
			: `${state}:${prop}`
		: `wide-${width}${state === undefined ? "" : `+${state}`}:${prop}`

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

/** What a state changes, by property; with a width, what the state changes from there up. */
export const changedIn = (
	styles: Styles,
	state: State | undefined,
	width?: Width,
): Map<string, string> =>
	new Map(
		[...styles].flatMap(([key, value]) => {
			const read = readKey(key)
			return read.state === state && read.width === width ? [[read.prop, value] as const] : []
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
 * The style sheet that draws a layer's states, what it changes with the width, and what is in it, on HTML
 * that carries the rest inline: "" when nothing in it has any. `named` is the selector a layer's
 * element is found by, `widths` the widths to write, the narrowest first.
 */
export const stateRules = <L extends Pressable & { readonly styles: ReadonlyMap<string, string> }>(
	layers: ReadonlyArray<L>,
	button: (layer: L) => L | undefined,
	named: (layer: L) => string,
	widths: ReadonlyArray<readonly [width: Width, pixels: number]> = [],
): string => {
	const rules = (state: State | undefined, width: Width | undefined) =>
		layers.flatMap((layer) => {
			const changed = changedIn(layer.styles, state, width)
			const from = button(layer) ?? layer
			if (changed.size === 0) {
				return []
			}
			const at =
				state === undefined
					? named(layer)
					: state === "placeholder"
						? // a part of the element, which :where can't hold
							`${named(layer)}${WHEN[state]}`
						: from === layer
							? `${named(layer)}:where(${WHEN[state]})`
							: `:where(${named(from)}${WHEN[state]}) ${named(layer)}`
			const said = [...changed].map(([prop, value]) => `${prop}: ${value} !important;`)
			return [`${at} { ${said.join(" ")} }`]
		})
	return [
		...layers.flatMap((layer) => (button(layer) === layer ? [`${named(layer)} { ${BARE} }`] : [])),
		// a state's rules follow all of the one before it, a wider one's a narrower's, and all weigh the
		// same: the later wins
		...[undefined, ...STATES].flatMap((state) => [
			...(state === undefined ? [] : rules(state, undefined)),
			...widths.flatMap(([width, pixels]) => {
				const said = rules(state, width)
				return said.length === 0
					? []
					: [`@media (width >= ${pixels}px) {`, ...said.map((rule) => `  ${rule}`), "}"]
			}),
		]),
	].join("\n")
}
