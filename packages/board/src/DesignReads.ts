import { Effect, Schema } from "effect"
import {
	ComponentSource,
	fontsOf,
	layersIn,
	pageOf,
	pagesOf,
	motionsOf,
	textStylesOf,
	TOKEN_NAME,
	tokensOf,
} from "./Canvas.ts"
import type { Canvas, Layer } from "./Canvas.ts"
import { keeps, layerHtml } from "./CanvasHtml.ts"
import { layerOutline } from "./CanvasOutline.ts"
import { layerReact } from "./CanvasReact.ts"
import { layerTailwind } from "./CanvasTailwind.ts"
import { MotionStep } from "./Motion.ts"
import { fontsUsed } from "./FontsUsed.ts"
import { drawnOf } from "./Instances.ts"
import { refusal } from "./Refused.ts"

/**
 * Narrow reads of a design, for an agent that would otherwise read every page whole: what the
 * file holds, one layer as HTML, an outline or code, what some layers are, and where something
 * is used. Each is asked as one tagged shape and answered as one.
 *
 * Pure: what only an open page knows (what is selected, how large a layer is drawn) is added by
 * the server, which asks one (Looks.ts).
 */

/** The most layers one read asks about, or a search answers. */
export const READ_LAYERS = 100
/** The most lines a layer's outline runs to. */
const READ_LINES = 1000
/** The most computed properties one read asks for. */
const READ_STYLES = 40
/** How many of a text's words a layer's line shows. */
const TEXT_SHOWN = 200

const LayerId = Schema.String.annotate({
	description: "A layer's id: #id in an outline, data-layer in html",
})

/** What an agent asks to read of a design. */
export const DesignAsked = Schema.Union([
	Schema.Struct({ what: Schema.Literal("overview") }).annotate({
		description:
			"The pages with their top frames, the components, tokens, text styles and fonts. Start here",
	}),
	Schema.Struct({ what: Schema.Literal("selection") }).annotate({
		description:
			"What each person with the design open has selected now, with each layer's size and place",
	}),
	Schema.Struct({
		what: Schema.Literal("layer"),
		layer: LayerId,
		as: Schema.optional(
			Schema.Literals(["html", "outline", "react", "tailwind"]).annotate({
				description:
					"html by default; outline: a line a layer; react: a component with inline styles, to paste into a project; tailwind: the same in Tailwind v4 classes",
			}),
		),
		depth: Schema.optional(
			Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 40 })).annotate({
				description: "With as outline: how many frames deep, 3 by default",
			}),
		),
	}).annotate({ description: "One layer and what is in it, without the rest of the page" }),
	Schema.Struct({
		what: Schema.Literal("info"),
		layers: Schema.Array(LayerId).check(Schema.isMinLength(1), Schema.isMaxLength(READ_LAYERS)),
		styles: Schema.optional(
			Schema.Array(Schema.String).check(Schema.isMaxLength(READ_STYLES)).annotate({
				description:
					"CSS properties to read as the browser computes them, such as font-size and row-gap",
			}),
		),
	}).annotate({
		description: `What each of these layers is, up to ${READ_LAYERS}: its kind, name, page, parent, children, words, and its size and place as drawn while a person has the design open`,
	}),
	Schema.Struct({
		what: Schema.Literal("find"),
		page: Schema.optional(Schema.String.annotate({ description: "A page's name; all by default" })),
		style: Schema.optional(
			Schema.String.annotate({ description: "A CSS property the layer sets, such as color" }),
		),
		value: Schema.optional(
			Schema.String.annotate({
				description: "The value it has: style's, or any style's when style is left out",
			}),
		),
		token: Schema.optional(
			Schema.String.annotate({ description: "A token the layer uses, such as brand" }),
		),
		text: Schema.optional(
			Schema.String.annotate({ description: "Words in the layer's text or its name" }),
		),
	}).annotate({
		description: `The layers that match everything given, ${READ_LAYERS} at most, in the order they are drawn`,
	}),
])
export type DesignAsked = typeof DesignAsked.Type

const Box = Schema.Struct({
	x: Schema.Finite,
	y: Schema.Finite,
	width: Schema.Finite,
	height: Schema.Finite,
})

/** What a layer is. */
export const LayerInfo = Schema.Struct({
	id: Schema.String,
	kind: Schema.String,
	name: Schema.String,
	page: Schema.String,
	parent: Schema.NullOr(Schema.String),
	children: Schema.Array(Schema.String),
	text: Schema.optional(Schema.String),
	hidden: Schema.optional(Schema.Literal(true)),
	locked: Schema.optional(Schema.Literal(true)),
	component: Schema.optional(Schema.Literal(true)),
	instanceOf: Schema.optional(Schema.String),
	box: Schema.optional(
		Box.annotate({
			description:
				"As it is drawn, in pixels, from the top left corner of the top frame it is in. Left out when it is not drawn, or no page could measure it",
		}),
	),
	computed: Schema.optional(
		Schema.Record(Schema.String, Schema.String).annotate({
			description: "The styles asked for, as the browser computes them",
		}),
	),
})
export type LayerInfo = typeof LayerInfo.Type

const Unmeasured = Schema.optional(
	Schema.String.annotate({ description: "Why no layer has its size, place or computed styles" }),
)

/** What drew a layer to see or measure it. */
export const DrawnBy = Schema.optional(
	Schema.Literals(["page", "server"]).annotate({
		description:
			"page: a page a person has open drew it. server: kira's own browser did, with nobody there: a shader is drawn as its gradient, and letters outside Latin in the browser's own font",
	}),
)

/** What a read of a design answers, by what was asked. */
export const DesignAnswer = Schema.Union([
	Schema.Struct({
		what: Schema.Literal("overview"),
		pages: Schema.Array(
			Schema.Struct({
				name: Schema.String,
				frames: Schema.Array(
					Schema.Struct({
						id: Schema.String,
						name: Schema.String,
						width: Schema.optional(Schema.String),
						height: Schema.optional(Schema.String),
					}),
				),
			}),
		).annotate({ description: "width and height are the frame's styles: info reads them drawn" }),
		components: Schema.Array(
			Schema.Struct({
				id: Schema.String,
				name: Schema.String,
				props: Schema.Array(
					Schema.Struct({
						id: Schema.String,
						name: Schema.String,
						kind: Schema.Literals(["Text", "Toggle", "Choice", "Swap", "Picture"]),
						options: Schema.optional(Schema.Array(Schema.String)),
						default: Schema.optional(Schema.String),
					}),
				)
					.annotate({
						description:
							"The inputs an instance may set (DesignChange's given, by name); a choice lists its options",
					})
					.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
				slots: Schema.Array(Schema.String)
					.annotate({ description: "The frames instances may draw their own layers into" })
					.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
				instances: Schema.Finite.annotate({ description: "How many instances use it" }).pipe(
					Schema.withDecodingDefaultKey(Effect.succeed(0)),
				),
				source: Schema.optional(ComponentSource),
			}),
		),
		tokens: Schema.Array(
			Schema.Struct({
				name: Schema.String,
				value: Schema.String,
				dark: Schema.optional(Schema.String),
				modes: Schema.optional(Schema.Record(Schema.String, Schema.String)),
				description: Schema.optional(Schema.String),
			}),
		),
		textStyles: Schema.Array(Schema.String),
		publicLinks: Schema.Int.annotate({
			description: "How many links open it for people outside, with no sign-in",
		}).pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
		motions: Schema.Array(Schema.Struct({ name: Schema.String, steps: Schema.Array(MotionStep) }))
			.annotate({ description: "What its layers play, as their animation" })
			.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
		fonts: Schema.Struct({
			carried: Schema.Array(Schema.String).annotate({
				description: "Families whose files the design holds: everyone sees them",
			}),
			used: Schema.Array(Schema.String).annotate({
				description:
					"Each font family it names: in a layer, a part of a text, a text style or a token",
			}),
			missing: Schema.Array(Schema.String)
				.annotate({
					description:
						"Families used that the design doesn't hold and few computers have: most people see another font in their place",
				})
				.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
		}),
	}),
	Schema.Struct({
		what: Schema.Literal("selection"),
		people: Schema.Array(Schema.Struct({ person: Schema.String, layers: Schema.Array(LayerInfo) })),
		unmeasured: Unmeasured,
	}),
	Schema.Struct({
		what: Schema.Literal("layer"),
		as: Schema.Literals(["html", "outline", "react", "tailwind"]),
		text: Schema.String,
	}),
	Schema.Struct({
		what: Schema.Literal("info"),
		layers: Schema.Array(LayerInfo),
		missing: Schema.Array(Schema.String).annotate({
			description: "Ids the design has no layer of",
		}),
		unmeasured: Unmeasured,
		drawnBy: DrawnBy,
	}),
	Schema.Struct({
		what: Schema.Literal("find"),
		layers: Schema.Array(
			Schema.Struct({
				id: Schema.String,
				kind: Schema.String,
				name: Schema.String,
				page: Schema.String,
				text: Schema.optional(Schema.String),
				styles: Schema.optional(
					Schema.Record(Schema.String, Schema.String).annotate({
						description: "Its styles that matched",
					}),
				),
			}),
		),
		more: Schema.Int.annotate({ description: "How many more match than are listed" }),
	}),
])
export type DesignAnswer = typeof DesignAnswer.Type

const NO_LAYER = "The design has no layer with that id: its outline lists them."

/** A drawn canvas's layer, live and on a page that is, or undefined. */
const liveIn = (drawn: Canvas, id: string): Layer | undefined => {
	let at = drawn.layers.get(id)
	const found = at
	for (let steps = 0; at !== undefined && steps <= drawn.layers.size; steps += 1) {
		if (at.deleted) {
			return undefined
		}
		if (at.parent === null) {
			return drawn.pages.get(at.page ?? "")?.deleted === false ? found : undefined
		}
		at = drawn.layers.get(at.parent)
	}
	return undefined
}

/** A text's words on one line, cut where they run long. */
const said = (layer: Layer): string | undefined => {
	const words = layer.kind === "text" ? layer.content.replaceAll(/\s+/gu, " ").trim() : ""
	return words === ""
		? undefined
		: words.length > TEXT_SHOWN
			? `${words.slice(0, TEXT_SHOWN)}…`
			: words
}

const pageName = (drawn: Canvas, id: string): string =>
	drawn.pages.get(pageOf(drawn, id) ?? "")?.name ?? ""

/** What the layers asked about are, and the ids that are no layer's. */
interface LayersInfo {
	readonly layers: ReadonlyArray<LayerInfo>
	readonly missing: ReadonlyArray<string>
}

/** What these layers are, in the order asked, and the ids that are no layer's. */
export const infoOf = (canvas: Canvas, ids: ReadonlyArray<string>): LayersInfo => {
	const drawn = drawnOf(canvas, ids)
	const found = [...new Set(ids)].map((id) => [id, liveIn(drawn, id)] as const)
	return {
		layers: found.flatMap(([, layer]) => {
			if (layer === undefined) {
				return []
			}
			const text = said(layer)
			return [
				{
					id: layer.id,
					kind: layer.kind,
					name: layer.name,
					page: pageName(drawn, layer.id),
					parent: layer.parent,
					children: layersIn(drawn, { parent: layer.id }).map((each) => each.id),
					...(text === undefined ? {} : { text }),
					...(layer.hidden ? { hidden: true as const } : {}),
					...(layer.locked ? { locked: true as const } : {}),
					...(layer.component ? { component: true as const } : {}),
					...(layer.master === null ? {} : { instanceOf: layer.master }),
				},
			]
		}),
		missing: found.flatMap(([id, layer]) => (layer === undefined ? [id] : [])),
	}
}

/** The properties asked for that are none a layer may have: named, so a misspelt one is told. */
export const unknownStyles = (styles: ReadonlyArray<string>): ReadonlyArray<string> =>
	styles.filter((prop) => !keeps(prop))

const overview = (canvas: Canvas, publicLinks: number): DesignAnswer => {
	const used = fontsUsed(canvas)
	const live = [...canvas.layers.values()].filter((layer) => liveIn(canvas, layer.id) !== undefined)
	return {
		what: "overview",
		pages: pagesOf(canvas).map((page) => ({
			name: page.name,
			frames: layersIn(canvas, { page: page.id }).map((frame) => {
				const width = frame.styles.get("width")
				const height = frame.styles.get("height") ?? frame.styles.get("min-height")
				return {
					id: frame.id,
					name: frame.name,
					...(width === undefined ? {} : { width }),
					...(height === undefined ? {} : { height }),
				}
			}),
		})),
		components: live.flatMap((layer) => {
			const { id, name } = layer
			return layer.component
				? [
						{
							id,
							name,
							props: layer.props.map((prop) => ({
								id: prop.id,
								name: prop.name,
								kind: prop._tag,
								...(prop._tag === "Choice"
									? {
											options: prop.options.map((one) => one.name),
											default:
												prop.options.find((one) => one.id === prop.default)?.name ?? prop.default,
										}
									: {}),
							})),
							slots: live.flatMap((each) =>
								each.opening && each.parent === id ? [each.name] : [],
							),
							instances: live.filter((each) => each.master === id).length,
							...(layer.source === null ? {} : { source: layer.source }),
						},
					]
				: []
		}),
		tokens: tokensOf(canvas).map(({ name, value, dark, modes, description }) => ({
			name,
			value,
			...(dark !== undefined && { dark }),
			...(modes !== undefined && { modes }),
			...(description !== undefined && { description }),
		})),
		textStyles: textStylesOf(canvas).map(({ name }) => name),
		publicLinks,
		motions: motionsOf(canvas).map(({ name, steps }) => ({ name, steps })),
		fonts: {
			carried: fontsOf(canvas).map(({ family }) => family),
			used: used.map(({ family }) => family),
			missing: used.flatMap(({ family, from }) => (from === "missing" ? [family] : [])),
		},
	}
}

/** Every layer of a page in the order it is drawn, each before what is in it. */
const inOrder = (canvas: Canvas, home: Parameters<typeof layersIn>[1]): ReadonlyArray<Layer> =>
	layersIn(canvas, home).flatMap((layer) => [layer, ...inOrder(canvas, { parent: layer.id })])

const same = (one: string, other: string) =>
	one.replaceAll(/\s+/gu, "").toLowerCase() === other.replaceAll(/\s+/gu, "").toLowerCase()

const find = (
	canvas: Canvas,
	asked: Extract<DesignAsked, { what: "find" }>,
): Extract<DesignAnswer, { what: "find" }> => {
	const { style, value, token, text } = asked
	if (style === undefined && value === undefined && token === undefined && text === undefined) {
		throw refusal("BadInput", "Say what to find: a style, a value, a token or text.")
	}
	const pages = pagesOf(canvas).filter(
		(page) => asked.page === undefined || page.name === asked.page,
	)
	if (pages.length === 0) {
		throw refusal(
			"NotFound",
			`This design has no page named so. Its pages: ${pagesOf(canvas)
				.map((each) => each.name)
				.join(", ")}.`,
		)
	}
	// a token's name with or without its dashes, and never one it only begins
	const name = token?.replace(/^--/u, "")
	if (name !== undefined && !TOKEN_NAME.test(name)) {
		throw refusal("BadInput", "A token's name is lower case words joined by hyphens: brand.")
	}
	const uses = name === undefined ? undefined : new RegExp(`var\\(\\s*--${name}\\s*[,)]`, "u")
	const words = text?.trim().toLowerCase()
	const found = pages
		.flatMap((page) => inOrder(canvas, { page: page.id }).map((layer) => ({ layer, page })))
		.flatMap(({ layer, page }) => {
			const styles = [...layer.styles].filter(
				([prop, its]) =>
					(style === undefined || prop === style) &&
					(value === undefined || same(its, value)) &&
					(uses === undefined || uses.test(its)),
			)
			const byStyle = style !== undefined || value !== undefined || uses !== undefined
			// a drawing names a token in its markup
			const drawn =
				layer.kind === "vector" &&
				uses?.test(layer.content) === true &&
				style === undefined &&
				value === undefined
			if (
				(byStyle && styles.length === 0 && !drawn) ||
				(words !== undefined &&
					!layer.name.toLowerCase().includes(words) &&
					!(layer.kind === "text" && layer.content.toLowerCase().includes(words)))
			) {
				return []
			}
			const its = said(layer)
			return [
				{
					id: layer.id,
					kind: layer.kind,
					name: layer.name,
					page: page.name,
					...(its === undefined ? {} : { text: its }),
					...(byStyle ? { styles: Object.fromEntries(styles) } : {}),
				},
			]
		})
	return {
		what: "find",
		layers: found.slice(0, READ_LAYERS),
		more: Math.max(0, found.length - READ_LAYERS),
	}
}

/** What the board alone can answer of a design; `origin` is where its pictures are read from. */
export const readDesign = (
	canvas: Canvas,
	asked: Extract<DesignAsked, { what: "overview" | "layer" | "find" }>,
	origin: string,
	/** how many public links to it are open */
	publicLinks = 0,
): DesignAnswer => {
	switch (asked.what) {
		case "overview":
			return overview(canvas, publicLinks)
		case "find":
			return find(canvas, asked)
		case "layer": {
			const layer = liveIn(drawnOf(canvas, asked.layer), asked.layer)
			if (layer === undefined) {
				throw refusal("NotFound", NO_LAYER)
			}
			const as = asked.as ?? "html"
			return {
				what: "layer",
				as,
				text:
					as === "html"
						? layerHtml(canvas, layer, { tokens: true })
						: as === "react"
							? layerReact(canvas, layer, origin)
							: as === "tailwind"
								? layerTailwind(canvas, layer, origin)
								: // a layer drawn inside an instance is its component's: the outline of it is too
									layerOutline(
										canvas.layers.has(layer.id) ? canvas : drawnOf(canvas, layer.id),
										layer,
										{
											depth: asked.depth,
											most: READ_LINES,
										},
									),
			}
		}
	}
}
