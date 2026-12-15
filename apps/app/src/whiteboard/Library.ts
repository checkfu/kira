import type { WhiteboardItem } from "@kira/board/WhiteboardItems"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { ArchiveLibraryItem, failureText, LibraryItems, readFailed } from "../Kira.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { LAYERS_DRAG, layersJson } from "../ui/uicontext/components/canvas/Clipboard.ts"
import { sceneToSvg, svgDataUrl } from "../ui/uicontext/components/canvas/Export.ts"
import { Shape } from "../ui/uicontext/components/canvas/Scene.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, corner, font, space, stroke } from "../ui/uicontext/components/tokens.stylex.ts"
import { chrome } from "../ui/uicontext/components/whiteboard/chrome.ts"
import { Icon } from "../ui/uicontext/components/whiteboard/icons.ts"

// The library beside the board: what the workspace put aside to use again. Pressing an item puts a
// copy in the middle of the view, and dragging one puts it where it is let go.

const LibraryMessage = UiSchema.TaggedEnum({
	ClickedItem: { shapes: Schema.Array(Shape) },
	ClickedRemove: { id: Schema.String, name: Schema.String },
	ClickedPutBack: { id: Schema.String },
	/** an item was taken out or put back, or could not be, and why */
	Archived: { reason: Schema.NullOr(Schema.String) },
	Closed: {},
})

const LibraryEvents = UiSchema.TaggedEnum({
	/** a copy of these is to go on the board */
	Picked: { shapes: Schema.Array(Shape) },
	Closed: {},
})

const NARROW = "@media (max-width: 639px)"

const styles = stylex.create({
	// clear of the tools above and the help button below; a phone's has the half over the tools
	panel: {
		position: "absolute",
		insetBlockStart: { default: 68, [NARROW]: "auto" },
		insetBlockEnd: { default: 64, [NARROW]: 64 },
		insetInlineEnd: 12,
		insetInlineStart: { default: "auto", [NARROW]: 12 },
		width: { default: 232, [NARROW]: "auto" },
		height: { default: "auto", [NARROW]: "50%" },
		zIndex: 1,
		display: "flex",
		flexDirection: "column",
		alignItems: "stretch",
		gap: space.sm,
		padding: space.md,
		boxSizing: "border-box",
	},
	head: { display: "flex", alignItems: "center", justifyContent: "space-between" },
	title: { margin: 0, fontSize: font.sm, color: color.fg },
	items: {
		display: "grid",
		gridTemplateColumns: "repeat(auto-fill, minmax(88px, 1fr))",
		alignContent: "start",
		gap: space.sm,
		minHeight: 0,
		flexGrow: 1,
		margin: 0,
		padding: 2,
		listStyleType: "none",
		overflowY: "auto",
	},
	item: { position: "relative" },
	// ink is drawn for a light sheet, so an item lies on one in either theme
	put: {
		display: "grid",
		placeItems: "center",
		width: "100%",
		height: 88,
		padding: space.xs,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: { default: color.line, ":hover": color.accent },
		borderRadius: corner.control,
		backgroundColor: "#ffffff",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	picture: { display: "block", maxWidth: "100%", maxHeight: 78, objectFit: "contain" },
	remove: { position: "absolute", insetBlockStart: 0, insetInlineEnd: 0, color: "#6b6b73" },
	words: { margin: 0, fontSize: font.sm, color: color.muted },
	problem: { margin: 0, fontSize: font.sm, color: color.danger },
	removed: {
		display: "flex",
		alignItems: "center",
		justifyContent: "space-between",
		gap: space.sm,
	},
})

/** The shapes the canvas can draw: one it can't read is left out. */
const drawable = Schema.decodeUnknownOption(Shape)

/** The items as they are drawn: their shapes, and a picture of them. */
const drawnOf = (items: ReadonlyArray<WhiteboardItem>) =>
	items.flatMap((item) => {
		const shapes = item.shapes.flatMap((shape) => Option.toArray(drawable(shape)))
		const drawing = sceneToSvg(shapes, { sketch: true, background: null, padding: 8 })
		return drawing === null ? [] : [{ ...item, shapes, src: svgDataUrl(drawing.svg) }]
	})

export const Library = Html.component({
	name: "WhiteboardLibrary",
	model: Schema.Struct({
		/** the item last taken out, which can be put back */
		removed: Schema.NullOr(Schema.Struct({ id: Schema.String, name: Schema.String })),
		error: Schema.NullOr(Schema.String),
	}),
	message: LibraryMessage,
	events: LibraryEvents,
	queries: { items: { query: LibraryItems, args: () => ({}) } },
}).make({
	init: () => ({ removed: null, error: null }),
	update: ($, message) => {
		const archive = (id: string, archived: boolean) =>
			ArchiveLibraryItem.make({ id, archived }).pipe(
				Command.match({
					onSuccess: () => LibraryMessage.Archived({ reason: null }),
					onFailure: (failure) => LibraryMessage.Archived({ reason: failureText(failure) }),
				}),
			)
		return LibraryMessage.match(message, {
			ClickedItem: ({ shapes }) => $.emit(LibraryEvents.Picked({ shapes })),
			ClickedRemove: ({ id, name }) => $.evolve({ removed: { id, name } }).run(archive(id, true)),
			ClickedPutBack: ({ id }) => $.evolve({ removed: null }).run(archive(id, false)),
			Archived: ({ reason }) =>
				$.evolve({ error: reason, ...(reason !== null && { removed: null }) }),
			Closed: () => $.emit(LibraryEvents.Closed()),
		})
	},
	view: (h, model) => {
		const read = AsyncResult.value(h.queries.items)
		const items = drawnOf(Option.getOrElse(read, () => []))
		return h.aside.attrs({ "aria-label": "Library", ...sx(chrome.island, styles.panel) }).children(
			h.div.attrs(sx(styles.head)).children(
				h.h2.attrs(sx(styles.title)).children("Library"),
				h.button
					.attrs({
						type: "button",
						"aria-label": "Close library",
						title: "Close library",
						...sx(chrome.icon),
					})
					.on("click", LibraryMessage.Closed())
					.children(Icon(h, "close")),
			),
			h.ul.attrs({ "aria-label": "Library items", ...sx(styles.items) }).children(
				items.map((item) =>
					h.li
						.key(item.id)
						.attrs(sx(styles.item))
						.children(
							h.button
								.attrs({
									type: "button",
									"aria-label": `Put ${item.name} on the board`,
									title: item.name,
									...sx(styles.put),
								})
								.draggable({ [LAYERS_DRAG]: layersJson(item.shapes) })
								.on("click", LibraryMessage.ClickedItem({ shapes: item.shapes }))
								.children(
									h.img.attrs({
										alt: "",
										src: item.src,
										// the button is what is dragged
										draggable: "false",
										...sx(styles.picture),
									}),
								),
							h.button
								.attrs({
									type: "button",
									"aria-label": `Remove ${item.name} from the library`,
									title: "Remove from the library",
									...sx(chrome.icon, styles.remove),
								})
								.on("click", LibraryMessage.ClickedRemove({ id: item.id, name: item.name }))
								.children(Icon(h, "close", 14)),
						),
				),
			),
			Option.isNone(read) &&
				readFailed(h.queries.items) &&
				h.p
					.attrs({ role: "alert", ...sx(styles.problem) })
					.children("The library couldn't be read."),
			Option.isSome(read) &&
				items.length === 0 &&
				model.removed === null &&
				h.p
					.attrs(sx(styles.words))
					.children(
						"Nothing here yet. Pick something on the board, and choose Add to library in its menu. Everyone here can use it.",
					),
			model.error !== null &&
				h.p.attrs({ role: "alert", ...sx(styles.problem) }).children(model.error),
			model.removed !== null &&
				h.div.attrs({ role: "status", ...sx(styles.words, styles.removed) }).children(
					`Removed ${model.removed.name}`,
					Button(h, { size: "sm" })
						.on("click", LibraryMessage.ClickedPutBack({ id: model.removed.id }))
						.children("Put back"),
				),
		)
	},
})
