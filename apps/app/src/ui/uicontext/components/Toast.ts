import { Command, Component, Mount, Subscription, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import type { ToastItem } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { Context, Effect, Queue, Schema, Stream } from "effect"
import { buttonStyle } from "./Button.ts"
import { sx, varName } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import { toastVars } from "./toast.stylex.ts"
import {
	color,
	corner,
	elevation,
	font,
	icon,
	motion,
	space,
	stroke,
	weight,
	family,
} from "./tokens.stylex.ts"
import { safeArea } from "./safeArea.stylex.ts"
import { labels } from "./Locale.ts"
import { toastLabels } from "./locale/en/toast.ts"
import { closeToast, offerOf, ToastActionOffer, variantOf } from "./Toast.core.ts"
import type { ToastInput, ToastVariant } from "./Toast.core.ts"

const { t } = labels(toastLabels)

// Toast: a short note that something happened ("Issue archived", "Couldn't save"), shown at the
// bottom right of the screen (across the bottom on a phone) and gone after a few seconds. It's read
// out politely, without interrupting, and never takes focus. One with an action, or that says what
// went wrong, stays longer (ACTION_TOAST_TIMEOUT); one with words that are nowhere else, or that
// offers lost work back, stays until it is closed (UNTIL_CLOSED). The timer pauses while the pointer is
// on the stack or focus is in it, and F6 moves focus to the stack and back. The stack sits in the top
// layer and raises itself over a Dialog or Sheet that opens later, so a toast stays visible and its
// action stays pressable while a modal is open. A swipe sideways dismisses a toast, on a touch screen
// or with a mouse.
//
// createApp renders a Toaster around the app (`toaster: false` to draw your own). Otherwise render
// it once, around the app's body. Any component inside it posts a toast by sending to the provider:
//
//   Toaster(h, { children: [App(h, {})], action: (toast) => toast.id.startsWith("archived:")
//     ? { label: "Undo", message: Msg.ClickedUndo({ id: toast.id }) } : undefined })
//
//   // in App's update
//   $.send(ToastProvider, showToast({ id: `archived:${issue.id}`, title: "Issue archived", variant: "success" }))
//
// An action, such as Undo, is one button on the toast. Pressing it closes the toast and sends its
// message to the component that renders the Toaster, which knows the toast by its id.
//
// Or the toast carries its action itself, and the page that posted it hears the press, with no
// change to whoever renders the Toaster:
//
//   $.send(ToastProvider, showToast({ id: "rows:archived", title: "Archived 2 rows",
//     action: { label: "Undo", event: "table:rows-archived", detail: ids } }))
//
//   // in the same page's subscriptions
//   onToastAction("table:rows-archived", (ids) => Msg.ClickedUndo({ ids }))

export { ToastProvider, type ToastItem }

export {
	ACTION_TOAST_TIMEOUT,
	UNTIL_CLOSED,
	COPY_WORDS,
	closeToast,
	offerOf,
	showToast,
	ToastActionOffer,
	type ToastInput,
	ToastVariant,
	variantOf,
} from "./Toast.core.ts"

/** A press of a toast's own action: its event, and the ids it is about. */
export interface ToastActionPress {
	readonly event: string
	readonly detail: ReadonlyArray<string>
}

/** Where the presses of toasts' own actions go, and who hears them: one for the whole app. */
export interface ToastActionsShape {
	readonly press: (press: ToastActionPress) => void
	readonly listen: (listener: (press: ToastActionPress) => void) => () => void
}

const makeToastActions = (): ToastActionsShape => {
	const listeners = new Set<(press: ToastActionPress) => void>()
	return {
		press: (press) => {
			for (const listener of listeners) {
				listener(press)
			}
		},
		listen: (listener) => {
			listeners.add(listener)
			return () => {
				listeners.delete(listener)
			}
		},
	}
}

/** The presses of toasts' own actions: the Toaster's buttons send to it, `onToastAction` hears it. */
export const ToastActions: Context.Reference<ToastActionsShape> =
	/* @__PURE__ */ Context.Reference<ToastActionsShape>("uicontext/ToastActions", {
		defaultValue: makeToastActions,
	})

const PressToastAction = /* @__PURE__ */ Command.make(
	"PressToastAction",
	{ args: { event: Schema.String, detail: Schema.Array(Schema.String) } },
	({ event, detail }) =>
		Effect.map(Effect.service(ToastActions), (actions) => {
			actions.press({ event, detail })
		}),
)

/**
 * Hears the presses of a toast's own action, posted with `action: { event, ... }`: `f` turns the
 * ids it is about into this component's message. For as long as the subscription is asked for.
 */
export const onToastAction = <Msg>(
	event: string,
	f: (detail: ReadonlyArray<string>) => Msg | undefined,
) =>
	Subscription.make("toast-action", event, (name) =>
		Stream.callback<Msg>((queue) =>
			Effect.flatMap(Effect.service(ToastActions), (actions) =>
				Effect.acquireRelease(
					Effect.sync(() =>
						actions.listen((press) => {
							if (press.event !== name) {
								return
							}
							const message = f(press.detail)
							if (message !== undefined) {
								Queue.offerUnsafe(queue, message)
							}
						}),
					),
					(stop) => Effect.sync(stop),
				),
			),
		),
	)

const ToastActionMessage = /* @__PURE__ */ UiSchema.TaggedEnum({ Pressed: {} })

/** A toast's own action: pressed, it closes the toast and sends its event to whoever listens. */
const ToastActionButton = /* @__PURE__ */ Html.component({
	name: "ToastAction",
	props: Schema.Struct({ id: Schema.String, offer: ToastActionOffer }),
	model: Schema.Struct({}),
	message: ToastActionMessage,
}).make({
	init: () => ({}),
	update: ($) =>
		$.send(ToastProvider, closeToast($.props.id)).run(
			Command.asNoop(
				PressToastAction.make({ event: $.props.offer.event, detail: $.props.offer.detail ?? [] }),
			),
		),
	view: (h) =>
		h.button
			.attrs({
				type: "button",
				"data-toast-action": "",
				...sx(...buttonStyle({ size: "sm", emphasis: "outline" })),
			})
			.on("click", ToastActionMessage.Pressed())
			.children(h.props.offer.label),
})

// how far a toast rises: the heights of the newer toasts in front of it, and a gap for each
const place = `(var(--toast-offset-y, 0px) + var(--toast-index, 0) * ${space.md})`

const styles = stylex.create({
	// the browser's popover box, reset and placed at the bottom right
	viewport: {
		position: "fixed",
		// `toastVars.lift` is how far the bottom's taken by a sheet or a footer marked `data-toast-avoid`
		// and rises above it by a transform, which moves on the GPU where a changing inset would lay out
		inset: { default: "auto 16px 16px auto", "@media (max-width: 639px)": "auto 0 0 0" },
		translate: {
			default: `0 calc(max(0px, ${toastVars.lift} - 8px) * -1)`,
			"@media (max-width: 639px)": `0 calc(${toastVars.lift} * -1)`,
		},
		transitionProperty: "translate",
		transitionDuration: motion.enter,
		transitionTimingFunction: motion.easeOut,
		boxSizing: "border-box",
		// every toast sits in one cell at the bottom, and rises by the heights of the newer ones in front
		// of it (the provider's --toast-offset-y), so the stack glides when one arrives or leaves
		display: "grid",
		alignItems: "end",
		width: { default: 360, "@media (max-width: 639px)": "100%" },
		maxWidth: "100vw",
		margin: 0,
		padding: {
			default: 0,
			"@media (max-width: 639px)": `0 ${space.md} max(${space.md}, ${safeArea.bottom})`,
		},
		borderWidth: 0,
		backgroundColor: "transparent",
		color: color.fg,
		overflow: "visible",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: stroke.focusGap,
		pointerEvents: "none",
	},
	toast: {
		boxSizing: "border-box",
		position: "relative",
		display: "grid",
		gridTemplateColumns: "auto minmax(0, 1fr) auto",
		alignItems: "start",
		columnGap: space.md,
		paddingBlock: space.lg,
		paddingInlineStart: space.lg,
		paddingInlineEnd: space.md,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.popover,
		backgroundColor: color.overlay,
		boxShadow: elevation.menu,
		fontFamily: family.sans,
		pointerEvents: "auto",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: stroke.focusGap,
		gridRow: "1",
		gridColumn: "1",
		// rises and fades in, and leaves the same way, faster: transitions, so a toast that arrives while
		// another is still moving picks up from where it is. A closing toast stops counting at once, so
		// the ones behind it close the gap while it fades.
		opacity: { default: 1, ":is([data-starting-style], [data-ending-style])": 0 },
		translate: {
			default: `0 calc(${place} * -1)`,
			":is([data-starting-style])": `0 calc(${motion.shift} * 3)`,
			":is([data-ending-style])": `0 calc(${place} * -1 + ${motion.shift} * 1.5)`,
		},
		scale: { default: 1, ":is([data-ending-style])": motion.pop },
		// a swipe follows the pointer; let go short and it springs back quickly, past the line and it
		// carries on off the edge it was thrown toward
		transform: {
			default: "translateX(var(--toast-swipe-movement-x, 0px))",
			":is([data-ending-style][data-swipe-direction=right])": `translateX(calc(100% + ${space.xl}))`,
			":is([data-ending-style][data-swipe-direction=left])": `translateX(calc(-100% - ${space.xl}))`,
		},
		// the provider turns transitions off inline while a finger drags it
		transitionProperty: "opacity, translate, scale, transform",
		transitionDuration: {
			default: `${motion.drawer}, ${motion.move}, ${motion.drawer}, ${motion.enter}`,
			":is([data-ending-style])": `${motion.slow}, ${motion.move}, ${motion.slow}, ${motion.slow}`,
		},
		transitionTimingFunction: motion.easeOut,
		cursor: { default: null, ":is([data-swiping])": "grabbing" },
	},
	// past the limit: kept, inert and hidden until newer ones close
	limited: { display: "none" },
	noIcon: { gridTemplateColumns: "minmax(0, 1fr) auto" },
	icon: { width: 16, height: 16, marginBlockStart: 1, flexShrink: 0 },
	success: { color: color.success },
	danger: { color: color.danger },
	text: { display: "flex", flexDirection: "column", gap: space.xxs, minWidth: 0 },
	title: {
		margin: 0,
		fontSize: font.sm,
		fontWeight: weight.medium,
		lineHeight: 1.4,
		color: color.fg,
		overflowWrap: "anywhere",
	},
	description: {
		margin: 0,
		fontSize: font.sm,
		lineHeight: 1.45,
		color: color.muted,
		overflowWrap: "anywhere",
	},
	actions: {
		display: "flex",
		alignItems: "center",
		gap: space.xs,
		marginBlock: `calc(-1 * ${space.xxs})`,
	},
	close: { color: color.muted },
	x: { width: 14, height: 14 },
	// a preview: the stack drawn in place, at rest
	stillStack: {
		display: "flex",
		flexDirection: "column",
		gap: space.md,
		width: "min(100%, 360px)",
	},
	stillToast: { transitionProperty: "none" },
	stroke: {
		fill: "none",
		stroke: "currentColor",
		strokeWidth: icon.stroke,
		strokeLinecap: "round",
		strokeLinejoin: "round",
	},
})

/**
 * Keeps the stack clear of what sits at the bottom of the screen: an open bottom sheet, a phone's
 * dialog, a compose window's footer. Anything marked `data-toast-avoid` that reaches the bottom
 * under the stack lifts it above its top edge; a full-height panel doesn't. It measures as the page
 * changes, at most once a frame. What is marked `data-toast-lifted` (the offline notice) reads the
 * same `toastVars.lift` and rises with the stack.
 *
 * A toast that arrives while another popover is open, such as a phone's sidebar drawer, is shown
 * over it: the stack joins the top layer again, as its newest. The provider does so for dialogs.
 */
const LiftOverBottomLayers = /* @__PURE__ */ Mount.makeStream(
	"Toast.LiftOverBottomLayers",
	{},
	(node: HTMLElement) =>
		Stream.callback<never>(() =>
			Effect.acquireRelease(
				Effect.sync(() => {
					let frame = 0
					let lift = -1
					let shown = 0
					const sizes = new ResizeObserver(() => schedule())
					// each element is observed once: observing it again calls back, which would measure every frame
					const observed = new Set<Element>()
					const measure = () => {
						frame = 0
						const viewport = node.querySelector<HTMLElement>(":scope > [data-toast-viewport]")
						if (viewport === null) {
							return
						}
						const count = viewport.childElementCount
						if (
							count > shown &&
							viewport.matches(":popover-open") &&
							!viewport.contains(node.ownerDocument.activeElement) &&
							node.ownerDocument.querySelector("[popover=auto]:popover-open") !== null
						) {
							viewport.hidePopover()
							viewport.showPopover()
						}
						shown = count
						// with no toast showing, and nothing marked `data-toast-lifted` (the offline notice,
						// which sits with the toasts), there is nothing to lift and nothing to measure
						const avoid =
							viewport.childElementCount === 0 && node.querySelector("[data-toast-lifted]") === null
								? []
								: [...node.ownerDocument.querySelectorAll<HTMLElement>("[data-toast-avoid]")]
						for (const element of observed) {
							if (avoid.some((each) => each === element)) {
								continue
							}
							sizes.unobserve(element)
							observed.delete(element)
						}
						for (const element of avoid) {
							if (observed.has(element)) {
								continue
							}
							sizes.observe(element)
							observed.add(element)
						}
						const height = window.innerHeight
						let next = 0
						const stack = avoid.length === 0 ? null : viewport.getBoundingClientRect()
						if (stack !== null) {
							for (const element of avoid) {
								const box = element.getBoundingClientRect()
								if (box.width === 0 || box.height === 0) {
									continue
								}
								const below = box.bottom >= height - 96 && box.top > height * 0.35
								const across = box.left < stack.right && box.right > stack.left
								if (below && across) {
									next = Math.max(next, height - box.top)
								}
							}
						}
						if (next === lift) {
							return
						}
						lift = next
						// on the mount's own box, so what is marked `data-toast-lifted` reads it as the stack does
						if (next === 0) {
							node.style.removeProperty(varName(toastVars.lift))
						} else {
							node.style.setProperty(varName(toastVars.lift), `${Math.round(next)}px`)
						}
					}
					const schedule = () => {
						if (frame === 0) {
							frame = requestAnimationFrame(measure)
						}
					}
					const changes = new MutationObserver(schedule)
					changes.observe(node.ownerDocument.body, {
						subtree: true,
						childList: true,
						attributes: true,
						attributeFilter: ["data-toast-avoid", "open", "hidden", "class"],
					})
					window.addEventListener("resize", schedule)
					schedule()
					return () => {
						cancelAnimationFrame(frame)
						changes.disconnect()
						sizes.disconnect()
						window.removeEventListener("resize", schedule)
					}
				}),
				(cleanup) => Effect.sync(cleanup),
			),
		),
)

const Icon = <M>(h: Html.H<M>, variant: ToastVariant) =>
	variant === "neutral"
		? null
		: h.svg
				.attrs({ viewBox: "0 0 16 16", "aria-hidden": "true", ...sx(styles.icon, styles[variant]) })
				.children(
					h.circle.attrs({ cx: "8", cy: "8", r: "6.75", ...sx(styles.stroke) }),
					h.path.attrs({
						d: variant === "success" ? "M5.25 8.25l1.9 1.9 3.6-3.9" : "M8 4.75v3.75M8 11.1v.15",
						...sx(styles.stroke),
					}),
				)

/** The one action a toast offers, and the message its press sends to the component that renders the Toaster. */
export interface ToastAction<M> {
	readonly label: string
	readonly message: M
}

export interface ToasterOptions<M, C extends View.Input<M, unknown>> {
	/** the app's body: components inside it can send to the provider */
	readonly children: C
	/** the action button a toast offers, from its id or variant; none by default */
	readonly action?: (toast: ToastItem) => ToastAction<M> | undefined
	/** a toast closed by the person or by its timer */
	readonly onDismissed?: (id: string) => M | undefined
	/** milliseconds before a toast closes on its own, 5000 by default */
	readonly timeout?: number
	/** how many show at once, 3 by default; older ones wait their turn */
	readonly limit?: number
	/** the stack's landmark name, "Notifications" by default */
	readonly label?: string
	/** styles for the element around the children: a flex column, when the body fills a frame */
	readonly style?: Style
}

export const Toaster = <M, C extends View.Input<M, unknown>>(
	h: Html.H<M>,
	options: ToasterOptions<M, C>,
) =>
	ToastProvider(h, {
		props: {
			swipeDirections: ["left", "right"],
			...(options.timeout === undefined ? {} : { timeout: options.timeout }),
			...(options.limit === undefined ? {} : { limit: options.limit }),
		},
		onEmit: { Dismissed: ({ id }) => options.onDismissed?.(id) },
		view: (toastProvider) =>
			h.div
				.attrs(sx(options.style))
				.onMount(LiftOverBottomLayers({}).pipe(Mount.map(() => Component.noop)))
				.children(
					options.children,
					toastProvider
						.viewport(h.div)
						.attrs({
							"aria-label": options.label ?? t(h, "toast.notifications"),
							"data-toast-viewport": "",
							...sx(styles.viewport),
						})
						.children(
							toastProvider.toasts.map((toast) => {
								const variant = variantOf(toast)
								const action = options.action?.(toast)
								// the toast's own action, where the Toaster's renderer gives none
								const offer = action === undefined ? offerOf(toast) : undefined
								return toastProvider
									.root({ element: h.div, toast })
									.attrs(
										sx(
											styles.toast,
											variant === "neutral" && styles.noIcon,
											toast.limited && styles.limited,
										),
									)
									.children(
										Icon(h, variant),
										h.div
											.attrs(sx(styles.text))
											.children(
												toast.title !== undefined &&
													toastProvider
														.title({ element: h.p, toast })
														.attrs(sx(styles.title))
														.children(toast.title),
												toast.description !== undefined &&
													toastProvider
														.description({ element: h.p, toast })
														.attrs(sx(styles.description))
														.children(toast.description),
											),
										h.div.attrs(sx(styles.actions)).children(
											action !== undefined &&
												// the action closes the toast too, then its message goes to the app
												toastProvider
													.close({
														element: toastProvider.action({ element: h.button, toast }),
														toast,
													})
													.attrs(sx(...buttonStyle({ size: "sm", emphasis: "outline" })))
													.on("click", action.message)
													.children(action.label),
											offer !== undefined &&
												ToastActionButton(h, {
													key: `action:${toast.id}`,
													props: { id: toast.id, offer },
												}),
											toastProvider
												.close({ element: h.button, toast })
												.attrs({
													"data-toast-close": "",
													"aria-label": t(h, "toast.dismissNotification"),
													...sx(
														...buttonStyle({
															size: "sm",
															emphasis: "ghost",
															iconOnly: true,
															style: styles.close,
														}),
													),
												})
												.children(
													h.svg
														.attrs({ viewBox: "0 0 14 14", "aria-hidden": "true", ...sx(styles.x) })
														.children(
															h.path.attrs({
																d: "M3.5 3.5l7 7M10.5 3.5l-7 7",
																...sx(styles.stroke),
															}),
														),
												),
										),
									)
							}),
						),
				),
	})

/** One toast in a `ToastPreview`: what `showToast` takes, and the label of its action, if it has one. */
export interface ToastPreviewItem extends Omit<ToastInput, "timeout" | "action"> {
	readonly action?: string
}

/**
 * Toasts drawn as they look on screen, stacked oldest first, with no behaviour: for a docs page or a
 * picture of a feature. They're hidden from assistive technology and take no input. Use `Toaster` and
 * `showToast` for toasts people see.
 */
export const ToastPreview = <M>(
	h: Html.H<M>,
	options: {
		/** the toasts to draw, oldest first */
		readonly toasts: ReadonlyArray<ToastPreviewItem>
	},
) =>
	h.div
		.attrs({ "aria-hidden": "true", inert: "", "data-still": "", ...sx(styles.stillStack) })
		.children(
			options.toasts.map((toast) => {
				const variant = toast.variant ?? "neutral"
				return h.div
					.key(toast.id)
					.attrs(sx(styles.toast, styles.stillToast, variant === "neutral" && styles.noIcon))
					.children(
						Icon(h, variant),
						h.div
							.attrs(sx(styles.text))
							.children(
								h.p.attrs(sx(styles.title)).children(toast.title),
								toast.description !== undefined &&
									h.p.attrs(sx(styles.description)).children(toast.description),
							),
						h.div.attrs(sx(styles.actions)).children(
							toast.action !== undefined &&
								h.span
									.attrs(sx(...buttonStyle({ size: "sm", emphasis: "outline" })))
									.children(toast.action),
							h.span
								.attrs(
									sx(
										...buttonStyle({
											size: "sm",
											emphasis: "ghost",
											iconOnly: true,
											style: styles.close,
										}),
									),
								)
								.children(
									h.svg
										.attrs({ viewBox: "0 0 14 14", ...sx(styles.x) })
										.children(
											h.path.attrs({ d: "M3.5 3.5l7 7M10.5 3.5l-7 7", ...sx(styles.stroke) }),
										),
								),
						),
					)
			}),
		)
