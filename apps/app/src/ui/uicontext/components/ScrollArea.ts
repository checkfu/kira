import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { ScrollArea as KitScrollArea } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { sx } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import { tint } from "./tints.stylex.ts"
import { color, corner, motion, space, stroke } from "./tokens.stylex.ts"

// ScrollArea: a box that scrolls with a thin scrollbar that matches the theme, for a sidebar, a
// long menu, a chat's members, a wide table. The scrollbar shows while you scroll or hover and
// fades away after; the edges fade where there's more to see, so a cut-off row reads as "scroll"
// and not as the end.
//
//   ScrollArea(h, { label: "Channels", maxBlockSize: "320px", children: [...] })
//
// The scrolling is the browser's own: wheel, touch, the keyboard once the box has focus, and find in
// page. The kit's ScrollArea measures the overflow, draws the thumbs and lets you drag them.

const styles = stylex.create({
	root: { position: "relative", minInlineSize: 0, minBlockSize: 0, overflow: "hidden" },
	viewport: {
		blockSize: "100%",
		maxBlockSize: "inherit",
		overscrollBehavior: "contain",
		borderRadius: "inherit",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
		"::-webkit-scrollbar": { display: "none" },
	},
	// the edges fade over as much as is hidden there, up to 24px
	fadeY: {
		maskImage:
			"linear-gradient(to bottom, transparent 0, #000 min(var(--scroll-area-overflow-y-start, 0px), 24px), #000 calc(100% - min(var(--scroll-area-overflow-y-end, 0px), 24px)), transparent 100%)",
	},
	fadeX: {
		// start and end follow reading direction
		maskImage: {
			default:
				"linear-gradient(to right, transparent 0, #000 min(var(--scroll-area-overflow-x-start, 0px), 24px), #000 calc(100% - min(var(--scroll-area-overflow-x-end, 0px), 24px)), transparent 100%)",
			":dir(rtl)":
				"linear-gradient(to left, transparent 0, #000 min(var(--scroll-area-overflow-x-start, 0px), 24px), #000 calc(100% - min(var(--scroll-area-overflow-x-end, 0px), 24px)), transparent 100%)",
		},
	},
	bar: {
		position: "absolute",
		display: "flex",
		padding: space.xxs,
		touchAction: "none",
		userSelect: "none",
		opacity: { default: 0, ":is([data-hovering], [data-scrolling])": 1 },
		transitionProperty: "opacity",
		transitionDuration: {
			default: motion.slow,
			":is([data-hovering], [data-scrolling])": motion.fast,
		},
		transitionTimingFunction: motion.easeOut,
		transitionDelay: { default: "400ms", ":is([data-hovering], [data-scrolling])": "0s" },
	},
	vertical: {
		insetBlockStart: 0,
		insetBlockEnd: "var(--scroll-area-corner-height, 0px)",
		insetInlineEnd: 0,
		inlineSize: 10,
	},
	horizontal: {
		insetInlineStart: 0,
		insetInlineEnd: "var(--scroll-area-corner-width, 0px)",
		insetBlockEnd: 0,
		blockSize: 10,
		flexDirection: "column",
	},
	thumb: {
		flexGrow: 1,
		borderRadius: corner.pill,
		backgroundColor: {
			default: tint.fgStrong,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": tint.fgEdge },
		},
	},
	thumbY: { blockSize: "var(--scroll-area-thumb-height)" },
	thumbX: { inlineSize: "var(--scroll-area-thumb-width)" },
})

export interface ScrollAreaOptions<M, C extends View.Input<M, unknown>> {
	/** Names the area among others in the same view; needed for more than one. */
	readonly key?: string
	/** What the area holds, for screen readers when it takes focus: "Members". */
	readonly label?: string
	/** Which way it scrolls; `vertical` by default. */
	readonly orientation?: "vertical" | "horizontal" | "both"
	/** Fade the edges where there's more to scroll to; on by default. */
	readonly fade?: boolean
	readonly children: C
	/** StyleX styles for the box: its height or max height, a border, a radius. */
	readonly style?: Style
}

/** A box that scrolls, with a themed scrollbar and faded edges. */
export const ScrollArea = <M, C extends View.Input<M, unknown>>(
	h: Html.H<M>,
	options: ScrollAreaOptions<M, C>,
) => {
	const orientation = options.orientation ?? "vertical"
	const y = orientation !== "horizontal"
	const x = orientation !== "vertical"
	const fade = options.fade !== false
	return KitScrollArea(h, {
		...(options.key === undefined ? {} : { key: options.key }),
		view: (area) =>
			area
				.root(h.div)
				.attrs(sx(styles.root, options.style))
				.children(
					area
						.viewport(h.div)
						.attrs({
							role: options.label === undefined ? undefined : "region",
							"aria-label": options.label,
							...sx(styles.viewport, fade && y && styles.fadeY, fade && x && !y && styles.fadeX),
						})
						.children(area.content(h.div).children(options.children)),
					y
						? area.scrollbar({
								element: h.div.attrs(sx(styles.bar, styles.vertical)),
								thumb: h.div.attrs(sx(styles.thumb, styles.thumbY)),
								orientation: "vertical",
							})
						: null,
					x
						? area.scrollbar({
								element: h.div.attrs(sx(styles.bar, styles.horizontal)),
								thumb: h.div.attrs(sx(styles.thumb, styles.thumbX)),
								orientation: "horizontal",
							})
						: null,
				),
	})
}
