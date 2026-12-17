import * as stylex from "@stylexjs/stylex"
import { UiSchema } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Skeleton, SkeletonGroup } from "./ui/uicontext/components/Skeleton.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import type { Style } from "./ui/uicontext/components/Sx.ts"
import { space } from "./ui/uicontext/components/tokens.stylex.ts"

/**
 * The shape of the page that is coming, so what is drawn while it loads is the page's own layout in
 * grey and nothing moves when it arrives. Every page names its own; `Generic` is for a page that is
 * none of these.
 */
export const LoadingShape = UiSchema.TaggedEnum({
	/** a title, then paragraphs, in the doc's column */
	Doc: {},
	/** a design's or a whiteboard's canvas: one quiet block filling the page, no bars */
	Canvas: {},
	/** the issue's key and status, its title, its properties, then its description */
	Issue: {},
	/** rows, each with a mark, a title and a value at the end */
	List: {},
	/** the project's mark and name, its summary, its figures, then its issues */
	Project: {},
	/** the bot's mark and name, then the conversation */
	Bot: {},
	/** a few lines, for a page that is none of these */
	Generic: {},
})
export type LoadingShape = typeof LoadingShape.Type

/** The page columns the shapes sit in, as the pages' own: none for a page of the frame's whole width. */
export const columnOf = (shape: LoadingShape) =>
	LoadingShape.match(shape, {
		Doc: () => "reading" as const,
		Canvas: () => "none" as const,
		Issue: () => "reading" as const,
		List: () => "none" as const,
		Project: () => "reading" as const,
		Bot: () => "reading" as const,
		Generic: () => "none" as const,
	})

const styles = stylex.create({
	// under the bar, in the bar's own inset: what is drawn lines up with its crumbs
	padded: {
		display: "grid",
		gap: space.xl,
		alignContent: "start",
		paddingBlock: space.xl,
		paddingInline: { default: space.xl, "@media (max-width: 639px)": space.lg },
	},
	// the page's pane, as the page's own is: the height that is left, the shapes across its width
	frame: { flexGrow: 1, display: "flex", flexDirection: "column", minHeight: 0 },
	// a canvas has the page to itself: the block runs to its edges
	canvas: { flexGrow: 1, display: "flex", minHeight: 0 },
	fill: { flexGrow: 1, inlineSize: "100%", blockSize: "auto", borderRadius: 0 },
	stack: { display: "grid", gap: space.md, minInlineSize: 0 },
	line: { display: "flex", alignItems: "center", gap: space.lg, minInlineSize: 0 },
	grow: { flexGrow: 1, minInlineSize: 0 },
	tight: { display: "grid", gap: space.sm, minInlineSize: 0 },
	split: {
		display: "grid",
		gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
		gap: space.lg,
	},
	figure: { blockSize: 64 },
	mark: { inlineSize: 16, blockSize: 16 },
	avatar: { inlineSize: 40, blockSize: 40 },
	title: { inlineSize: "55%" },
	short: { inlineSize: 96 },
	key: { inlineSize: 72 },
	value: { inlineSize: 56 },
	label: { inlineSize: 80 },
	wide: { inlineSize: "92%" },
	mostly: { inlineSize: "84%" },
	some: { inlineSize: "72%" },
	half: { inlineSize: "48%" },
	bubble: { inlineSize: "64%" },
	bubbleEnd: { inlineSize: "52%", marginInlineStart: "auto" },
})

/** A run of rows, each a mark, a title as long as the row allows and a short value at the end. */
const rows = <M>(h: Html.H<M>, count: number) =>
	Array.from({ length: count }, (_, at) =>
		h.div
			.key(`row-${at}`)
			.attrs(sx(styles.line))
			.children(
				Skeleton(h, { shape: "circle", style: styles.mark }),
				Skeleton(h, {
					text: "base",
					style: [styles.grow, at % 2 === 0 ? styles.some : styles.half],
				}),
				Skeleton(h, { text: "sm", style: styles.value }),
			),
	)

/** What stands where a page's record is on its way, in the page's own shape. */
export const PageLoading = <M>(h: Html.H<M>, what: string, shape: LoadingShape) => {
	const group = (style: Style) => SkeletonGroup(h, { label: `Loading ${what}`, style })
	return h.div.attrs({ "data-loading": shape._tag, ...sx(styles.frame) }).children(
		LoadingShape.match(shape, {
			Doc: () =>
				group(styles.padded).children(
					Skeleton(h, { text: "xxl", style: styles.title }),
					Skeleton(h, { text: "base", lines: 4 }),
					Skeleton(h, { text: "base", lines: 3 }),
					Skeleton(h, { text: "base", lines: 5 }),
				),
			Canvas: () => group(styles.canvas).children(Skeleton(h, { style: styles.fill })),
			Issue: () =>
				group(styles.padded).children(
					h.div
						.attrs(sx(styles.line))
						.children(
							Skeleton(h, { shape: "circle", style: styles.mark }),
							Skeleton(h, { text: "sm", style: styles.key }),
						),
					Skeleton(h, { text: "xl", style: styles.some }),
					h.div.attrs(sx(styles.tight)).children(
						...[0, 1, 2, 3].map((at) =>
							h.div
								.key(`property-${at}`)
								.attrs(sx(styles.line))
								.children(
									Skeleton(h, { text: "sm", style: styles.label }),
									Skeleton(h, { text: "sm", style: styles.short }),
								),
						),
					),
					Skeleton(h, { text: "base", lines: 4 }),
				),
			List: () => group(styles.padded).children(...rows(h, 8)),
			Project: () =>
				group(styles.padded).children(
					h.div
						.attrs(sx(styles.line))
						.children(
							Skeleton(h, { shape: "circle", style: styles.avatar }),
							Skeleton(h, { text: "xl", style: [styles.grow, styles.half] }),
						),
					Skeleton(h, { text: "base", lines: 2 }),
					h.div
						.attrs(sx(styles.split))
						.children(
							...[0, 1, 2].map((at) =>
								h.div.key(`figure-${at}`).children(Skeleton(h, { style: styles.figure })),
							),
						),
					h.div.attrs(sx(styles.stack)).children(...rows(h, 4)),
				),
			Bot: () =>
				group(styles.padded).children(
					h.div
						.attrs(sx(styles.line))
						.children(
							Skeleton(h, { shape: "circle", style: styles.avatar }),
							h.div
								.attrs(sx(styles.tight, styles.grow))
								.children(
									Skeleton(h, { text: "lg", style: styles.short }),
									Skeleton(h, { text: "sm", style: styles.label }),
								),
						),
					Skeleton(h, { text: "base", lines: 2, style: styles.bubble }),
					Skeleton(h, { text: "base", lines: 3, style: styles.bubbleEnd }),
					Skeleton(h, { text: "base", lines: 2, style: styles.bubble }),
				),
			Generic: () =>
				group(styles.padded).children(
					...[styles.wide, styles.some, styles.mostly, styles.half].map((width, at) =>
						h.div.key(`line-${at}`).children(Skeleton(h, { text: "sm", style: width })),
					),
				),
		}),
	)
}
