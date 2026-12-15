import { Mount, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import {
	acceptAttribute,
	checkFiles,
	describeAccept,
	formatBytes,
	uploadFraction,
	UploadAccept,
	UploadItem,
	UploadRefusal,
	uploadStatus,
} from "../domain/Upload.ts"
import { FileName } from "../FileList.ts"
import { KeepFocus } from "../KeepFocus.ts"
import { sx } from "../Sx.ts"
import { touch } from "../Touch.ts"
import { touchArea } from "../touch.stylex.ts"
import { color, corner, font, leading, motion, space, stroke, weight } from "../tokens.stylex.ts"
import { CloseGlyph, FileThumb, ProgressTrack, uploadWords } from "./parts.ts"
import { ReceiveFiles } from "./Receive.ts"
import type { Received } from "./Receive.ts"
import { iconStroke } from "../IconStroke.ts"
import { countLabel, labels, localeOf, localeSource } from "../Locale.ts"
import { fileFieldLabels } from "../locale/en/fileField.ts"

const { t } = labels(fileFieldLabels)

// File Field: a file input that sits with a form's other fields, the same height and edge. With one
// file it holds the file itself (its name, size and a remove button); with several it lists them
// under the field. Files can be dropped on it too. Each chosen file can carry its upload's progress
// and Outcome, so a form can upload as soon as a file is picked and submit when it's done.
//
// Wrap it in a Form Field for its label, hint and error: pass the attributes the field hands over
// as `field`.

const FileFieldMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	ReceivedFiles: { files: Schema.Array(Schema.instanceOf(File)) },
	MovedDrag: { over: Schema.Boolean },
	ClickedRemove: { id: Schema.String },
	ClickedRetry: { id: Schema.String },
})
type FileFieldMessage = typeof FileFieldMessage.Type

export const FileFieldEvents = /* @__PURE__ */ UiSchema.TaggedEnum({
	/** files that passed the rules; with one file, the new one replaces the old */
	RequestedPick: { files: Schema.Array(Schema.instanceOf(File)) },
	/** files the rules turned away; the field says why under itself */
	Refused: { refused: Schema.Array(UploadRefusal) },
	RequestedRemove: { id: Schema.String },
	RequestedRetry: { id: Schema.String },
})

export const FileFieldProps = /* @__PURE__ */ Schema.Struct({
	/** the control's name, when no Form Field's label names it */
	label: Schema.optional(Schema.String),
	/** the attributes a Form Field hands its control: id, description and error wiring */
	field: Schema.optional(
		Schema.Struct({
			id: Schema.String,
			"aria-describedby": Schema.UndefinedOr(Schema.String),
			"aria-invalid": Schema.UndefinedOr(Schema.Literal("true")),
			"aria-labelledby": Schema.optional(Schema.UndefinedOr(Schema.String)),
		}),
	),
	/** the chosen files, with their upload's progress and Outcome when they upload at once */
	value: Schema.Array(UploadItem),
	accept: Schema.optional(UploadAccept),
	/** take several files; one by default */
	multiple: Schema.optional(Schema.Boolean),
	/** the text in the empty field; the accepted types and size by default */
	placeholder: Schema.optional(Schema.String),
	disabled: Schema.optional(Schema.Boolean),
	locale: Schema.optional(Schema.String),
})
export type FileFieldProps = typeof FileFieldProps.Type

const FileFieldModel = /* @__PURE__ */ Schema.Struct({
	over: Schema.Boolean,
	refused: Schema.Array(UploadRefusal),
})

const styles = stylex.create({
	root: { display: "grid", gap: space.sm, minWidth: 0 },
	control: {
		position: "relative",
		display: "flex",
		alignItems: "center",
		gap: space.md,
		inlineSize: "100%",
		minWidth: 0,
		// its height and border are touch.fieldFrame's, so the input laid over it is a whole target
		paddingBlock: space.xxs,
		paddingInlineStart: space.xs,
		paddingInlineEnd: space.xs,
		borderColor: {
			default: color.controlLine,
			":hover": {
				default: null,
				"@media (hover: hover) and (pointer: fine)": `color-mix(in srgb, ${color.controlLine} 50%, ${color.fg})`,
			},
			":has(> input:focus-visible)": color.focusRing,
		},
		borderRadius: corner.control,
		backgroundColor: color.panel,
		transitionProperty: "border-color, background-color",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
		outline: {
			default: "none",
			":has(> input:focus-visible)": `${stroke.focus} solid ${color.focusRing}`,
		},
		outlineOffset: 0,
	},
	invalid: { borderColor: color.danger },
	over: {
		borderColor: color.fg,
		borderStyle: "dashed",
		backgroundColor: `color-mix(in srgb, ${color.fg} 4%, ${color.panel})`,
	},
	disabled: { backgroundColor: color.raised, borderColor: color.lineStrong, color: color.muted },
	input: {
		position: "absolute",
		inset: 0,
		width: "100%",
		height: "100%",
		margin: 0,
		opacity: 0,
		cursor: { default: "pointer", ":disabled": "not-allowed" },
		fontSize: 0,
	},
	choose: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		flexShrink: 0,
		height: { default: 26, "@media (pointer: coarse)": 32 },
		paddingInline: space.md,
		borderRadius: corner.tag,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.lineStrong,
		backgroundColor: color.raised,
		color: color.fg,
		fontSize: font.sm,
		fontWeight: weight.medium,
		whiteSpace: "nowrap",
		pointerEvents: "none",
	},
	placeholder: {
		flexGrow: 1,
		minWidth: 0,
		color: color.faint,
		fontSize: font.sm,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		pointerEvents: "none",
	},
	chosen: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		flexGrow: 1,
		minWidth: 0,
		pointerEvents: "none",
		paddingInlineStart: space.xxs,
	},
	text: { display: "grid", gap: 1, flexGrow: 1, minWidth: 0 },
	name: { fontSize: font.sm, fontWeight: weight.medium, color: color.fg },
	meta: {
		color: color.muted,
		fontSize: font.xs,
		fontVariantNumeric: "tabular-nums",
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	failed: { color: color.danger },
	// the remove and retry buttons sit over the input, so a press on them isn't a press on the field
	icon: {
		position: "relative",
		zIndex: 1,
		display: "grid",
		placeItems: "center",
		flexShrink: 0,
		width: { default: 26, "@media (pointer: coarse)": 36 },
		height: { default: 26, "@media (pointer: coarse)": 36 },
		// and a finger gets 44px around them
		"::after": {
			content: touchArea.content,
			position: "absolute",
			insetInline: touchArea.reach,
			insetBlock: touchArea.reach,
		},
		padding: 0,
		borderWidth: 0,
		borderRadius: `calc(${corner.control} - 2px)`,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: {
			default: color.muted,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.fg },
		},
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		transform: { default: null, ":active": `scale(${motion.press})` },
		transitionProperty: "background-color, color, transform",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.easeOut,
	},
	retryText: {
		width: "auto",
		paddingInline: space.sm,
		fontFamily: "inherit",
		fontSize: font.xs,
		fontWeight: weight.medium,
		color: color.fg,
	},
	list: { display: "grid", gap: space.xxs, margin: 0, padding: 0, listStyle: "none" },
	row: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		minWidth: 0,
		paddingBlock: space.xs,
		paddingInline: space.xs,
		borderRadius: corner.control,
		backgroundColor: {
			default: "transparent",
			"@media (hover: hover) and (pointer: fine)": {
				default: "transparent",
				":hover": color.hover,
			},
		},
	},
	track: { display: "block", marginBlockStart: space.xxs },
	refusal: {
		margin: 0,
		color: color.danger,
		fontSize: font.sm,
		lineHeight: leading.label,
		overflowWrap: "anywhere",
	},
})

const fromReceived = (received: Received): FileFieldMessage =>
	received._tag === "Over"
		? FileFieldMessage.MovedDrag({ over: received.where === "zone" })
		: FileFieldMessage.ReceivedFiles({ files: received.files })

const metaOf = (h: Html.H<FileFieldMessage>, item: UploadItem, locale?: string) => {
	const status = uploadStatus(item)
	if (status === "failed") {
		return item.outcome?._tag === "Refused"
			? item.outcome.reason
			: uploadWords(h, locale).say("upload.couldntUpload")
	}
	const progress = {
		percent: Math.round(uploadFraction(item) * 100),
		size: formatBytes(item.size, locale),
	}
	if (status === "uploading") {
		return t(h, "fileField.percentOf", progress)
	}
	if (status === "paused") {
		return t(h, "fileField.percentOfPaused", progress)
	}
	return formatBytes(item.size, locale)
}

const PaperClip = <M>(h: Html.H<M>) =>
	h.svg
		.attrs({ width: "14", height: "14", viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true" })
		.children(
			h.path.attrs({
				d: "m13.5 7.5-5.3 5.3a3.2 3.2 0 0 1-4.5-4.5l5.6-5.6a2.1 2.1 0 0 1 3 3L6.7 11.3a1 1 0 0 1-1.5-1.5l5-5",
				stroke: "currentColor",
				"stroke-width": "1.4",
				"stroke-linecap": "round",
				"stroke-linejoin": "round",
				...sx(iconStroke.w140),
			}),
		)

const Item = (h: Html.H<FileFieldMessage>, item: UploadItem, locale: string | undefined) => {
	const status = uploadStatus(item)
	return [
		FileThumb(h, item, 24),
		h.span
			.attrs(sx(styles.text))
			.children(
				FileName(h, item.name, styles.name),
				h.span
					.attrs(sx(styles.meta, status === "failed" && styles.failed))
					.children(metaOf(h, item, locale)),
				(status === "uploading" || status === "paused") &&
					ProgressTrack(h, uploadFraction(item), { style: styles.track }),
			),
	] as const
}

export const FileField = /* @__PURE__ */ Html.component({
	name: "FileField",
	props: FileFieldProps,
	model: FileFieldModel,
	message: FileFieldMessage,
	events: FileFieldEvents,
	reads: { locale: localeSource },
	restore: () => ({ over: false, refused: [] }),
}).make({
	init: () => ({ over: false, refused: [] }),
	update: {
		ReceivedFiles: ($, { files }) => {
			if ($.props.disabled === true || files.length === 0) {
				return $.evolve({ over: false })
			}
			const multiple = $.props.multiple === true
			const locale = localeOf($, $.props.locale)
			const { accepted, refused } = checkFiles(
				multiple ? files : files.slice(0, 1),
				$.props.accept,
				multiple ? $.props.value.length : 0,
				locale,
				uploadWords($, locale),
			)
			const step = $.evolve({ over: false, refused })
			const picked =
				accepted.length > 0 ? step.emit(FileFieldEvents.RequestedPick({ files: accepted })) : step
			return refused.length > 0 ? picked.emit(FileFieldEvents.Refused({ refused })) : picked
		},
		MovedDrag: ($, { over }) =>
			$.model.over === over
				? $.model
				: $.evolve({ over: $.props.disabled === true ? false : over }),
		ClickedRemove: ($, { id }) =>
			$.props.disabled === true
				? $.model
				: $.evolve({ refused: [] }).emit(FileFieldEvents.RequestedRemove({ id })),
		ClickedRetry: ($, { id }) =>
			$.props.disabled === true ? $.model : $.emit(FileFieldEvents.RequestedRetry({ id })),
	},
	view: (h, model) => {
		const props = h.props
		const multiple = props.multiple === true
		const disabled = props.disabled === true
		const single = multiple ? undefined : props.value[0]
		const max = props.accept?.maxFiles
		// a Form Field's description already gives the rules, so the field doesn't repeat them
		const locale = localeOf(h, props.locale)
		const rules =
			props.field?.["aria-describedby"] === undefined
				? describeAccept(props.accept, locale, uploadWords(h, locale))
				: ""
		const placeholder =
			multiple && props.value.length > 0
				? max !== undefined && props.value.length >= max
					? t(h, "fileField.thatsTheMost", { files: countLabel(h, max, "file", locale) })
					: t(h, "fileField.addMore")
				: (props.placeholder ??
					(rules || t(h, multiple ? "fileField.noFilesChosen" : "fileField.noFileChosen")))
		const invalid = props.field?.["aria-invalid"] === "true" || model.refused.length > 0
		const errorId = h.id("refused")
		const describedBy = [
			props.field?.["aria-describedby"],
			model.refused.length > 0 ? errorId : undefined,
		]
			.filter((id) => id !== undefined)
			.join(" ")
		const remove = (item: UploadItem) =>
			!disabled &&
			h.button
				.key(`remove-${item.id}`)
				.attrs({
					type: "button",
					"aria-label": t(h, "fileField.removeName", { name: item.name }),
					title: t(h, "fileField.remove"),
					...sx(styles.icon),
				})
				.on("click", FileFieldMessage.ClickedRemove({ id: item.id }))
				.children(CloseGlyph(h))
		const retry = (item: UploadItem) =>
			!disabled &&
			uploadStatus(item) === "failed" &&
			h.button
				.key(`retry-${item.id}`)
				.attrs({
					type: "button",
					"aria-label": t(h, "fileField.retryName", { name: item.name }),
					...sx(styles.icon, styles.retryText),
				})
				.on("click", FileFieldMessage.ClickedRetry({ id: item.id }))
				.children(t(h, "fileField.retry"))
		return h.div.attrs(sx(styles.root)).children(
			h.div
				.key("control")
				.attrs({
					"data-over": model.over ? "" : undefined,
					...sx(
						touch.fieldFrame,
						styles.control,
						invalid && styles.invalid,
						model.over && styles.over,
						disabled && styles.disabled,
					),
				})
				.onMount(ReceiveFiles({ page: false, disabled }).pipe(Mount.map(fromReceived)))
				.children(
					h.input
						.key("input")
						.attrs({
							type: "file",
							id: props.field?.id,
							multiple: multiple ? "" : undefined,
							accept: acceptAttribute(props.accept),
							"aria-label": props.field === undefined ? props.label : undefined,
							"aria-labelledby": props.field?.["aria-labelledby"],
							"aria-describedby": describedBy === "" ? undefined : describedBy,
							"aria-invalid": invalid ? "true" : undefined,
							...sx(styles.input),
						})
						.disabled(disabled)
						.value("")
						.on("change", ({ files }) => FileFieldMessage.ReceivedFiles({ files })),
					single === undefined
						? [
								h.span
									.key("choose")
									.attrs(sx(styles.choose))
									.children(
										PaperClip(h),
										multiple ? t(h, "fileField.chooseFiles") : t(h, "fileField.chooseFile"),
									),
								h.span.key("placeholder").attrs(sx(styles.placeholder)).children(placeholder),
							]
						: [
								h.span
									.key(`chosen-${single.id}`)
									.attrs(sx(styles.chosen))
									.children(...Item(h, single, localeOf(h, props.locale))),
								retry(single),
								remove(single),
							],
				),
			model.refused.length > 0 &&
				h.p
					.key("refused")
					.attrs({ id: errorId, role: "alert", ...sx(styles.refusal) })
					.children(model.refused.map((r) => r.message).join(" ")),
			multiple &&
				props.value.length > 0 &&
				h.ul
					.key("list")
					.attrs({ "aria-label": props.label ?? t(h, "fileField.chosenFiles"), ...sx(styles.list) })
					.onMount(KeepFocus({}))
					.children(
						props.value.map((item) =>
							h.li
								.key(item.id)
								.attrs(sx(styles.row))
								.children(...Item(h, item, localeOf(h, props.locale)), retry(item), remove(item)),
						),
					),
		)
	},
})
