import { Component, Mount } from "effect/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Schema, Stream } from "effect"
import { sx } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import { color, motion, space, corner, elevation } from "./tokens.stylex.ts"

// Popover: the native `popover="auto"` and CSS anchor positioning. The platform gives the top layer,
// light dismiss (Escape, a click outside, another popover opening) and focus return; the trigger is a
// real button with `popovertarget`. The Model follows the popover through `onToggle`.
//
//   PopoverTrigger(h, { target: "share" }).children("Share")
//   Popover(h, { id: "share", open: model.sharing, onToggle: (open) => Msg.ToggledShare({ open }), children: [...] })
//
// Anchor names are per instance, so they're runtime values: the `Anchor` mount writes them through the
// CSSOM, which a strict CSP allows (an inline style attribute it would block). Where anchor
// positioning isn't supported, the same mount places the popover below its trigger by measuring.

// a side popover with no room on either side, as on a phone, drops below its trigger
const below = stylex.positionTry({
	top: "anchor(bottom)",
	bottom: "auto",
	insetInlineStart: "anchor(self-start)",
	insetInlineEnd: "auto",
	marginTop: space.xs,
	marginInlineStart: 0,
})

// wider than the room on either side of its trigger, as a picker opened mid-row on a phone: held to
// the page's edge, above or below as it was
const pinned = stylex.positionTry({ insetInlineStart: "auto", insetInlineEnd: space.sm })

const styles = stylex.create({
	popover: {
		boxSizing: "border-box",
		margin: 0,
		padding: space.xs,
		minWidth: 180,
		maxWidth: "min(92vw, 360px)",
		maxHeight: "min(60vh, 480px)",
		overflow: "auto",
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.card,
		backgroundColor: color.overlay,
		color: color.fg,
		boxShadow: elevation.modal,
		positionTryFallbacks: `flip-block, flip-inline, ${pinned}, flip-block ${pinned}`,
		// grows from its trigger's corner and leaves faster than it came
		opacity: { default: 0, ":popover-open": { default: 1, "@starting-style": 0 } },
		transform: {
			default: `scale(${motion.pop})`,
			":popover-open": { default: "none", "@starting-style": `scale(${motion.pop})` },
		},
		transitionProperty: "opacity, transform, display, overlay",
		transitionDuration: { default: motion.exit, ":popover-open": motion.enter },
		transitionTimingFunction: motion.easeOut,
		transitionBehavior: "allow-discrete",
	},
	// anchor() insets: StyleX's types don't take two-keyword position-area values yet
	// each placement grows from the corner nearest its trigger. Sides follow the reading direction:
	// `self-start` is the popover's own start, since a top-layer popover's containing block is the
	// page, whose direction may differ from the region it opened in.
	bottomStart: {
		inset: "auto",
		top: "anchor(bottom)",
		insetInlineStart: "anchor(self-start)",
		marginTop: space.xs,
		transformOrigin: { default: "top left", ":dir(rtl)": "top right" },
	},
	bottomEnd: {
		inset: "auto",
		top: "anchor(bottom)",
		insetInlineEnd: "anchor(self-end)",
		marginTop: space.xs,
		transformOrigin: { default: "top right", ":dir(rtl)": "top left" },
	},
	topStart: {
		inset: "auto",
		bottom: "anchor(top)",
		insetInlineStart: "anchor(self-start)",
		marginBottom: space.xs,
		transformOrigin: { default: "bottom left", ":dir(rtl)": "bottom right" },
	},
	// beside its trigger, on the reading direction's far side: a submenu
	rightStart: {
		inset: "auto",
		top: "anchor(top)",
		insetInlineStart: "anchor(self-end)",
		marginInlineStart: space.xs,
		transformOrigin: { default: "top left", ":dir(rtl)": "top right" },
		positionTryFallbacks: `flip-inline, ${below}`,
	},
})

/** Where the popover sits against its trigger. Sides follow the reading direction: "right-start" opens on the left in right-to-left text. */
export type Placement = "bottom-start" | "bottom-end" | "top-start" | "right-start"
const placements: Record<Placement, Style> = {
	"bottom-start": styles.bottomStart,
	"bottom-end": styles.bottomEnd,
	"top-start": styles.topStart,
	"right-start": styles.rightStart,
}

const anchorName = (id: string) => `--popover-${id.replaceAll(/[^a-zA-Z0-9_-]/gu, "-")}`

/**
 * Ties a popover to its `popovertarget` trigger: anchor names through the CSSOM where CSS anchor
 * positioning is supported, otherwise a measured position each time it opens.
 */
export const Anchor = Mount.makeStream(
	"Popover.Anchor",
	{ args: { id: Schema.String } },
	(node: HTMLElement, args) =>
		Stream.callback<never>(() =>
			Effect.acquireRelease(
				Effect.sync(() => {
					const trigger = document.querySelector<HTMLElement>(
						`[popovertarget="${CSS.escape(args.id)}"]`,
					)
					if (trigger === null) {
						return () => {}
					}
					if (CSS.supports("anchor-name: --a")) {
						const name = anchorName(args.id)
						trigger.style.setProperty("anchor-name", name)
						node.style.setProperty("position-anchor", name)
						return () => trigger.style.removeProperty("anchor-name")
					}
					const place = (event: Event) => {
						if ((event as ToggleEvent).newState !== "open") {
							return
						}
						const rect = trigger.getBoundingClientRect()
						node.style.setProperty("position", "fixed")
						node.style.setProperty("inset", "auto")
						node.style.setProperty("top", `${rect.bottom + 4}px`)
						// the start edge in the popover's reading direction
						if (getComputedStyle(node).direction === "rtl") {
							node.style.setProperty("right", `${innerWidth - rect.right}px`)
						} else {
							node.style.setProperty("left", `${rect.left}px`)
						}
					}
					node.addEventListener("toggle", place)
					return () => node.removeEventListener("toggle", place)
				}),
				(cleanup) => Effect.sync(cleanup),
			),
		),
)

/** A style list, told apart from one style (a readonly array isn't narrowed by `Array.isArray`). */
const isStyleList = (style: Style | ReadonlyArray<Style>): style is ReadonlyArray<Style> =>
	Array.isArray(style)

/** One style or a list of them, as a list for `sx`. */
const styleList = (style: Style | ReadonlyArray<Style>): ReadonlyArray<Style> =>
	isStyleList(style) ? style : [style]

/** The button that opens the popover with this id. Style it with `buttonStyle` from Button.ts. */
export const PopoverTrigger = <M>(
	h: Html.H<M>,
	options: {
		/** The id of the popover it opens and closes. */
		readonly target: string
		/** StyleX styles for the button: one style, or a list such as `buttonStyle()` */
		readonly style?: Style | ReadonlyArray<Style>
	},
) =>
	h.button.attrs({
		type: "button",
		popovertarget: options.target,
		...sx(...styleList(options.style)),
	})

export interface PopoverOptions<M, C extends View.Children<M>> {
	/** The popover's id, which its PopoverTrigger names as `target`. */
	readonly id: string
	/** Whether it shows. The caller keeps it and follows `onToggle`. */
	readonly open: boolean
	/** the browser opened or closed it (its trigger, Escape, a click outside); the Model follows */
	readonly onToggle: (open: boolean) => M
	/** Where it opens beside its trigger; `bottom-start` by default. */
	readonly placement?: Placement
	/** The popover's accessible name, when its content has no heading. */
	readonly label?: string
	/** What the popover holds. */
	readonly children: C
	/** StyleX styles applied after the popover's own. */
	readonly style?: Style
}

export const Popover = <M, C extends View.Children<M>>(
	h: Html.H<M>,
	options: PopoverOptions<M, C>,
) =>
	h.div
		.attrs({
			id: options.id,
			role: "dialog",
			"aria-label": options.label,
			...sx(styles.popover, placements[options.placement ?? "bottom-start"], options.style),
		})
		.popover("auto", options.open)
		.on("toggle", ({ open }) => options.onToggle(open))
		.onMount(Anchor({ id: options.id }).pipe(Mount.map(() => Component.noop)))
		.children(options.children)
