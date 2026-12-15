import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Tooltip, TooltipProvider } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { sx } from "./Sx.ts"
import {
	color,
	corner,
	elevation,
	font,
	leading,
	motion,
	space,
	weight,
	family,
} from "./tokens.stylex.ts"

// Tip: a styled Effect UI kit Tooltip for a short hint on a button or link. The kit owns the timing:
// it opens after a short hover delay and at once on keyboard focus, and closes on leave, blur, Escape
// or activation. The caller keeps whether it's open in its Model, as the kit asks, and draws the
// trigger by applying `tooltip.trigger` to its own button:
//
//   Tip(h, { key: s.id, open: model.tip === s.id, text: "Drag, or press to move with the arrow keys",
//     onOpenChange: (open) => Msg.ChangedTip({ id: open ? s.id : null }),
//     trigger: (tooltip) => tooltip.trigger(h.button).children("…") })
//
// A tooltip doesn't show on touch, so keep it to hints that add to what's on screen: a shortcut, how a
// control works, a detail. A reason something can't be done belongs in visible text instead.

const DELAY = 400

const styles = stylex.create({
	// adds no box: the trigger lays out as if the tooltip weren't there
	wrap: { display: "contents" },
	// the browser styles a popover; the popup carries the look, so the positioner is bare
	positioner: {
		margin: 0,
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		overflow: "visible",
		color: "inherit",
		transitionProperty: "display, overlay",
		transitionDuration: {
			default: motion.base,
			":is([data-closed])": motion.fast,
			":has([data-instant])": "0s",
		},
		transitionBehavior: "allow-discrete",
	},
	popup: {
		boxSizing: "border-box",
		maxWidth: "min(280px, calc(100vw - 16px))",
		paddingBlock: space.xs,
		paddingInline: space.md,
		borderRadius: `calc(${corner.popover} - 4px)`,
		backgroundColor: color.fg,
		color: color.app,
		boxShadow: elevation.menu,
		fontFamily: family.sans,
		fontSize: font.xs,
		fontWeight: weight.medium,
		lineHeight: leading.label,
		textAlign: "start",
		overflowWrap: "break-word",
		pointerEvents: "auto",
		// grows from the trigger; the second tip of a group (`data-instant`) shows at once
		transformOrigin: "var(--transform-origin)",
		opacity: { default: 1, "@starting-style": 0, ":is([data-closed])": 0 },
		transform: {
			default: "none",
			"@starting-style": `scale(${motion.pop})`,
			":is([data-closed])": `scale(${motion.pop})`,
		},
		transitionProperty: "opacity, transform",
		transitionDuration: {
			default: motion.base,
			":is([data-closed]:not([data-instant]))": motion.fast,
			":is([data-instant])": "0s",
		},
		transitionTimingFunction: motion.easeOut,
	},
})

type TooltipView<M> = Parameters<typeof Tooltip<M>>[1]["view"]
export type TipParts<M> = Parameters<TooltipView<M>>[0]

export interface TipOptions<M> {
	/** names the tooltip among others in the same view; needed for more than one */
	readonly key?: string | undefined
	readonly open: boolean
	readonly text: string
	/** a request to show (hover or focus) or hide it: the Model decides */
	readonly onOpenChange: (open: boolean) => M | undefined
	/**
	 * the tip adds to the trigger's label (a shortcut, a detail), so it's also the trigger's accessible
	 * description; leave it off when it repeats the label. True by default.
	 */
	readonly describesTrigger?: boolean | undefined
	readonly side?: "top" | "bottom" | undefined
	/** the trigger: apply `tooltip.trigger` to a button or link builder */
	readonly trigger: (tooltip: TipParts<M>) => View.Input<M>
}

export const Tip = <M>(h: Html.H<M>, options: TipOptions<M>) =>
	Tooltip(h, {
		...(options.key === undefined ? {} : { key: options.key }),
		props: {
			open: options.open,
			delay: DELAY,
			describesTrigger: options.describesTrigger ?? true,
			side: options.side ?? "top",
			sideOffset: 6,
			disableHoverablePopup: true,
		},
		onEmit: {
			RequestedOpen: () => options.onOpenChange(true),
			RequestedClose: () => options.onOpenChange(false),
		},
		view: (tooltip) =>
			h.span
				.attrs(sx(styles.wrap))
				.children(
					options.trigger(tooltip),
					tooltip
						.positioner(h.div.attrs(sx(styles.positioner)))
						.children(tooltip.popup(h.div.attrs(sx(styles.popup))).children(options.text)),
				),
	})

/**
 * Tips that sit together, such as a toolbar's: the first waits for its hover delay, and the next one
 * the pointer reaches shows at once, without animating.
 */
export const TipGroup = <M>(h: Html.H<M>, view: Parameters<typeof TooltipProvider<M>>[1]["view"]) =>
	TooltipProvider(h, { props: {}, view })
