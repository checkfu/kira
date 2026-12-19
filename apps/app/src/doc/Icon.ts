import * as stylex from "@stylexjs/stylex"
import type { Html } from "effect/ui/html"
import { FrameIcon } from "../ui/uicontext/components/AppFrame.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import type { Entry } from "./Entries.ts"

// A doc's icon, one emoji, wherever the doc is named: in its place before the name where a list
// draws an icon, and as the first of the words where there are only words.

const styles = stylex.create({
	emoji: {
		flexShrink: 0,
		display: "inline-grid",
		placeItems: "center",
		lineHeight: 1,
		userSelect: "none",
	},
	size: (size: number) => ({ width: size, height: size, fontSize: size * 0.93 }),
})

/** The emoji, as large as the icon it stands in for. The name beside it is what is read out. */
export const Emoji = <M>(h: Html.H<M>, emoji: string, size = 15) =>
	h.span.attrs({ "aria-hidden": "true", ...sx(styles.emoji, styles.size(size)) }).children(emoji)

/** Each kind's icon, as the rail draws its section. */
/** The mark of a doc, a design or a whiteboard that has no emoji. */
export const KIND_ICON = { doc: "doc", design: "palette", whiteboard: "shapes" } as const

/** A doc's own icon, or its kind's for one without; a table's is a grid. */
export const EntryIcon = <M>(h: Html.H<M>, entry: Entry, size = 15) =>
	entry._tag === "Table"
		? FrameIcon(h, "grid", size)
		: entry.doc.icon !== null
			? Emoji(h, entry.doc.icon, size)
			: FrameIcon(h, KIND_ICON[entry.doc.kind], size)

/** A doc's name in words alone (a tab, a breadcrumb), its icon first. */
export const withIcon = (icon: string | null | undefined, title: string): string =>
	typeof icon === "string" ? `${icon} ${title}` : title
