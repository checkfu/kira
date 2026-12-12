// The canvas of a design file: pages of layers, changed one part at a time.
//
// A layer is one element of a page, drawn by the browser as real HTML: a frame is a box that
// holds other layers and lays them out, a text holds words, an image shows a file, a vector
// holds a drawing. Its kind is set when it is added and never changes. A layer has its place
// (the page or the frame it is in, and a sort key among its siblings), a name, its content,
// and one value for each CSS property it sets. An op changes one of those; sent again, it
// does nothing. Two people changing different properties of one layer both keep their change,
// and the last writer of one property wins.
//
// The engine refuses what would make a canvas no browser should draw: a layer inside itself,
// a layer inside something that is not a frame, a top layer that is not a frame, and a style
// that is not on the list or whose value was not checked (see `checkStyle`).
//
// This file is the engine alone: plain values in, plain values out, no tables. The rules it
// keeps are tested on generated op sequences in test/Canvas.test.ts.

export const KINDS = ["frame", "text", "image", "vector"] as const
export type Kind = (typeof KINDS)[number]

export const isKind = (kind: string): kind is Kind =>
	(KINDS as ReadonlyArray<string>).includes(kind)

export interface Page {
	readonly id: string
	readonly name: string
	/** a sort key among the pages */
	readonly place: string
	readonly deleted: boolean
}

export interface Layer {
	readonly id: string
	readonly kind: Kind
	/** the page a top layer is on; null for a layer inside a frame, which is on its frame's page */
	readonly page: string | null
	/** the frame it is in; null for a top layer */
	readonly parent: string | null
	/** a sort key among its siblings */
	readonly place: string
	readonly name: string
	/** a text's words, an image's file address, a vector's drawing; "" for a frame */
	readonly content: string
	/** a deleted layer stays, marked, and what is inside it is not shown */
	readonly deleted: boolean
	/** a hidden layer is kept but not drawn, with what is in it */
	readonly hidden: boolean
	/** a locked layer is not picked or moved on the canvas: only from the list of layers */
	readonly locked: boolean
	/** one value per CSS property, longhand only */
	readonly styles: ReadonlyMap<string, string>
}

/**
 * A value the whole file shares, by name: a color, a size, a font. A layer's style names it as
 * `var(--name)`, so changing the token changes every layer using it. A deleted one stays,
 * marked, so every screen is told it went.
 */
export interface Token {
	readonly name: string
	readonly value: string
	readonly deleted: boolean
}

export interface Canvas {
	readonly pages: ReadonlyMap<string, Page>
	readonly layers: ReadonlyMap<string, Layer>
	readonly tokens: ReadonlyMap<string, Token>
	/** the id of every op applied */
	readonly seen: ReadonlySet<string>
}

export const empty: Canvas = {
	pages: new Map(),
	layers: new Map(),
	tokens: new Map(),
	seen: new Set(),
}

/** Where a layer is: on a page as a top layer, or in a frame. */
export type Home =
	| { readonly page: string; readonly parent?: undefined }
	| { readonly parent: string; readonly page?: undefined }

interface Strict<Value> {
	/**
	 * A strict op is refused as Changed when the part no longer holds `before` (an undo, a
	 * server's edit); any other applies over what is there.
	 */
	readonly strict?: boolean | undefined
	readonly before?: Value | undefined
}

export type Op =
	| {
			readonly id: string
			readonly _tag: "AddPage"
			readonly page: string
			readonly name: string
			readonly place: string
	  }
	| ({
			readonly id: string
			readonly _tag: "SetPage"
			readonly page: string
			readonly slot: "name" | "place" | "deleted"
			readonly value: string
	  } & Strict<string>)
	| {
			readonly id: string
			readonly _tag: "AddLayer"
			readonly layer: string
			readonly kind: string
			readonly home: Home
			readonly place: string
			readonly name?: string | undefined
			readonly content?: string | undefined
			readonly styles?: Readonly<Record<string, string>> | undefined
	  }
	| ({
			readonly id: string
			readonly _tag: "MoveLayer"
			readonly layer: string
			readonly home: Home
			readonly place: string
	  } & Strict<{ readonly home: Home; readonly place: string }>)
	| ({
			readonly id: string
			readonly _tag: "SetLayer"
			readonly layer: string
			readonly slot: "name" | "content" | FlagSlot
			readonly value: string
	  } & Strict<string>)
	| ({
			readonly id: string
			readonly _tag: "SetStyle"
			readonly layer: string
			readonly prop: string
			/** null takes the property off */
			readonly value: string | null
	  } & Strict<string | null>)
	| ({
			readonly id: string
			readonly _tag: "SetToken"
			readonly token: string
			/** null deletes the token */
			readonly value: string | null
	  } & Strict<string | null>)

export type Refusal =
	/** the page or layer it names is not there */
	| "NotThere"
	/** a page or layer with that id is there already */
	| "AlreadyThere"
	/** not one of the kinds */
	| "BadKind"
	/** it would put a layer inside itself or inside something in it */
	| "InsideItself"
	/** only a frame holds layers */
	| "NotAFrame"
	/** a top layer is a frame */
	| "TopNotAFrame"
	/** a property off the list, or a value that was not let through */
	| "BadStyle"
	/** a name, place or content that is too long or not a value of its part */
	| "BadValue"

export type Outcome =
	/** the part changed */
	| "applied"
	/** an op with this id was applied before: nothing changes */
	| "nothing"
	/** a strict op whose `before` is no longer what the part holds */
	| "Changed"
	| Refusal

export interface Result {
	readonly canvas: Canvas
	readonly outcome: Outcome
}

// ---- Styles ---------------------------------------------------------------------------------
// A style reaches a real element in every reader's browser, so each is checked on the way in:
// the property is on the list (longhand, and nothing that reaches outside the canvas), and the
// value is plain CSS that loads nothing but this file's own images.

const POSITION = ["static", "relative", "absolute"]
const DISPLAY = ["flex", "inline-flex", "block", "inline-block", "inline", "grid", "none"]
const VISIBILITY = ["visible", "hidden"]
const OVERFLOW = ["visible", "hidden", "clip", "auto", "scroll"]

/** A property whose value is one of a few words: anything else could move a layer off its canvas. */
const WORDS = new Map<string, ReadonlyArray<string>>([
	["position", POSITION],
	["display", DISPLAY],
	["visibility", VISIBILITY],
	["overflow-x", OVERFLOW],
	["overflow-y", OVERFLOW],
])

const SIDES = ["top", "right", "bottom", "left"]
const CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"]

/** Every property a layer may set. Longhand only: a shorthand is expanded before it gets here. */
export const PROPERTIES: ReadonlySet<string> = new Set([
	...WORDS.keys(),
	// layout
	"flex-direction",
	"flex-wrap",
	"justify-content",
	"align-items",
	"align-content",
	"align-self",
	"justify-self",
	"flex-grow",
	"flex-shrink",
	"flex-basis",
	"row-gap",
	"column-gap",
	"order",
	"grid-template-columns",
	"grid-template-rows",
	"grid-column-start",
	"grid-column-end",
	"grid-row-start",
	"grid-row-end",
	"grid-auto-flow",
	// size and place
	"box-sizing",
	"width",
	"height",
	"min-width",
	"min-height",
	"max-width",
	"max-height",
	"aspect-ratio",
	...SIDES,
	"z-index",
	...SIDES.map((side) => `padding-${side}`),
	...SIDES.map((side) => `margin-${side}`),
	"rotate",
	"scale",
	"translate",
	"transform",
	"transform-origin",
	// paint
	"background-color",
	"background-image",
	"background-size",
	"background-position",
	"background-repeat",
	"background-clip",
	"background-origin",
	"background-blend-mode",
	"opacity",
	"mix-blend-mode",
	"box-shadow",
	"filter",
	"backdrop-filter",
	"clip-path",
	"isolation",
	// border and outline
	...SIDES.flatMap((side) => ["width", "style", "color"].map((part) => `border-${side}-${part}`)),
	...CORNERS.map((corner) => `border-${corner}-radius`),
	"outline-width",
	"outline-style",
	"outline-color",
	"outline-offset",
	// text
	"color",
	"font-family",
	"font-size",
	"font-weight",
	"font-style",
	"font-stretch",
	"font-variation-settings",
	"font-feature-settings",
	"font-optical-sizing",
	"line-height",
	"letter-spacing",
	"word-spacing",
	"text-align",
	"text-decoration-line",
	"text-decoration-style",
	"text-decoration-color",
	"text-decoration-thickness",
	"text-underline-offset",
	"text-transform",
	"text-overflow",
	"text-wrap",
	"text-shadow",
	"text-indent",
	"white-space",
	"word-break",
	"overflow-wrap",
	"vertical-align",
	"-webkit-text-stroke-width",
	"-webkit-text-stroke-color",
	"-webkit-line-clamp",
	"-webkit-box-orient",
	// images and drawings
	"object-fit",
	"object-position",
	"fill",
	"stroke",
	"stroke-width",
])

/** The longest value a property takes: a long gradient or font list fits, a pasted file does not. */
export const STYLE_LIMIT = 2000

/** What a value is made of: words, numbers, units, commas, quotes and brackets. Nothing that ends a declaration. */
const PLAIN = /^[\w\s.,%#()\-+*/"'!]*$/u

const URL_CALL = /url\(/giu
/** A url written the one way the engine lets through: double-quoted, nothing odd inside. */
const URL_QUOTED = /url\("([^"\\()\s]*)"\)/gu
/** Functions that fetch, run or read what is not this layer's. */
const FORBIDDEN =
	/(?:expression|image-set|element|paint|src|env)\s*\(|javascript:|-moz-binding|behavior/iu

const balanced = (value: string): boolean => {
	let depth = 0
	for (const letter of value) {
		if (letter === "(") {
			depth += 1
		} else if (letter === ")") {
			depth -= 1
			if (depth < 0) {
				return false
			}
		}
	}
	return depth === 0
}

/** Says which addresses a style may load: this file's own images and nothing else. */
export type MayLoad = (address: string) => boolean

/** Loads nothing: the answer when the caller names no images. */
export const loadsNothing: MayLoad = () => false

/**
 * Whether a layer may set this property to this value. The property is on the list; the value
 * is short, plain CSS with its brackets closed, names no function that fetches or runs, and
 * every url in it is one `mayLoad` lets through.
 */
export const checkStyle = (
	prop: string,
	value: string,
	mayLoad: MayLoad = loadsNothing,
): boolean => {
	if (!PROPERTIES.has(prop) || value.length === 0 || value.length > STYLE_LIMIT) {
		return false
	}
	const words = WORDS.get(prop)
	if (words !== undefined) {
		return words.includes(value)
	}
	// a url's address has characters a plain value does not: check the rest without them
	const urls = [...value.matchAll(URL_QUOTED)]
	if ((value.match(URL_CALL) ?? []).length !== urls.length) {
		return false
	}
	const rest = value.replaceAll(URL_QUOTED, "url()")
	if (!PLAIN.test(rest) || !balanced(rest) || FORBIDDEN.test(rest)) {
		return false
	}
	return urls.every((url) => mayLoad(url[1] ?? ""))
}

// ---- Applying -------------------------------------------------------------------------------

/** The longest name, and the longest content: a text's words or a drawing. */
/**
 * A token's name: lower case words joined by hyphens, as its custom property is written. No
 * underscore and no capital, so a name never meets a property the canvas itself sets.
 */
export const TOKEN_NAME = /^[a-z][a-z0-9-]{0,39}$/u

/**
 * Whether a token may hold this value: short, plain CSS as a style's value is, that loads
 * nothing at all, since a token may be used by any property.
 */
export const checkTokenValue = (value: string): boolean =>
	value.length > 0 &&
	value.length <= STYLE_LIMIT &&
	PLAIN.test(value) &&
	balanced(value) &&
	!FORBIDDEN.test(value) &&
	!/url\(/iu.test(value)

export const NAME_LIMIT = 256
export const CONTENT_LIMIT = 200_000
const PLACE = /^[0-9a-z]{1,64}$/u

const homeOf = (layer: Layer): Home =>
	layer.parent === null ? { page: layer.page ?? "" } : { parent: layer.parent }

const sameHome = (one: Home, other: Home): boolean =>
	one.page === other.page && one.parent === other.parent

/** Whether `inside` is `layer` or somewhere in it. */
const within = (layers: ReadonlyMap<string, Layer>, inside: string, layer: string): boolean => {
	let at: string | null = inside
	// a canvas the engine made has no loop, and a bound keeps one it did not make from hanging
	for (let steps = 0; at !== null && steps <= layers.size; steps += 1) {
		if (at === layer) {
			return true
		}
		at = layers.get(at)?.parent ?? null
	}
	return false
}

/** Why a layer of this kind cannot have this home; undefined when it can. `moving` is the layer itself, when it is there already. */
const homeRefused = (
	canvas: Canvas,
	kind: Kind,
	home: Home,
	moving: string | undefined,
): Refusal | undefined => {
	if (home.parent === undefined) {
		if (!canvas.pages.has(home.page)) {
			return "NotThere"
		}
		return kind === "frame" ? undefined : "TopNotAFrame"
	}
	const parent = canvas.layers.get(home.parent)
	if (parent === undefined) {
		return "NotThere"
	}
	if (parent.kind !== "frame") {
		return "NotAFrame"
	}
	return moving !== undefined && within(canvas.layers, home.parent, moving)
		? "InsideItself"
		: undefined
}

const withLayer = (canvas: Canvas, id: string, layer: Layer): Canvas => ({
	...canvas,
	layers: new Map(canvas.layers).set(layer.id, layer),
	seen: new Set(canvas.seen).add(id),
})

const withPage = (canvas: Canvas, id: string, page: Page): Canvas => ({
	...canvas,
	pages: new Map(canvas.pages).set(page.id, page),
	seen: new Set(canvas.seen).add(id),
})

/** The slots of a layer that are yes or no, written "1" or "". */
export type FlagSlot = "deleted" | "hidden" | "locked"
const isFlagSlot = (slot: string): slot is FlagSlot =>
	slot === "deleted" || slot === "hidden" || slot === "locked"

const flag = (value: string): boolean | undefined =>
	value === "1" ? true : value === "" ? false : undefined

const withToken = (canvas: Canvas, id: string, token: Token): Canvas => ({
	...canvas,
	tokens: new Map(canvas.tokens).set(token.name, token),
	seen: new Set(canvas.seen).add(id),
})

const applied = (canvas: Canvas): Result => ({ canvas, outcome: "applied" })

/**
 * Applies one op. Total: every op has an outcome, and only "applied" changes the canvas.
 * `mayLoad` says which image addresses a style may name.
 */
export const apply = (canvas: Canvas, op: Op, mayLoad: MayLoad = loadsNothing): Result => {
	const refuse = (outcome: Outcome): Result => ({ canvas, outcome })
	if (canvas.seen.has(op.id)) {
		return refuse("nothing")
	}
	switch (op._tag) {
		case "AddPage": {
			if (canvas.pages.has(op.page)) {
				return refuse("AlreadyThere")
			}
			if (op.name.length > NAME_LIMIT || !PLACE.test(op.place)) {
				return refuse("BadValue")
			}
			return applied(
				withPage(canvas, op.id, { id: op.page, name: op.name, place: op.place, deleted: false }),
			)
		}
		case "SetPage": {
			const page = canvas.pages.get(op.page)
			if (page === undefined) {
				return refuse("NotThere")
			}
			const was = op.slot === "deleted" ? (page.deleted ? "1" : "") : page[op.slot]
			if (op.strict === true && was !== op.before) {
				return refuse("Changed")
			}
			if (op.slot === "deleted") {
				const deleted = flag(op.value)
				return deleted === undefined
					? refuse("BadValue")
					: applied(withPage(canvas, op.id, { ...page, deleted }))
			}
			if (op.slot === "place" ? !PLACE.test(op.value) : op.value.length > NAME_LIMIT) {
				return refuse("BadValue")
			}
			return applied(withPage(canvas, op.id, { ...page, [op.slot]: op.value }))
		}
		case "AddLayer": {
			if (canvas.layers.has(op.layer)) {
				return refuse("AlreadyThere")
			}
			if (!isKind(op.kind)) {
				return refuse("BadKind")
			}
			const refused = homeRefused(canvas, op.kind, op.home, undefined)
			if (refused !== undefined) {
				return refuse(refused)
			}
			const name = op.name ?? ""
			const content = op.content ?? ""
			if (name.length > NAME_LIMIT || content.length > CONTENT_LIMIT || !PLACE.test(op.place)) {
				return refuse("BadValue")
			}
			const styles = Object.entries(op.styles ?? {})
			if (!styles.every(([prop, value]) => checkStyle(prop, value, mayLoad))) {
				return refuse("BadStyle")
			}
			return applied(
				withLayer(canvas, op.id, {
					id: op.layer,
					kind: op.kind,
					page: op.home.page ?? null,
					parent: op.home.parent ?? null,
					place: op.place,
					name,
					content,
					deleted: false,
					hidden: false,
					locked: false,
					styles: new Map(styles),
				}),
			)
		}
		case "MoveLayer": {
			const layer = canvas.layers.get(op.layer)
			if (layer === undefined) {
				return refuse("NotThere")
			}
			if (
				op.strict === true &&
				(op.before === undefined ||
					!sameHome(op.before.home, homeOf(layer)) ||
					op.before.place !== layer.place)
			) {
				return refuse("Changed")
			}
			const refused = homeRefused(canvas, layer.kind, op.home, layer.id)
			if (refused !== undefined) {
				return refuse(refused)
			}
			if (!PLACE.test(op.place)) {
				return refuse("BadValue")
			}
			return applied(
				withLayer(canvas, op.id, {
					...layer,
					page: op.home.page ?? null,
					parent: op.home.parent ?? null,
					place: op.place,
				}),
			)
		}
		case "SetLayer": {
			const layer = canvas.layers.get(op.layer)
			if (layer === undefined) {
				return refuse("NotThere")
			}
			const slot = op.slot
			const was = isFlagSlot(slot) ? (layer[slot] ? "1" : "") : layer[slot]
			if (op.strict === true && was !== op.before) {
				return refuse("Changed")
			}
			if (isFlagSlot(slot)) {
				const value = flag(op.value)
				return value === undefined
					? refuse("BadValue")
					: applied(withLayer(canvas, op.id, { ...layer, [slot]: value }))
			}
			if (op.value.length > (op.slot === "name" ? NAME_LIMIT : CONTENT_LIMIT)) {
				return refuse("BadValue")
			}
			return applied(withLayer(canvas, op.id, { ...layer, [op.slot]: op.value }))
		}
		case "SetStyle": {
			const layer = canvas.layers.get(op.layer)
			if (layer === undefined) {
				return refuse("NotThere")
			}
			if (op.strict === true && (layer.styles.get(op.prop) ?? null) !== (op.before ?? null)) {
				return refuse("Changed")
			}
			const styles = new Map(layer.styles)
			if (op.value === null) {
				// taking off a property that is on no list is still taking nothing off
				if (!PROPERTIES.has(op.prop)) {
					return refuse("BadStyle")
				}
				styles.delete(op.prop)
			} else {
				if (!checkStyle(op.prop, op.value, mayLoad)) {
					return refuse("BadStyle")
				}
				styles.set(op.prop, op.value)
			}
			return applied(withLayer(canvas, op.id, { ...layer, styles }))
		}
		case "SetToken": {
			if (!TOKEN_NAME.test(op.token)) {
				return refuse("BadValue")
			}
			const held = canvas.tokens.get(op.token)
			const was = held === undefined || held.deleted ? null : held.value
			if (op.strict === true && was !== (op.before ?? null)) {
				return refuse("Changed")
			}
			if (op.value === null) {
				return held === undefined || held.deleted
					? refuse("NotThere")
					: applied(withToken(canvas, op.id, { ...held, deleted: true }))
			}
			return checkTokenValue(op.value)
				? applied(withToken(canvas, op.id, { name: op.token, value: op.value, deleted: false }))
				: refuse("BadStyle")
		}
	}
}

/** Applies ops in order; the outcomes line up with the ops. */
export const applyAll = (
	canvas: Canvas,
	ops: ReadonlyArray<Op>,
	mayLoad: MayLoad = loadsNothing,
) => {
	let now = canvas
	const outcomes: Array<Outcome> = []
	for (const op of ops) {
		const result = apply(now, op, mayLoad)
		now = result.canvas
		outcomes.push(result.outcome)
	}
	return { canvas: now, outcomes }
}

// ---- Reading --------------------------------------------------------------------------------

const byPlace = <A extends { readonly place: string; readonly id: string }>(
	one: A,
	other: A,
): number =>
	one.place < other.place ? -1 : one.place > other.place ? 1 : one.id < other.id ? -1 : 1

/** The tokens kept, by name. */
export const tokensOf = (canvas: Canvas): ReadonlyArray<Token> =>
	[...canvas.tokens.values()]
		.filter((token) => !token.deleted)
		.sort((one, other) => (one.name < other.name ? -1 : 1))

/** The pages shown, in order. */
export const pagesOf = (canvas: Canvas): ReadonlyArray<Page> =>
	[...canvas.pages.values()].filter((page) => !page.deleted).sort(byPlace)

/** The layers shown directly in a home, in order: the back one first. */
export const layersIn = (canvas: Canvas, home: Home): ReadonlyArray<Layer> =>
	[...canvas.layers.values()]
		.filter((layer) => !layer.deleted && sameHome(homeOf(layer), home))
		.sort(byPlace)

/** The page a layer is on: its own when it is a top layer, else its frame's. */
export const pageOf = (canvas: Canvas, id: string): string | undefined => {
	let at = canvas.layers.get(id)
	for (let steps = 0; at !== undefined && steps <= canvas.layers.size; steps += 1) {
		if (at.parent === null) {
			return at.page ?? undefined
		}
		at = canvas.layers.get(at.parent)
	}
	return undefined
}
