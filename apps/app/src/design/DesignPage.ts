import { placeBetween } from "@kira/board/Body"
import type { CanvasEdited } from "@kira/board/Designs"
import { Command, Head, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { AddLayer, Canvas, DocGet, failureText } from "../Kira.ts"
import { designsHref } from "../routes.ts"
import { text } from "../text.stylex.ts"
import { FrameIcon, Page } from "../ui/uicontext/components/AppFrame.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"

// A design file's page: its pages and layers at the left, and the canvas. A layer is drawn as
// the element it is, with the styles it holds, and laid out by the browser: what the canvas
// shows is the HTML and CSS itself, not a picture of it.

type Layer = CanvasEdited["layers"][number]
type CanvasPage = CanvasEdited["pages"][number]

const styles = stylex.create({
	root: { display: "flex", minHeight: 0, flex: 1, height: "100%" },
	side: {
		width: 232,
		flexShrink: 0,
		display: "flex",
		flexDirection: "column",
		gap: 12,
		padding: 8,
		overflow: "auto",
		borderInlineEndWidth: 1,
		borderInlineEndStyle: "solid",
		borderInlineEndColor: color.line,
	},
	heading: {
		margin: 0,
		paddingInline: 8,
		fontSize: text.base,
		fontWeight: 500,
		color: color.muted,
	},
	list: {
		listStyle: "none",
		margin: 0,
		padding: 0,
		display: "flex",
		flexDirection: "column",
		gap: 1,
	},
	row: {
		display: "flex",
		alignItems: "center",
		gap: 6,
		width: "100%",
		minHeight: 28,
		paddingInline: 8,
		borderWidth: 0,
		borderRadius: 6,
		background: "transparent",
		color: color.fg,
		fontSize: text.base,
		textAlign: "start",
		cursor: "default",
	},
	pick: { cursor: "pointer", ":hover": { backgroundColor: color.hover } },
	current: { backgroundColor: color.selected },
	name: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	inner: { paddingInlineStart: 14 },
	none: { margin: 0, paddingInline: 8, fontSize: text.base, color: color.muted, lineHeight: 1.5 },
	stage: { flex: 1, minWidth: 0, overflow: "auto", backgroundColor: color.app },
	plane: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "flex-start",
		gap: 64,
		padding: 64,
		minHeight: "100%",
		boxSizing: "border-box",
	},
	artboard: { display: "flex", flexDirection: "column", gap: 8 },
	label: { margin: 0, fontSize: text.base, color: color.muted },
	empty: {
		margin: "auto",
		display: "flex",
		flexDirection: "column",
		alignItems: "center",
		gap: 12,
		color: color.muted,
		fontSize: text.base,
	},
	placeholder: {
		backgroundColor: color.raised,
		borderWidth: 1,
		borderStyle: "dashed",
		borderColor: color.lineStrong,
		minWidth: 24,
		minHeight: 24,
	},
})

const DesignPageMessage = UiSchema.TaggedEnum({
	PickedPage: { page: Schema.String },
	ClickedAddFrame: { page: Schema.String, place: Schema.String, name: Schema.String },
	Added: { reason: Schema.NullOr(Schema.String) },
})

type Message = typeof DesignPageMessage.Type

const byPlace = <A extends { readonly place: string; readonly id: string }>(one: A, other: A) =>
	one.place < other.place ? -1 : one.place > other.place ? 1 : one.id < other.id ? -1 : 1

/** A new frame: a phone's screen, laid out as a column, so what is put in it stacks. */
const FRAME_STYLES = {
	width: "390px",
	"min-height": "844px",
	display: "flex",
	"flex-direction": "column",
	"background-color": "#ffffff",
	color: "#111111",
	"box-sizing": "border-box",
	"overflow-x": "hidden",
	"overflow-y": "hidden",
}

const ICON_OF = { frame: "panel", text: "note", image: "image", vector: "pencil" } as const

export const DesignPage = Html.component({
	name: "DesignPage",
	reads: { locale: localeSource },
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({
		/** the page shown; null until one is picked: the first */
		page: Schema.NullOr(Schema.String),
		error: Schema.NullOr(Schema.String),
	}),
	message: DesignPageMessage,
	queries: {
		file: { query: DocGet, args: ({ props }) => ({ id: props.id }) },
		canvas: { query: Canvas, args: ({ props }) => ({ id: props.id, since: 0, ops: [] }) },
	},
}).make({
	init: () => ({ page: null, error: null }),
	update: ($, message) =>
		DesignPageMessage.match(message, {
			PickedPage: ({ page }) => $.evolve({ page }),
			ClickedAddFrame: ({ page, place, name }) =>
				$.evolve({ error: null }).run(
					AddLayer.make({
						id: $.props.id,
						kind: "frame",
						home: { page },
						place,
						name,
						styles: FRAME_STYLES,
					}).pipe(
						Command.match({
							onSuccess: (edited) =>
								DesignPageMessage.Added({
									reason: edited.outcomes[0] === "applied" ? null : "The frame could not be added.",
								}),
							onFailure: (failure) => DesignPageMessage.Added({ reason: failureText(failure) }),
						}),
					),
				),
			Added: ({ reason }) => $.evolve({ error: reason }),
		}),
	head: ({ queries }) => [
		Head.title(Option.getOrUndefined(AsyncResult.value(queries.file))?.doc.title ?? "Design"),
	],
	view: (h, model) => {
		const file = Option.getOrUndefined(AsyncResult.value(h.queries.file))?.doc
		const canvas = Option.getOrUndefined(AsyncResult.value(h.queries.canvas))
		const pages: ReadonlyArray<CanvasPage> = [...(canvas?.pages ?? [])].sort(byPlace)
		const layers = canvas?.layers ?? []
		const page = pages.find((each) => each.id === model.page) ?? pages[0]
		const inside = (parent: string) =>
			layers.filter((layer) => layer.parent === parent).sort(byPlace)
		const tops =
			page === undefined
				? []
				: layers.filter((layer) => layer.parent === null && layer.page === page.id).sort(byPlace)

		/** A layer as the element it is. Its styles were checked by the board before they were kept. */
		const draw = (layer: Layer): View.Content<Message> => {
			const element = h.div.key(layer.id).attrs({ "data-layer": layer.id, "data-kind": layer.kind })
			switch (layer.kind) {
				case "frame":
					return element.style(layer.styles).children(inside(layer.id).map(draw))
				case "text":
					return element.style(layer.styles).children(layer.content)
				case "image":
				case "vector":
					// drawn once files and drawings are: until then, the box it takes
					return element
						.attrs({ role: "img", "aria-label": layer.name, ...sx(styles.placeholder) })
						.style(layer.styles)
						.children()
			}
		}

		const rows = (layer: Layer, depth: number): ReadonlyArray<View.Content<Message>> => [
			h.li.key(layer.id).children(
				h.div
					.attrs(sx(styles.row, depth > 0 && styles.inner))
					.children(
						FrameIcon(h, ICON_OF[layer.kind]),
						h.span
							.attrs(sx(styles.name))
							.children(
								layer.name === ""
									? layer.kind === "text"
										? layer.content
										: layer.kind
									: layer.name,
							),
					),
				layer.kind === "frame" &&
					inside(layer.id).length > 0 &&
					h.ul.attrs(sx(styles.list, styles.inner)).children(
						// the front layer first, as a stack is read
						inside(layer.id)
							.toReversed()
							.flatMap((each) => rows(each, depth + 1)),
					),
			),
		]

		const next = {
			page: page?.id ?? "",
			place: placeBetween(tops.at(-1)?.place ?? "", null),
			name: `Frame ${tops.length + 1}`,
		}

		return Page(
			h,
			{
				trail: [{ label: "Designs", href: designsHref() }, { label: file?.title ?? "Design" }],
				actions: [
					page !== undefined &&
						file?.archived !== true &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", DesignPageMessage.ClickedAddFrame(next))
							.children(FrameIcon(h, "plus"), "Add a frame"),
				],
			},
			h.div.attrs(sx(styles.root)).children(
				h.aside.attrs({ "aria-label": "Pages and layers", ...sx(styles.side) }).children(
					h.section.attrs({ "aria-label": "Pages" }).children(
						h.h2.attrs(sx(styles.heading)).children("Pages"),
						h.ul.attrs(sx(styles.list)).children(
							pages.map((each) =>
								h.li.key(each.id).children(
									h.button
										.attrs({
											type: "button",
											"aria-current": each.id === page?.id ? "page" : undefined,
											...sx(styles.row, styles.pick, each.id === page?.id && styles.current),
										})
										.on("click", DesignPageMessage.PickedPage({ page: each.id }))
										.children(h.span.attrs(sx(styles.name)).children(each.name)),
								),
							),
						),
					),
					h.section
						.attrs({ "aria-label": "Layers" })
						.children(
							h.h2.attrs(sx(styles.heading)).children("Layers"),
							tops.length === 0
								? h.p.attrs(sx(styles.none)).children("No layers on this page.")
								: h.ul
										.attrs(sx(styles.list))
										.children(tops.toReversed().flatMap((layer) => rows(layer, 0))),
						),
				),
				h.div.attrs({ role: "region", "aria-label": "Canvas", ...sx(styles.stage) }).children(
					model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
					canvas !== undefined && tops.length === 0
						? h.div
								.attrs(sx(styles.plane))
								.children(
									h.div
										.attrs(sx(styles.empty))
										.children(
											h.p.children("Nothing on this page yet."),
											file?.archived !== true &&
												Button(h, { size: "sm" })
													.on("click", DesignPageMessage.ClickedAddFrame(next))
													.children("Add a frame"),
										),
								)
						: h.div.attrs(sx(styles.plane)).children(
								tops.map((layer) =>
									h.div
										.key(layer.id)
										.attrs(sx(styles.artboard))
										.children(
											h.p
												.attrs(sx(styles.label))
												.children(layer.name === "" ? "Frame" : layer.name),
											draw(layer),
										),
								),
							),
				),
			),
		)
	},
})
