import { Component, Mount } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import type { UploadRefusal, UploadWords } from "../domain/Upload.ts"
import { KindTile } from "../FileList.ts"
import { sx } from "../Sx.ts"
import type { Style } from "../Sx.ts"
import { color, corner, font, leading, motion, space, density, stroke } from "../tokens.stylex.ts"
import { ShowThumbnail } from "./Receive.ts"
import { iconStroke } from "../IconStroke.ts"
import { countLabel, labels } from "../Locale.ts"
import { partsLabels } from "../locale/en/parts.ts"
import { uploadLabels } from "../locale/en/upload.ts"
import type { Reader } from "../locale/labels.ts"

const { t } = labels(partsLabels)
const words = labels(uploadLabels)

/** The upload sentences (hints, refusals, totals) in the reader's language, for the helpers in `domain/Upload.ts`. */
export const uploadWords = (from: Reader, locale?: string): UploadWords => ({
	say: (key, vars) => words.t(from, key, vars),
	files: (n) => countLabel(from, n, "file", locale),
})

// Pieces the upload controls share: the upload mark, a file's thumbnail or kind tile, a thin
// progress bar, and the list of files the rules turned away.

const styles = stylex.create({
	thumb: {
		position: "relative",
		display: "grid",
		flexShrink: 0,
		overflow: "hidden",
		borderRadius: `calc(${corner.card} - 4px)`,
	},
	tile: { gridRow: "1", gridColumn: "1", width: "100%", height: "100%" },
	image: {
		gridRow: "1",
		gridColumn: "1",
		width: "100%",
		height: "100%",
		objectFit: "cover",
		backgroundColor: color.raised,
	},
	size: (px: string) => ({ width: px, height: px }),
	track: {
		position: "relative",
		display: "block",
		height: 4,
		overflow: "hidden",
		borderRadius: corner.pill,
		backgroundColor: color.hover,
	},
	fill: {
		position: "absolute",
		insetBlock: 0,
		insetInlineStart: 0,
		width: "100%",
		borderRadius: corner.pill,
		backgroundColor: color.fg,
		transformOrigin: { default: "left center", ":dir(rtl)": "right center" },
		// progress arrives in steps; the bar glides between them so it reads as one motion
		transitionProperty: "transform, background-color",
		transitionDuration: motion.slow,
		transitionTimingFunction: "linear",
	},
	scale: (fraction: number) => ({ transform: `scaleX(${fraction})` }),
	refusals: {
		display: "grid",
		gap: space.xs,
		margin: 0,
		paddingBlock: space.md,
		paddingInlineStart: space.lg,
		paddingInlineEnd: space.xs,
		borderRadius: corner.control,
		backgroundColor: `color-mix(in srgb, ${color.danger} 8%, ${color.panel})`,
		color: color.fg,
		fontSize: font.sm,
		lineHeight: leading.body,
	},
	refusalHead: { display: "flex", alignItems: "flex-start", gap: space.sm, minWidth: 0 },
	refusalList: {
		display: "grid",
		gap: space.xxs,
		flexGrow: 1,
		minWidth: 0,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	refusal: { overflowWrap: "anywhere" },
	mark: { flexShrink: 0, marginBlockStart: 3, color: color.danger },
	more: {
		justifySelf: "start",
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		color: color.muted,
		font: "inherit",
		textDecoration: "underline",
		textUnderlineOffset: 2,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		borderRadius: `calc(${corner.control} - 2px)`,
	},
	dismiss: {
		display: "grid",
		placeItems: "center",
		flexShrink: 0,
		width: { default: 24, "@media (pointer: coarse)": density.control },
		height: { default: 24, "@media (pointer: coarse)": density.control },
		marginBlock: { default: `calc(-1 * ${space.xxs})`, "@media (pointer: coarse)": -10 },
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: color.muted,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
})

/** The upload mark: a tray with an arrow rising out of it. */
export const UploadGlyph = <M>(h: Html.H<M>, size = 20) =>
	h.svg
		.attrs({
			width: String(size),
			height: String(size),
			viewBox: "0 0 24 24",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.7",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
		})
		.children(
			h.path.attr("d", "M12 15V4m-4.5 4.5L12 4l4.5 4.5"),
			h.path.attr("d", "M4 14v3.5A2.5 2.5 0 0 0 6.5 20h11a2.5 2.5 0 0 0 2.5-2.5V14"),
		)

/** A small ×. */
export const CloseGlyph = <M>(h: Html.H<M>, size = 12) =>
	h.svg
		.attrs({
			width: String(size),
			height: String(size),
			viewBox: "0 0 12 12",
			"aria-hidden": "true",
		})
		.children(
			h.path.attrs({
				d: "M3 3l6 6M9 3l-6 6",
				stroke: "currentColor",
				"stroke-width": "1.5",
				"stroke-linecap": "round",
				...sx(iconStroke.w150),
			}),
		)

const isImage = (file: { readonly name: string; readonly type: string }) =>
	file.type.startsWith("image/") || /\.(png|jpe?g|gif|webp|svg|avif)$/iu.test(file.name)

/**
 * A file's picture: an image's thumbnail over its kind tile, so a thumbnail that can't be drawn
 * leaves the tile showing; any other file shows the tile alone.
 */
export const FileThumb = <M>(
	h: Html.H<M>,
	file: {
		readonly id: string
		readonly name: string
		readonly type: string
		readonly file?: File | undefined
		readonly preview?: string | undefined
	},
	size = 36,
	style?: Style,
) => {
	const shows = isImage(file) && (file.preview !== undefined || file.file !== undefined)
	return h.span
		.attrs({ "aria-hidden": "true", ...sx(styles.thumb, styles.size(`${size}px`), style) })
		.children(
			KindTile(h, file.name, styles.tile),
			shows &&
				h.img
					.key(`thumb-${file.id}`)
					.attrs({
						alt: "",
						width: String(size),
						height: String(size),
						decoding: "async",
						...sx(styles.image),
					})
					.onMount(
						ShowThumbnail({
							...(file.preview === undefined ? {} : { src: file.preview }),
							...(file.file === undefined ? {} : { file: file.file }),
						}).pipe(Mount.map(() => Component.noop)),
					),
		)
}

/** A thin bar for how far an upload got; the caller labels it. */
export const ProgressTrack = <M>(
	h: Html.H<M>,
	fraction: number,
	options: { readonly fill?: Style; readonly style?: Style } = {},
) =>
	h.span
		.attrs({ "aria-hidden": "true", ...sx(styles.track, options.style) })
		.children(
			h.span.attrs(sx(styles.fill, styles.scale(Math.min(1, Math.max(0, fraction))), options.fill)),
		)

/** Files the rules turned away, each with its reason; the first three, then "Show 12 more". */
export const RefusalList = <M>(
	h: Html.H<M>,
	options: {
		readonly refused: ReadonlyArray<UploadRefusal>
		readonly showAll: boolean
		readonly onShowAll: M
		readonly onDismiss: M
		readonly style?: Style
	},
) => {
	const shown = options.showAll ? options.refused : options.refused.slice(0, 3)
	const hidden = options.refused.length - shown.length
	return h.div.attrs({ role: "alert", ...sx(styles.refusals, options.style) }).children(
		h.div.attrs(sx(styles.refusalHead)).children(
			h.svg
				.attrs({
					width: "14",
					height: "14",
					viewBox: "0 0 16 16",
					"aria-hidden": "true",
					...sx(styles.mark),
				})
				.children(
					h.circle.attrs({
						cx: "8",
						cy: "8",
						r: "6.5",
						fill: "none",
						stroke: "currentColor",
						"stroke-width": "1.5",
						...sx(iconStroke.w150),
					}),
					h.path.attrs({
						d: "M8 4.5v4.25",
						stroke: "currentColor",
						"stroke-width": "1.5",
						"stroke-linecap": "round",
						...sx(iconStroke.w150),
					}),
					h.circle.attrs({ cx: "8", cy: "11.25", r: "0.9", fill: "currentColor" }),
				),
			h.ul
				.attrs(sx(styles.refusalList))
				.children(
					shown.map((r, i) =>
						h.li.key(`${i}-${r.name}`).attrs(sx(styles.refusal)).children(r.message),
					),
				),
			h.button
				.attrs({
					type: "button",
					"aria-label": t(h, "parts.dismiss"),
					title: t(h, "parts.dismiss"),
					...sx(styles.dismiss),
				})
				.on("click", options.onDismiss)
				.children(CloseGlyph(h)),
		),
		hidden > 0 &&
			h.button
				.attrs({ type: "button", ...sx(styles.more) })
				.on("click", options.onShowAll)
				.children(t(h, "parts.showHiddenMore", { hidden })),
	)
}
