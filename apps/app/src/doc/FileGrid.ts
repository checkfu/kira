import { thumbAt } from "@kira/board/DesignThumbs"
import type { DocListed } from "@kira/board/Docs"
import * as stylex from "@stylexjs/stylex"
import type { Html } from "effect/ui/html"
import { ago } from "../Dates.ts"
import { FileRowActions } from "../FileRowActions.ts"
import { FrameIcon } from "../ui/uicontext/components/AppFrame.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, corner, font } from "../ui/uicontext/components/tokens.stylex.ts"

// Designs as cards: the top of each one's first frame, its name and when it was last changed. The
// picture is drawn by the server's asking (@kira/board/DesignThumbs); until there is one the card
// shows a frame's mark in its place, at the same size, so nothing moves when it comes.

const styles = stylex.create({
	grid: {
		flex: 1,
		minHeight: 0,
		overflowY: "auto",
		alignContent: "start",
		display: "grid",
		gridTemplateColumns: "repeat(auto-fill, minmax(min(240px, 100%), 1fr))",
		gap: 20,
		margin: 0,
		padding: 16,
		listStyle: "none",
	},
	card: { position: "relative", display: "flex", flexDirection: "column", gap: 8, minWidth: 0 },
	picture: {
		display: "grid",
		placeItems: "center",
		aspectRatio: "4 / 3",
		overflow: "hidden",
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: { default: color.line, ":hover": color.muted },
		borderRadius: corner.control,
		backgroundColor: color.raised,
		color: color.muted,
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	drawn: { width: "100%", height: "100%", objectFit: "contain" },
	under: { display: "flex", alignItems: "center", gap: 8, minWidth: 0 },
	words: { flex: 1, minWidth: 0 },
	title: {
		display: "block",
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontSize: font.base,
		fontWeight: 500,
		color: color.fg,
		textDecoration: "none",
	},
	edited: { fontSize: font.sm, color: color.muted },
})

export const FileGrid = <M>(
	h: Html.H<M>,
	given: {
		readonly label: string
		readonly docs: ReadonlyArray<DocListed>
		readonly hrefOf: (doc: DocListed) => string
		readonly now: number | null
		/** the reader may only look: a card has no menu */
		readonly looking: boolean
		readonly onDuplicate: (id: string) => M
		readonly onArchive: (id: string) => M
	},
) =>
	h.ul.attrs({ "aria-label": given.label, ...sx(styles.grid) }).children(
		given.docs.map((doc) =>
			h.li
				.key(doc.id)
				.attrs(sx(styles.card))
				.children(
					// the name under it is the link a reader hears; this one is for the pointer
					h.a
						.attrs({
							href: given.hrefOf(doc),
							tabindex: "-1",
							"aria-hidden": "true",
							...sx(styles.picture),
						})
						.children(
							doc.thumb === null || doc.thumb === undefined
								? FrameIcon(h, "palette", 24)
								: h.img.attrs({
										src: thumbAt(doc.id, doc.thumb),
										alt: "",
										loading: "lazy",
										...sx(styles.drawn),
									}),
						),
					h.div.attrs(sx(styles.under)).children(
						h.div
							.attrs(sx(styles.words))
							.children(
								h.a.attrs({ href: given.hrefOf(doc), ...sx(styles.title) }).children(doc.title),
								h.span.attrs(sx(styles.edited)).children(`Edited ${ago(doc.updatedAt, given.now)}`),
							),
						!given.looking &&
							FileRowActions(h, {
								key: `actions:${doc.id}`,
								props: { id: doc.id, title: doc.title, noun: "design" },
								onEmit: ({ _tag }) =>
									_tag === "AskedDuplicate" ? given.onDuplicate(doc.id) : given.onArchive(doc.id),
							}),
					),
				),
		),
	)
