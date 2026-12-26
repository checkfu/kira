import type { WhiteboardItem } from "@kira/board/WhiteboardItems"
import { Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import {
	ArchiveLibraryItem,
	failureText,
	LibraryItems,
	readFailed,
	RenameLibraryItem,
} from "../Kira.ts"
import type { Failure } from "../kira/Client.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { LAYERS_DRAG, layersJson } from "../ui/uicontext/components/canvas/Clipboard.ts"
import { sceneToSvg, svgDataUrl } from "../ui/uicontext/components/canvas/Export.ts"
import { Shape } from "../ui/uicontext/components/canvas/Scene.ts"
import { Input } from "../ui/uicontext/components/FormControls.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, corner, font, space, stroke } from "../ui/uicontext/components/tokens.stylex.ts"
import { chrome } from "../ui/uicontext/components/whiteboard/chrome.ts"
import { Icon } from "../ui/uicontext/components/whiteboard/icons.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { stillOpen } from "../StillOpen.ts"

// The library beside the board: what the workspace put aside to use again. Pressing an item puts a
// copy in the middle of the view, and dragging one puts it where it is let go.

const LibraryMessage = UiSchema.TaggedEnum({
	ClickedItem: { shapes: Schema.Array(Shape) },
	ClickedRemove: { id: Schema.String, name: Schema.String },
	/** an item's name pressed: it becomes a field, typed in, then kept or let go */
	ClickedName: { id: Schema.String, name: Schema.String },
	ReadiedName: {},
	TypedName: { name: Schema.String },
	KeptName: {},
	LeftName: {},
	ClickedUndo: {},
	/** a change to the library was made, or could not be, and why */
	Changed: { reason: Schema.NullOr(Schema.String) },
	Closed: {},
})

const LibraryEvents = UiSchema.TaggedEnum({
	/** a copy of these is to go on the board */
	Picked: { shapes: Schema.Array(Shape) },
	Closed: {},
})

/** The last change made here, with what takes it back. */
const Done = UiSchema.TaggedEnum({
	Removed: { id: Schema.String, name: Schema.String },
	Renamed: { id: Schema.String, was: Schema.String, name: Schema.String },
})

const NameField = Html.ref("WhiteboardLibrary.name", "input")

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
	// an item lies on the board's own sheet, its ink turned over in the dark (base.css)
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
		backgroundColor: "light-dark(#ffffff, #121212)",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	name: {
		display: "block",
		width: "100%",
		padding: 2,
		borderWidth: 0,
		backgroundColor: "transparent",
		color: color.muted,
		fontFamily: "inherit",
		fontSize: font.xs,
		textAlign: "center",
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		cursor: "text",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	picture: { display: "block", maxWidth: "100%", maxHeight: 78, objectFit: "contain" },
	// over the drawing's corner, so it waits for the pointer or a key where there is one to point with
	remove: {
		position: "absolute",
		insetBlockStart: 1,
		insetInlineEnd: 1,
		color: color.muted,
		backgroundColor: { default: "light-dark(#ffffff, #121212)", ":hover": color.hover },
		opacity: {
			default: 1,
			"@media (hover: hover) and (pointer: fine)": {
				default: 0,
				":focus-visible": 1,
				[stylex.when.ancestor(":hover")]: 1,
			},
		},
	},
	words: { margin: 0, fontSize: font.sm, color: color.muted },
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
		done: Schema.NullOr(Done),
		/** the item being renamed: its name before, and as typed so far */
		naming: Schema.NullOr(
			Schema.Struct({ id: Schema.String, was: Schema.String, name: Schema.String }),
		),
		error: Schema.NullOr(Schema.String),
	}),
	message: LibraryMessage,
	events: LibraryEvents,
	queries: { items: { query: LibraryItems, args: () => ({}) } },
}).make({
	init: () => ({ done: null, naming: null, error: null }),
	update: ($, message) => {
		const told = {
			onSuccess: () => LibraryMessage.Changed({ reason: null }),
			onFailure: (failure: typeof Failure.Type) =>
				LibraryMessage.Changed({ reason: failureText(failure) }),
		}
		const archive = (id: string, archived: boolean) =>
			ArchiveLibraryItem.make({ id, archived }).pipe(Command.match(told))
		const rename = (id: string, name: string) =>
			RenameLibraryItem.make({ id, name }).pipe(Command.match(told))
		return LibraryMessage.match(message, {
			ClickedItem: ({ shapes }) => $.emit(LibraryEvents.Picked({ shapes })),
			ClickedRemove: ({ id, name }) =>
				$.evolve({ done: Done.Removed({ id, name }) }).run(archive(id, true)),
			ClickedName: ({ id, name }) =>
				$.evolve({ naming: { id, was: name, name } }).run(
					HtmlCommand.focus(NameField, () => LibraryMessage.ReadiedName()),
					HtmlCommand.select(NameField, () => LibraryMessage.ReadiedName()),
				),
			ReadiedName: () => $.model,
			TypedName: ({ name }) =>
				$.model.naming === null ? $.model : $.evolve({ naming: { ...$.model.naming, name } }),
			// an empty name, or the one it had, changes nothing
			KeptName: () => {
				const { naming } = $.model
				const name = naming?.name.trim() ?? ""
				return naming === null || name === "" || name === naming.was
					? $.evolve({ naming: null })
					: $.evolve({
							naming: null,
							done: Done.Renamed({ id: naming.id, was: naming.was, name }),
						}).run(rename(naming.id, name))
			},
			LeftName: () => $.evolve({ naming: null }),
			ClickedUndo: () => {
				const { done } = $.model
				return done === null
					? $.model
					: $.evolve({ done: null }).run(
							done._tag === "Removed" ? archive(done.id, false) : rename(done.id, done.was),
						)
			},
			Changed: ({ reason }) => $.evolve({ error: reason, ...(reason !== null && { done: null }) }),
			Closed: () => $.emit(LibraryEvents.Closed()),
		})
	},
	view: (h, model) => {
		const read = stillOpen(h.queries.items)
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
			items.length > 0 &&
				h.ul.attrs({ "aria-label": "Library items", ...sx(styles.items) }).children(
					items.map((item) =>
						h.li
							.key(item.id)
							.attrs(sx(styles.item, stylex.defaultMarker()))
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
											"data-board-ink": "",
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
								model.naming?.id === item.id
									? Input(h, { size: "sm" })
											.ref(NameField)
											.attrs({
												type: "text",
												"aria-label": `Name of ${item.name}`,
												maxlength: "80",
												autocomplete: "off",
											})
											.value(model.naming.name)
											.on("input", ({ value }) => LibraryMessage.TypedName({ name: value }))
											.on("blur", LibraryMessage.KeptName())
											.on(
												"keydown",
												({ key, composing }) =>
													composing
														? undefined
														: key === "Enter"
															? LibraryMessage.KeptName()
															: key === "Escape"
																? LibraryMessage.LeftName()
																: undefined,
												{ preventDefault: true },
											)
									: h.button
											.attrs({
												type: "button",
												"aria-label": `Rename ${item.name}`,
												title: "Rename",
												...sx(styles.name),
											})
											.on("click", LibraryMessage.ClickedName({ id: item.id, name: item.name }))
											.children(item.name),
							),
					),
				),
			Option.isNone(read) &&
				readFailed(h.queries.items) &&
				InlineNotice(h, { tone: "danger", text: "The library couldn't be read." }),
			Option.isSome(read) &&
				items.length === 0 &&
				model.done === null &&
				h.p
					.attrs(sx(styles.words))
					.children(
						"Nothing here yet. Pick something on the board, and choose Add to library in its menu. Everyone here can use it.",
					),
			model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
			model.done !== null &&
				h.div
					.attrs({ role: "status", ...sx(styles.words, styles.removed) })
					.children(
						model.done._tag === "Removed"
							? `Removed ${model.done.name}`
							: `Renamed to ${model.done.name}`,
						Button(h, { size: "sm" }).on("click", LibraryMessage.ClickedUndo()).children("Undo"),
					),
		)
	},
})
