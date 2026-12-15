import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { formatBytes } from "./domain/Upload.ts"
import { EmptyState } from "./EmptyState.ts"
import { sx, visuallyHidden } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import {
	choice,
	color,
	corner,
	font,
	motion,
	space,
	stroke,
	density,
	tracking,
	weight,
} from "./tokens.stylex.ts"
import { labels, localeOf, localeSource } from "./Locale.ts"
import { fileListLabels } from "./locale/en/fileList.ts"

const { t } = labels(fileListLabels)

// Files: what an agent made or fetched, as files. `FileCard` is one file in a conversation: its
// kind, its name, "12 pages · 1.2 MB", and a download. `FileList` is a task's files panel: every
// file the work produced, newest first, each with the step that made it.
//
// Long names are cut in the middle, so "Board deck — FINAL v12.pdf" keeps its version and its
// extension; the full name is the row's title.

export interface FileItem {
	readonly id: string
	/** the file's name, with its extension */
	readonly name: string
	/** in bytes */
	readonly size?: number
	/** what else to say, before the size: "12 pages" */
	readonly detail?: string
	/** which step made it, or where it came from: "Downloaded from the bank" */
	readonly source?: string
	/** opens or downloads it */
	readonly href?: string
}

const kinds = {
	pdf: { label: "PDF", tone: "red" },
	doc: { label: "DOC", tone: "blue" },
	sheet: { label: "XLS", tone: "green" },
	slides: { label: "PPT", tone: "orange" },
	csv: { label: "CSV", tone: "green" },
	md: { label: "MD", tone: "indigo" },
	image: { label: "IMG", tone: "purple" },
	text: { label: "TXT", tone: "gray" },
	zip: { label: "ZIP", tone: "orange" },
	video: { label: "VID", tone: "blue" },
	audio: { label: "AUD", tone: "indigo" },
	file: { label: "FILE", tone: "gray" },
} as const
export type FileKind = keyof typeof kinds

/** A file's kind, from its extension. */
export const fileKind = (name: string): FileKind => {
	const ext = /\.([a-z0-9]+)$/iu.exec(name)?.[1]?.toLowerCase() ?? ""
	if (ext === "pdf") {
		return "pdf"
	}
	if (["doc", "docx", "rtf", "odt"].includes(ext)) {
		return "doc"
	}
	if (["xls", "xlsx", "numbers", "ods"].includes(ext)) {
		return "sheet"
	}
	if (["ppt", "pptx", "key", "odp"].includes(ext)) {
		return "slides"
	}
	if (ext === "csv") {
		return "csv"
	}
	if (["md", "markdown"].includes(ext)) {
		return "md"
	}
	if (["png", "jpg", "jpeg", "gif", "webp", "heic", "svg"].includes(ext)) {
		return "image"
	}
	if (["txt", "log", "json"].includes(ext)) {
		return "text"
	}
	if (["zip", "gz", "tgz", "rar", "7z"].includes(ext)) {
		return "zip"
	}
	if (["mp4", "mov", "webm", "mkv", "avi", "m4v"].includes(ext)) {
		return "video"
	}
	if (["mp3", "wav", "m4a", "aac", "flac", "ogg"].includes(ext)) {
		return "audio"
	}
	return "file"
}

/** "96 KB", "1.2 MB", in the reader's locale. */
export const formatFileSize = formatBytes

const styles = stylex.create({
	card: {
		display: "flex",
		alignItems: "center",
		gap: space.lg,
		boxSizing: "border-box",
		width: "min(100%, 18rem)",
		minWidth: 0,
		paddingBlock: space.md,
		paddingInlineStart: space.md,
		paddingInlineEnd: space.sm,
		borderRadius: corner.card,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.panel,
	},
	kind: {
		display: "grid",
		placeItems: "center",
		flexShrink: 0,
		width: 36,
		height: 36,
		borderRadius: corner.control,
		fontSize: font.xxs,
		fontWeight: weight.bold,
		letterSpacing: tracking.caps,
	},
	text: { display: "flex", flexDirection: "column", gap: 1, flexGrow: 1, minWidth: 0 },
	// a name cut in the middle: the head shrinks with an ellipsis, the tail and extension stay
	name: {
		display: "flex",
		minWidth: 0,
		fontSize: font.sm,
		fontWeight: weight.medium,
		color: color.fg,
		whiteSpace: "nowrap",
	},
	// "pre" keeps a space where the name is split, so "Pasted image.png" doesn't read "Pastedimage.png"
	head: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "pre" },
	tail: { flexShrink: 0, whiteSpace: "pre" },
	meta: {
		color: color.muted,
		fontSize: font.meta,
		fontVariantNumeric: "tabular-nums",
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	download: {
		display: "grid",
		placeItems: "center",
		flexShrink: 0,
		width: { default: 32, "@media (pointer: coarse)": density.control },
		height: { default: 32, "@media (pointer: coarse)": density.control },
		borderRadius: corner.control,
		color: {
			default: color.muted,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.fg },
		},
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		transitionProperty: "background-color, transform",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
		transform: { default: "none", ":active": `scale(${motion.press})` },
	},
	list: { display: "flex", flexDirection: "column", margin: 0, padding: 0, listStyle: "none" },
	row: {
		display: "flex",
		alignItems: "center",
		gap: space.lg,
		minWidth: 0,
		paddingBlock: space.md,
		paddingInline: space.md,
		borderRadius: corner.control,
		color: color.fg,
		textDecoration: "none",
		backgroundColor: {
			default: "transparent",
			"@media (hover: hover) and (pointer: fine)": {
				default: "transparent",
				":hover": color.hover,
			},
		},
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
	},
})

const tones = stylex.create({
	red: { color: choice.red, backgroundColor: `color-mix(in srgb, ${choice.red} 12%, transparent)` },
	blue: {
		color: choice.blue,
		backgroundColor: `color-mix(in srgb, ${choice.blue} 12%, transparent)`,
	},
	green: {
		color: choice.green,
		backgroundColor: `color-mix(in srgb, ${choice.green} 12%, transparent)`,
	},
	indigo: {
		color: choice.indigo,
		backgroundColor: `color-mix(in srgb, ${choice.indigo} 12%, transparent)`,
	},
	purple: {
		color: choice.purple,
		backgroundColor: `color-mix(in srgb, ${choice.purple} 12%, transparent)`,
	},
	gray: {
		color: choice.gray,
		backgroundColor: `color-mix(in srgb, ${choice.gray} 12%, transparent)`,
	},
	orange: {
		color: choice.orange,
		backgroundColor: `color-mix(in srgb, ${choice.orange} 12%, transparent)`,
	},
})

/** A file's kind as a small colored tile ("PDF", "CSV", "IMG"). Decorative: the name says the rest. */
export const KindTile = <M>(h: Html.H<M>, name: string, style?: Style) => {
	const kind = kinds[fileKind(name)]
	return h.span
		.attrs({ "aria-hidden": "true", ...sx(styles.kind, tones[kind.tone], style) })
		.children(kind.label)
}

/** A file name cut in the middle: the head can shrink, the last few letters and extension can't. */
export const FileName = <M>(h: Html.H<M>, name: string, style?: Style) => {
	const dot = name.lastIndexOf(".")
	const keep = Math.min(name.length, (dot > 0 ? name.length - dot : 0) + 5)
	return h.span
		.attrs({ title: name, ...sx(styles.name, style) })
		.children(
			h.span
				.attrs({ "aria-hidden": "true", ...sx(styles.head) })
				.children(name.slice(0, name.length - keep)),
			h.span
				.attrs({ "aria-hidden": "true", ...sx(styles.tail) })
				.children(name.slice(name.length - keep)),
			h.span.attrs(sx(visuallyHidden)).children(name),
		)
}

const metaOf = (file: FileItem, locale?: string) =>
	[file.detail, file.size === undefined ? undefined : formatFileSize(file.size, locale)]
		.filter((part) => part !== undefined && part !== "")
		.join(" · ")

const DownloadIcon = <M>(h: Html.H<M>) =>
	h.svg
		.attrs({
			width: "16",
			height: "16",
			viewBox: "0 0 24 24",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.8",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
		})
		.children(h.path.attr("d", "M12 4v11m-4.5-4.5L12 15l4.5-4.5M5 19h14"))

/** One file as a card in a conversation, with a download. */
export const FileCard = <M>(
	h: Html.H<M>,
	options: { readonly file: FileItem; readonly locale?: string; readonly style?: Style },
) => {
	const { file } = options
	const meta = metaOf(file, localeOf(h, options.locale))
	return h.div.attrs(sx(styles.card, options.style)).children(
		KindTile(h, file.name),
		h.span
			.attrs(sx(styles.text))
			.children(
				FileName(h, file.name),
				meta !== "" && h.span.attrs(sx(styles.meta)).children(meta),
			),
		file.href !== undefined &&
			h.a
				.attrs({
					href: file.href,
					download: file.name,
					"aria-label": t(h, "fileList.downloadName", { name: file.name }),
					title: t(h, "fileList.download"),
					...sx(styles.download),
				})
				.children(DownloadIcon(h)),
	)
}

/** A task's files: what its work made or fetched, each with where it came from. */
export const FileList = <M>(
	h: Html.H<M>,
	options: {
		readonly label: string
		readonly files: ReadonlyArray<FileItem>
		/** shown with no files: what will appear here */
		readonly empty?: string
		readonly locale?: string
	},
) =>
	options.files.length === 0
		? EmptyState(h, {
				title: t(h, "fileList.noFilesYet"),
				...(options.empty === undefined ? {} : { hint: options.empty }),
				density: "compact",
			})
		: h.ul.attrs({ "aria-label": options.label, ...sx(styles.list) }).children(
				options.files.map((file) => {
					const meta = [file.source, metaOf(file, localeOf(h, options.locale))]
						.filter((part) => part !== undefined && part !== "")
						.join(" · ")
					const body = [
						KindTile(h, file.name),
						h.span
							.attrs(sx(styles.text))
							.children(
								FileName(h, file.name),
								meta !== "" && h.span.attrs(sx(styles.meta)).children(meta),
							),
					]
					return h.li
						.key(file.id)
						.children(
							file.href === undefined
								? h.div.attrs(sx(styles.row)).children(...body)
								: h.a
										.attrs({ href: file.href, download: file.name, ...sx(styles.row) })
										.children(...body),
						)
				}),
			)
