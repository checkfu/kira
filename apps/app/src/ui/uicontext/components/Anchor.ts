import { Component, Mount } from "effect/ui"
import { HtmlSubscription } from "effect/ui/html"
import { Dismissal, Positioning } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { Effect, Queue, Schema, Stream } from "effect"
import { isNode } from "./Nodes.ts"

// CSS anchor positioning ties a popup to the element it belongs to. The anchor's view names it
// (`anchorName(id)`) and the popup's view points at the name (`anchoredTo(id)`), so both are in the
// server HTML and no mount reaches into another component's node. Where the browser has no anchor
// positioning, `followAnchor` places the popup with the kit's Positioning instead.
//
//   h.button.attrs({ popovertarget: "share", ...sx(styles.button, anchorName("share")) })
//   h.div.popover("auto", open).attrs(sx(styles.popup, anchoredTo("share"))).onMount(followAnchor('[popovertarget="share"]', { side: "bottom", align: "start" }))

const styles = stylex.create({
	name: (name: string) => ({ anchorName: name }),
	to: (name: string) => ({ positionAnchor: name }),
})

/** The anchor name for an id: a dashed ident, so characters it can't hold become `-`. */
export const anchorFor = (id: string) => `--anchor-${id.replaceAll(/[^a-zA-Z0-9_-]/gu, "-")}`

/** For the anchor: names it, so a popup can point at it with `anchoredTo` and the same id. */
export const anchorName = (id: string) => styles.name(anchorFor(id))

/** For the popup: places it against the element `anchorName` named with the same id. */
export const anchoredTo = (id: string) => styles.to(anchorFor(id))

/** A selector for the element whose attribute `name` is `value`. */
export const withAttr = (name: string, value: string) =>
	`[${name}="${value.replaceAll(/["\\]/gu, String.raw`\$&`)}"]`

const supported = () => typeof CSS !== "undefined" && CSS.supports("anchor-name: --a")

/** The popup's corner nearest its anchor, as `data-origin` (`top-left`, `bottom-right`…), for `transform-origin`. */
const markOrigin = (popup: HTMLElement, selector: string) => {
	const anchor = popup.ownerDocument.querySelector(selector)
	if (anchor === null) {
		return
	}
	const p = popup.getBoundingClientRect()
	const a = anchor.getBoundingClientRect()
	if (p.width === 0 || a.width === 0) {
		return
	}
	const block =
		p.top >= a.bottom - 2
			? "top"
			: p.bottom <= a.top + 2
				? "bottom"
				: Math.abs(p.top - a.top) <= Math.abs(p.bottom - a.bottom)
					? "top"
					: "bottom"
	const inline =
		p.left >= a.right - 2
			? "left"
			: p.right <= a.left + 2
				? "right"
				: Math.abs(p.left - a.left) <= Math.abs(p.right - a.right)
					? "left"
					: "right"
	popup.setAttribute("data-origin", `${block}-${inline}`)
}

/**
 * Marks which corner the popup grows from each time it opens or closes, so one that flipped above
 * its trigger (or to its other side) grows from the edge it's really on.
 */
const followOrigin = (node: HTMLElement, selector: string) =>
	Stream.callback<never>(() =>
		Effect.acquireRelease(
			Effect.sync(() => {
				// once the browser has placed it, before it paints
				const toggle = () => requestAnimationFrame(() => markOrigin(node, selector))
				node.addEventListener("beforetoggle", toggle)
				if (node.matches(":popover-open")) {
					markOrigin(node, selector)
				}
				return () => node.removeEventListener("beforetoggle", toggle)
			}),
			(stop) => Effect.sync(stop),
		),
	)

/**
 * While a light-dismiss popup holds focus, it holds the page too: the page's single-key shortcuts
 * (PageKeys) stay off, as they do for an open kit menu or a modal dialog.
 */
const claimPage = (node: HTMLElement) =>
	Stream.callback<never>(() =>
		Effect.acquireRelease(
			Effect.sync(() => {
				let release: (() => void) | undefined
				const update = (focused: EventTarget | null) => {
					const holds =
						node.popover === "auto" &&
						node.matches(":popover-open") &&
						isNode(focused) &&
						node.contains(focused)
					if (holds && release === undefined) {
						release = HtmlSubscription.holdModal(node)
					} else if (!holds && release !== undefined) {
						release()
						release = undefined
					}
				}
				const focusin = () => update(node.ownerDocument.activeElement)
				const focusout = (event: FocusEvent) => update(event.relatedTarget)
				const toggle = () => update(node.ownerDocument.activeElement)
				node.addEventListener("focusin", focusin)
				node.addEventListener("focusout", focusout)
				node.addEventListener("toggle", toggle)
				return () => {
					node.removeEventListener("focusin", focusin)
					node.removeEventListener("focusout", focusout)
					node.removeEventListener("toggle", toggle)
					release?.()
				}
			}),
			(stop) => Effect.sync(stop),
		),
	)

/**
 * While a light-dismiss popup is open it joins the kit's dismissal stack, the one Dialog, Popover
 * and Menu share: Escape or a press outside closes the topmost layer only, so Escape in a picker
 * inside a dialog closes the picker and the dialog stays. Its anchor counts as inside it.
 */
const dismissWhileOpen = (node: HTMLElement, anchor: string) =>
	Stream.callback<boolean>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const toggle = (event: Event) =>
					Queue.offerUnsafe(queue, (event as ToggleEvent).newState === "open")
				Queue.offerUnsafe(queue, node.matches(":popover-open"))
				node.addEventListener("toggle", toggle)
				return toggle
			}),
			(toggle) => Effect.sync(() => node.removeEventListener("toggle", toggle)),
		),
	).pipe(
		Stream.changes,
		Stream.switchMap((open) =>
			open && node.popover === "auto"
				? Dismissal.trackDismissal(node, {
						insideSelector: anchor,
						reasons: ["escape-key", "outside-press"],
					}).pipe(
						Stream.mapEffect(() =>
							Effect.sync(() => node.matches(":popover-open") && node.hidePopover()),
						),
						Stream.drain,
					)
				: Stream.empty,
		),
	)

const Follow = /* @__PURE__ */ Mount.makeStream(
	"Anchor.Follow",
	{ args: { track: Positioning.TrackPositionArgs, unless: Schema.optional(Schema.String) } },
	(node: HTMLElement, args, changes) =>
		Stream.mergeAll(
			[
				followOrigin(node, args.track.anchorSelector),
				claimPage(node),
				dismissWhileOpen(node, args.track.anchorSelector),
				supported() || (args.unless !== undefined && matchMedia(args.unless).matches)
					? Stream.empty
					: Positioning.trackPosition(
							node,
							args.track,
							Stream.map(changes, (next) => next.track),
						).pipe(Stream.drain),
			],
			{ concurrency: "unbounded" },
		),
)

/**
 * Where CSS anchor positioning is missing, places the popup against the element `selector` matches,
 * with the kit's Positioning, and keeps it there while the page scrolls. `unless` is a media query
 * under which the popup's own styles place it (a sheet on a phone).
 */
export const followAnchor = (
	selector: string,
	options: Omit<Positioning.PositionerOptions, "side"> & {
		readonly side: Positioning.Side
		readonly unless?: string
	},
) => {
	const { unless, ...placement } = options
	const track = Positioning.trackArgs(
		{ positionMethod: "fixed", ...placement },
		{ side: options.side, anchorSelector: selector },
	)
	return Follow(unless === undefined ? { track } : { track, unless }).pipe(
		Mount.map(() => Component.noop),
	)
}
