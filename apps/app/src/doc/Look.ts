import { SHOWN_PICTURES } from "@kira/board/Files"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { docHead } from "../docHead.stylex.ts"
import { AttachFiles, EditDoc, failureText, settledAs } from "../Kira.ts"
import { Button, buttonStyle } from "../ui/uicontext/components/Button.ts"
import { EmojiPicker } from "../ui/uicontext/components/Emoji.ts"
import { Popover, PopoverTrigger } from "../ui/uicontext/components/Popover.ts"
import { sx, visuallyHidden } from "../ui/uicontext/components/Sx.ts"
import { ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { fileSrc } from "./Pictures.ts"
import { failedToast } from "../Toasts.ts"

// How a doc looks at its top: an emoji over its title, and a picture across the page. A doc has
// neither until someone adds one, from two quiet words over the title that show while the top of
// the page is pointed at (always, with a finger). Both are edits of the doc like its title: lines
// of its history, undone as any is. The picture is stored with the doc's files first.

/** What the picker offers: the kinds the server shows as a cover. */
const PICTURES = [...SHOWN_PICTURES].join(",")

const styles = stylex.create({
	// over the title, in the page's own space above it: adding nothing moves nothing. With a finger
	// the words always show and are taller than that space, so they have a line of their own.
	adds: {
		position: { default: "absolute", "@media (hover: none)": "static" },
		marginInlineStart: { default: null, "@media (hover: none)": -8 },
		insetBlockEnd: "100%",
		insetInlineStart: -8,
		display: "flex",
		paddingBlockEnd: 2,
		opacity: {
			default: 0,
			[stylex.when.ancestor(":hover", docHead)]: 1,
			[stylex.when.ancestor(":has(:focus-visible)", docHead)]: 1,
			[stylex.when.ancestor(":has(:popover-open)", docHead)]: 1,
			"@media (hover: none)": 1,
		},
	},
	quiet: { color: { default: color.faint, ":hover": color.fg }, fontWeight: 400 },
	// the file field is in the label and not drawn: the label shows where the keyboard is
	picks: {
		cursor: "pointer",
		outline: { default: "none", ":focus-within": `2px solid ${color.focusRing}` },
	},
	icon: {
		alignSelf: "start",
		display: "grid",
		placeItems: "center",
		width: 52,
		height: 52,
		marginInlineStart: -6,
		padding: 0,
		borderWidth: 0,
		borderRadius: 8,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		fontSize: 40,
		lineHeight: 1,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	shown: { cursor: "default", backgroundColor: "transparent" },
	remove: { display: "flex", justifyContent: "flex-end", paddingInline: 8, paddingBlockEnd: 8 },
	cover: {
		position: "relative",
		height: "clamp(140px, 24vh, 240px)",
		backgroundColor: color.hover,
	},
	picture: { display: "block", width: "100%", height: "100%", objectFit: "cover" },
	onCover: {
		position: "absolute",
		insetBlockEnd: 12,
		insetInlineEnd: 12,
		display: "flex",
		gap: 2,
		padding: 2,
		borderRadius: 8,
		backgroundColor: color.panel,
		fontSize: font.base,
		opacity: {
			default: 0,
			[stylex.when.ancestor(":hover", docHead)]: 1,
			[stylex.when.ancestor(":has(:focus-visible)", docHead)]: 1,
			"@media (hover: none)": 1,
		},
	},
})

/** Says why the doc does not look as asked. */
const failedLook = (title: string) => failedToast("doc:look", title)

const CoverPickMessage = UiSchema.TaggedEnum({
	Picked: { file: Schema.instanceOf(globalThis.File) },
	/** the picture is with the doc's files, or why it is not */
	Stored: { file: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

/** A button that picks a picture, stores it with the doc's files and puts it across the top. */
const CoverPick = Html.component({
	name: "DocCoverPick",
	props: Schema.Struct({
		id: Schema.String,
		/** the cover now: what the edit says it replaces */
		cover: Schema.NullOr(Schema.String),
		label: Schema.String,
	}),
	model: Schema.Struct({ storing: Schema.Boolean }),
	message: CoverPickMessage,
	restore: false,
}).make({
	init: () => ({ storing: false }),
	update: {
		Picked: ($, { file }) => {
			if ($.model.storing) {
				return $.model
			}
			// a browser's file chooser can be asked for any file, whatever the field accepts
			if (!SHOWN_PICTURES.has(file.type)) {
				return $.set($.model).send(
					ToastProvider,
					failedLook(`${file.name} isn't a picture a cover can show.`),
				)
			}
			return $.evolve({ storing: true }).run(
				AttachFiles.make({
					homeType: "doc",
					home: $.props.id,
					files: [file],
				}).pipe(
					Command.match({
						onSuccess: ([stored]) =>
							CoverPickMessage.Stored({ file: stored?.id ?? null, reason: null }),
						onFailure: (failure) =>
							CoverPickMessage.Stored({ file: null, reason: failureText(failure) }),
					}),
				),
			)
		},
		Stored: ($, { file, reason }) =>
			file === null
				? $.evolve({ storing: false }).send(
						ToastProvider,
						failedLook(reason ?? "The picture couldn't be stored."),
					)
				: $.set($.model).run(
						EditDoc.make({ id: $.props.id, field: "cover", was: $.props.cover, to: file }).pipe(
							settledAs((why) => CoverPickMessage.Settled({ reason: why })),
						),
					),
		Settled: ($, { reason }) => {
			const done = $.evolve({ storing: false })
			return reason === null ? done : done.send(ToastProvider, failedLook(reason))
		},
	},
	view: (h, model) =>
		h.label
			.attrs(sx(...buttonStyle({ size: "sm", emphasis: "ghost" }), styles.quiet, styles.picks))
			.children(
				h.input
					.attrs({
						type: "file",
						accept: PICTURES,
						"aria-label": h.props.label,
						"aria-busy": model.storing ? "true" : undefined,
						...sx(visuallyHidden),
					})
					.value("")
					.on("change", ({ files }) => {
						const [file] = files
						return file === undefined ? undefined : CoverPickMessage.Picked({ file })
					}),
				h.span
					.attrs({ "aria-hidden": "true" })
					.children(model.storing ? "Uploading…" : h.props.label),
			),
})

const DocCoverMessage = UiSchema.TaggedEnum({
	ClickedRemove: {},
	Settled: { reason: Schema.NullOr(Schema.String) },
})

/** The picture across the top of a doc's page, with what changes it or takes it away. */
export const DocCover = Html.component({
	name: "DocCover",
	props: Schema.Struct({ id: Schema.String, cover: Schema.String, archived: Schema.Boolean }),
	model: Schema.Struct({}),
	message: DocCoverMessage,
}).make({
	init: () => ({}),
	update: {
		ClickedRemove: ($) =>
			$.run(
				EditDoc.make({ id: $.props.id, field: "cover", was: $.props.cover, to: null }).pipe(
					settledAs((reason) => DocCoverMessage.Settled({ reason })),
				),
			),
		Settled: ($, { reason }) =>
			reason === null ? $.model : $.set($.model).send(ToastProvider, failedLook(reason)),
	},
	view: (h) =>
		h.div.attrs(sx(styles.cover, docHead)).children(
			h.img.attrs({ src: fileSrc(h.props.cover), alt: "", ...sx(styles.picture) }),
			!h.props.archived &&
				h.div.attrs({ role: "group", "aria-label": "Cover", ...sx(styles.onCover) }).children(
					CoverPick(h, {
						key: "change",
						props: { id: h.props.id, cover: h.props.cover, label: "Change cover" },
					}),
					Button(h, { size: "sm", emphasis: "ghost", style: styles.quiet })
						.on("click", DocCoverMessage.ClickedRemove())
						.children("Remove cover"),
				),
		),
})

const DocMarkMessage = UiSchema.TaggedEnum({
	Toggled: { open: Schema.Boolean },
	/** an emoji, or null to have none */
	Picked: { icon: Schema.NullOr(Schema.String) },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

/** The emoji over a doc's title, and what can be added to the top of the page while it isn't there. */
export const DocMark = Html.component({
	name: "DocMark",
	props: Schema.Struct({
		id: Schema.String,
		icon: Schema.NullOr(Schema.String),
		cover: Schema.NullOr(Schema.String),
		archived: Schema.Boolean,
	}),
	model: Schema.Struct({ picking: Schema.Boolean }),
	message: DocMarkMessage,
	restore: false,
}).make({
	init: () => ({ picking: false }),
	update: {
		Toggled: ($, { open }) => $.evolve({ picking: open }),
		Picked: ($, { icon }) => {
			const closed = $.evolve({ picking: false })
			return icon === $.props.icon
				? closed
				: closed.run(
						EditDoc.make({ id: $.props.id, field: "icon", was: $.props.icon, to: icon }).pipe(
							settledAs((reason) => DocMarkMessage.Settled({ reason })),
						),
					)
		},
		Settled: ($, { reason }) =>
			reason === null ? $.model : $.set($.model).send(ToastProvider, failedLook(reason)),
	},
	view: (h, model) => {
		const { id, icon, cover, archived } = h.props
		if (archived) {
			return icon === null
				? h.span.attrs({ hidden: "" })
				: h.span.attrs({ "aria-hidden": "true", ...sx(styles.icon, styles.shown) }).children(icon)
		}
		const target = `doc-icon-${id}`
		return h.div.children(
			(icon === null || cover === null) &&
				h.div
					.attrs({ role: "group", "aria-label": "Add to this doc", ...sx(styles.adds) })
					.children(
						icon === null &&
							PopoverTrigger(h, {
								target,
								style: buttonStyle({ size: "sm", emphasis: "ghost", style: styles.quiet }),
							}).children("Add icon"),
						cover === null &&
							CoverPick(h, { key: "cover", props: { id, cover, label: "Add cover" } }),
					),
			icon !== null &&
				PopoverTrigger(h, { target, style: styles.icon })
					.attrs({ "aria-label": "Change icon", title: "Change icon" })
					.children(icon),
			// one popover for either button: it is placed by the button there is as it is drawn
			h.div.key(icon === null ? "add" : "change").children(
				Popover(h, {
					id: target,
					open: model.picking,
					onToggle: (open) => DocMarkMessage.Toggled({ open }),
					label: "Icon",
					children: [
						model.picking &&
							EmojiPicker(h, {
								key: "emoji",
								props: icon === null ? {} : { mine: [icon] },
								onEmit: {
									Picked: ({ emoji, on }) => DocMarkMessage.Picked({ icon: on ? emoji : null }),
								},
							}),
						icon !== null &&
							h.div.attrs(sx(styles.remove)).children(
								Button(h, { size: "sm", emphasis: "ghost" })
									.on("click", DocMarkMessage.Picked({ icon: null }))
									.children("Remove icon"),
							),
					],
				}),
			),
		)
	},
})
