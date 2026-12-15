import { Mount } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { buttonStyle } from "./Button.ts"
import { clockOf } from "./domain/AiInput.ts"
import { formatBytes } from "./domain/Upload.ts"
import { FileName, KindTile } from "./FileList.ts"
import { iconPaths } from "./icons/paths.ts"
import { iconStroke } from "./IconStroke.ts"
import { labels, localeOf } from "./Locale.ts"
import { recordFilesLabels } from "./locale/en/recordFiles.ts"
import {
	inFlight,
	isPicture,
	RecordFilesLogic,
	RecordFilesMessage,
	refusal,
	shownFiles,
} from "./RecordFiles.core.ts"
import type { RecordFile } from "./RecordFiles.core.ts"
import { liveRegion, sx, visuallyHidden } from "./Sx.ts"
import { color, corner, density, font, motion, space, stroke, state } from "./tokens.stylex.ts"
import { ReceiveFiles } from "./upload/Receive.ts"
import type { Received } from "./upload/Receive.ts"

export {
	isPicture,
	RECORD_FILE_MAX_BYTES,
	RecordFile,
	RecordFilesEvents,
	RecordFilesProps,
} from "./RecordFiles.core.ts"

const { t } = labels(recordFilesLabels)

// Files on a record in a browser: each row opens its file, a picture with its thumbnail, with Remove
// at its end. Add files chooses some; a drop anywhere on the page or a pasted screenshot adds them
// too. The rules are ./RecordFiles.core.ts, shared with the phone.
//
//   RecordFiles(h, {
//     key: `files:${issue.id}`,
//     props: { id: issue.id, files, can: ["add", "remove"], outcome },
//     onEmit: { RequestedAdd: ({ request, files }) => Msg.Added(...), RequestedRemove: ({ request, file }) => Msg.Removed(...) },
//   })

const styles = stylex.create({
	root: {
		display: "grid",
		gap: space.sm,
		minWidth: 0,
		borderRadius: corner.card,
		outlineWidth: 2,
		outlineStyle: "dashed",
		outlineColor: "transparent",
		outlineOffset: stroke.focusGap,
		transitionProperty: "outline-color",
		transitionDuration: motion.fast,
	},
	over: { outlineColor: color.accent },
	list: { listStyle: "none", margin: 0, padding: 0, display: "grid", gap: space.xxs },
	row: {
		display: "grid",
		gridTemplateColumns: "minmax(0, 1fr) auto",
		alignItems: "center",
		columnGap: space.xs,
		borderRadius: corner.control,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		transitionProperty: "opacity",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
	},
	pending: { opacity: 0.55 },
	open: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		minWidth: 0,
		minBlockSize: { default: density.row, "@media (pointer: coarse)": 44 },
		paddingInline: space.xs,
		color: color.fg,
		textDecoration: "none",
		borderRadius: corner.control,
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
	},
	thumb: {
		flexShrink: 0,
		inlineSize: 32,
		blockSize: 32,
		borderRadius: `calc(${corner.control} - 2px)`,
		objectFit: "cover",
		backgroundColor: color.raised,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		boxSizing: "border-box",
	},
	tile: { inlineSize: 32, blockSize: 32 },
	text: { display: "flex", flexDirection: "column", minWidth: 0 },
	name: { fontSize: font.sm },
	meta: { fontSize: font.meta, color: color.muted, fontVariantNumeric: "tabular-nums" },
	remove: {
		display: "grid",
		placeItems: "center",
		flexShrink: 0,
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.control,
		inlineSize: { default: `calc(${density.control} - 4px)`, "@media (pointer: coarse)": 44 },
		blockSize: { default: `calc(${density.control} - 4px)`, "@media (pointer: coarse)": 44 },
		color: {
			default: color.muted,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.fg },
		},
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
			":active": color.hover,
		},
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		transitionProperty: "background-color, transform",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
		transform: { default: "none", ":active": `scale(${motion.press})` },
	},
	bar: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.sm },
	// the file input sits inside the button-styled label, so the label takes its focus ring
	picker: {
		outline: { default: null, ":has(:focus-visible)": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: stroke.focusGap,
		cursor: "pointer",
	},
	// the one small control while quiet: dim at rest, the text's own color on hover and while its input has focus
	quiet: {
		color: {
			default: color.muted,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.fg },
			":has(:focus-visible)": color.fg,
		},
	},
	off: { opacity: state.disabled, cursor: "not-allowed" },
	hint: { margin: 0, fontSize: font.sm, color: color.faint },
	problem: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "baseline",
		gap: space.sm,
		margin: 0,
		fontSize: font.sm,
		color: color.danger,
	},
	dismiss: {
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		color: color.muted,
		fontSize: font.sm,
		cursor: "pointer",
		textDecoration: "underline",
		textUnderlineOffset: 2,
	},
})

const glyph = <M>(h: Html.H<M>, path: string, size = 15) =>
	h.svg
		.attrs({
			width: String(size),
			height: String(size),
			viewBox: "0 0 24 24",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.5",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
			...sx(iconStroke.w150),
		})
		.children(h.path.attr("d", path))

/** What a row says under the name: a recording's length, else the file's size. */
export const fileMeta = (file: Pick<RecordFile, "size" | "seconds">, locale?: string) =>
	file.seconds === undefined ? formatBytes(file.size, locale) : clockOf(file.seconds)

let made = 0
const fileOf = (file: File): RecordFile => ({
	id: `file-${Date.now().toString(36)}-${++made}`,
	name: file.name || "Pasted image.png",
	type: file.type,
	size: file.size,
	uri: URL.createObjectURL(file),
})
const received = (r: Received) =>
	r._tag === "Over"
		? RecordFilesMessage.MovedDrag({ over: r.where !== "none" })
		: RecordFilesMessage.Received({ files: r.files.map(fileOf) })

export const RecordFiles = /* @__PURE__ */ Html.component(RecordFilesLogic).make({
	view: (h, model) => {
		const props = h.props
		const locale = localeOf(h, props.locale)
		const files = shownFiles(props, model)
		const busy = inFlight(props, model) !== null
		const refused = refusal(props, model)
		const adds = props.can.includes("add")
		// quiet with no files: the one control that chooses some, and no words
		const small = props.quiet === true && files.length === 0
		const problems = [
			...model.refused.map((r) => r.message),
			...(refused === null ? [] : [refused]),
			...(model.pickFailed ? [t(h, "recordFiles.pickFailed")] : []),
		]
		return h.div
			.attrs({
				"data-over": model.over ? "" : undefined,
				"aria-busy": busy ? "true" : undefined,
				...sx(styles.root, model.over && styles.over),
			})
			.onMount(ReceiveFiles({ page: adds, disabled: !adds || busy }).pipe(Mount.map(received)))
			.children(
				files.length > 0 &&
					h.ul.attrs({ "aria-label": t(h, "recordFiles.list"), ...sx(styles.list) }).children(
						...files.map((file) =>
							h.li
								.key(file.id)
								.attrs({
									"aria-busy": file.pending === true ? "true" : undefined,
									...sx(styles.row, file.pending === true && styles.pending),
								})
								.children(
									h.a
										.attrs({
											href: file.uri,
											target: "_blank",
											rel: "noreferrer",
											...sx(styles.open),
										})
										.children(
											isPicture(file) && file.uri !== ""
												? h.img.attrs({
														src: file.uri,
														alt: "",
														loading: "lazy",
														...sx(styles.thumb),
													})
												: KindTile(h, file.name, styles.tile),
											h.span
												.attrs(sx(styles.text))
												.children(
													FileName(h, file.name, styles.name),
													h.span.attrs(sx(styles.meta)).children(fileMeta(file, locale)),
												),
										),
									props.can.includes("remove") &&
										file.pending !== true &&
										h.button
											.attrs({
												type: "button",
												"aria-label": t(h, "recordFiles.remove", { name: file.name }),
												title: t(h, "recordFiles.remove", { name: file.name }),
												disabled: busy ? "" : undefined,
												...sx(styles.remove),
											})
											.on("click", RecordFilesMessage.ClickedRemove({ file: file.id }))
											.children(glyph(h, iconPaths.close, 14)),
								),
						),
					),
				h.div.attrs(sx(styles.bar)).children(
					adds &&
						h.label
							.attrs({
								title: small ? t(h, "recordFiles.add") : undefined,
								...sx(
									...buttonStyle({ size: "sm", emphasis: "ghost" }),
									styles.picker,
									small && styles.quiet,
									busy && styles.off,
								),
							})
							.children(
								h.input
									.key("input")
									.attrs({
										type: "file",
										multiple: "",
										"aria-label": small ? t(h, "recordFiles.add") : undefined,
										...sx(visuallyHidden),
									})
									.disabled(busy)
									.value("")
									.on("change", ({ files: picked }) =>
										RecordFilesMessage.Received({ files: picked.map(fileOf) }),
									),
								glyph(h, iconPaths.attach),
								!small && t(h, busy ? "recordFiles.adding" : "recordFiles.add"),
							),
					files.length === 0 &&
						!small &&
						h.p
							.attrs(sx(styles.hint))
							.children(
								adds
									? `${t(h, "recordFiles.none")} ${t(h, "recordFiles.dropHint")}`
									: t(h, "recordFiles.none"),
							),
				),
				h.div.attrs({ role: "status", ...sx(liveRegion.quiet) }).children(
					problems.length > 0 &&
						h.p.attrs(sx(styles.problem)).children(
							problems.join(" "),
							h.button
								.attrs({ type: "button", ...sx(styles.dismiss) })
								.on("click", RecordFilesMessage.ClickedDismiss())
								.children(t(h, "recordFiles.dismiss")),
						),
				),
			)
	},
})
