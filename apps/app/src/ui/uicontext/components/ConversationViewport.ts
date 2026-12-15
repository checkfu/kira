import { Mount, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Queue, Schema, Stream } from "effect"
import { Button } from "./Button.ts"
import { lettersStay } from "./PageKeys.ts"
import { sx } from "./Sx.ts"
import { color, font, motion, space, corner, elevation } from "./tokens.stylex.ts"

// A conversation's scrolling region, anchored to the bottom: it follows new messages until the reader
// scrolls back, then offers "Jump to latest". Older messages loading above keep the reader's place
// (the row they were reading stays where it was), and reaching the top reports `ReachedStart` so the
// app can load more. Given the id of the unread line (`unread`), it opens there instead of at the
// bottom, and while that line is above the view a pill offers to jump back to it. `openAt` opens it
// at any other row instead, such as a message a link names.
//
// A conversation read from its middle is `unfinished`: its newest messages are not here yet. The view
// then follows nothing, reports `ReachedEnd` as the reader nears the last row so the app can load
// what comes after, and "Jump to latest" asks the app for the newest (`AskedLatest`).
//
// Rows that should hold the reader's place carry `data-anchor` (Channel's do).

const styles = stylex.create({
	root: {
		position: "relative",
		display: "grid",
		gridTemplateRows: "minmax(0, 1fr)",
		minWidth: 0,
		minHeight: 0,
	},
	viewport: {
		minWidth: 0,
		minHeight: 0,
		overflowY: "auto",
		// the observer keeps the place itself; the browser's own anchoring would move it twice
		overflowAnchor: "none",
		scrollBehavior: "auto",
		paddingInlineEnd: space.xxs,
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		outlineOffset: -2,
	},
	limit: (height: number) => ({ maxHeight: `${height}px` }),
	content: { display: "flow-root" },
	fill: { flexGrow: 1 },
	toEnd: { display: "flex", flexDirection: "column" },
	end: { marginBlockStart: "auto" },
	actions: {
		position: "absolute",
		insetInline: 0,
		insetBlockEnd: space.md,
		display: "flex",
		justifyContent: "center",
		pointerEvents: "none",
		// SEEN: on a phone a message's floating toolbar lay over "Jump to latest" and took the tap
		zIndex: 4,
	},
	top: { insetBlockEnd: "auto", insetBlockStart: space.md },
	jump: {
		pointerEvents: "auto",
		borderRadius: corner.pill,
		backgroundColor: { default: color.overlay, ":hover": color.raised },
		boxShadow: elevation.raised,
		animationName: {
			default: stylex.keyframes({ from: { opacity: 0, transform: "translateY(4px) scale(0.97)" } }),
			"@media (prefers-reduced-motion: reduce)": stylex.keyframes({ from: { opacity: 0 } }),
		},
		animationDuration: "160ms",
		animationTimingFunction: motion.ease,
	},
	unread: {
		pointerEvents: "auto",
		display: "inline-flex",
		alignItems: "center",
		gap: space.sm,
		minBlockSize: { default: 30, "@media (pointer: coarse)": 40 },
		paddingInline: space.lg,
		borderWidth: 0,
		borderRadius: corner.pill,
		backgroundColor: color.danger,
		color: "white",
		boxShadow: elevation.raised,
		fontFamily: "inherit",
		fontSize: font.sm,
		fontWeight: 600,
		fontVariantNumeric: "tabular-nums",
		cursor: "pointer",
		transform: { default: "none", ":active": "scale(0.97)" },
		transitionProperty: "transform",
		transitionDuration: motion.fast,
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		outlineOffset: 2,
		animationName: {
			default: stylex.keyframes({
				from: { opacity: 0, transform: "translateY(-4px) scale(0.97)" },
			}),
			"@media (prefers-reduced-motion: reduce)": stylex.keyframes({ from: { opacity: 0 } }),
		},
		animationDuration: "160ms",
		animationTimingFunction: motion.ease,
	},
	icon: { flexShrink: 0 },
})

const Message = UiSchema.TaggedEnum({
	FollowingChanged: { following: Schema.Boolean },
	UnreadAboveChanged: { above: Schema.Boolean },
	ReachedTop: {},
	ReachedBottom: {},
	ClickedJump: {},
	ClickedJumpToUnread: {},
	/** a character typed while the scroller has focus: kept from the page's keys (`lettersStay`) */
	KeptLetter: {},
})

export const ConversationViewportEvents = UiSchema.TaggedEnum({
	/** the reader is near the top, or the rows don't fill the view: load older messages, if there are any */
	ReachedStart: {},
	/** an `unfinished` view's reader is near its last row: load the messages after it */
	ReachedEnd: {},
	/** "Jump to latest" in an `unfinished` view: show the newest messages, and the view goes to them */
	AskedLatest: {},
	/** whether the reader is at the last row: said once as the view opens, then as it changes */
	Following: { following: Schema.Boolean },
})

const bottomTolerance = 2

const watchScrollport = (viewport: HTMLElement, resized: () => void, scrolled: () => void) => {
	const resize = new ResizeObserver(resized)
	resize.observe(viewport)
	const content = viewport.firstElementChild
	if (content !== null) {
		resize.observe(content)
	}
	viewport.addEventListener("scroll", scrolled, { passive: true })
	return () => {
		resize.disconnect()
		viewport.removeEventListener("scroll", scrolled)
	}
}

const jumpToBottom = (viewport: HTMLElement, focus: boolean) => {
	viewport.scrollTop = viewport.scrollHeight
	if (focus) {
		viewport.focus({ preventScroll: true })
	}
}

export interface ConversationScrollState {
	readonly following: boolean
	readonly canJump: boolean
}

function attachScrollport(viewport: HTMLElement, report: (state: ConversationScrollState) => void) {
	let following = false
	let lastTop = viewport.scrollTop
	let lastState: ConversationScrollState | undefined

	const sync = (scrolled: boolean) => {
		if (viewport.clientHeight === 0) {
			return
		}
		const top = viewport.scrollTop
		const bottom = viewport.scrollHeight - viewport.clientHeight
		const atBottom = bottom - top <= bottomTolerance
		if (!atBottom && lastTop - top > bottomTolerance) {
			following = false
		}
		// Growing a page that initially fits must leave it at the top. A resize or an
		// upward clamp from shrinking content doesn't count as arriving at the end.
		if (scrolled && atBottom && bottom > bottomTolerance && top > lastTop) {
			following = true
		}
		if (following && !atBottom) {
			viewport.scrollTop = bottom
		}
		if (scrolled || following) {
			lastTop = viewport.scrollTop
		}
		const canJump = !following && bottom > bottomTolerance
		if (lastState?.following === following && lastState.canJump === canJump) {
			return
		}
		lastState = { following, canJump }
		report(lastState)
	}

	const dispose = watchScrollport(
		viewport,
		() => sync(false),
		() => sync(true),
	)
	sync(false)
	return {
		jump: () => {
			following = true
			jumpToBottom(viewport, true)
			sync(false)
		},
		dispose,
	}
}

/**
 * Attach follow behavior to an existing named, focusable overflow region. Its stable first
 * child should contain the growing content. Map the reported state with `Mount.map` and
 * increment `jump` on activation of the app's Jump to latest button when `canJump` is true.
 * Mounting preserves the initial scroll position. Only an explicit jump moves focus.
 */
export const AttachConversationViewport = Mount.makeStream(
	"ConversationViewport.Attach",
	{ args: { jump: Schema.Number } },
	(viewport: HTMLElement, initial, changes) =>
		Stream.callback<ConversationScrollState>(
			Effect.fnUntraced(function* (queue) {
				const observer = yield* Effect.acquireRelease(
					Effect.sync(() => attachScrollport(viewport, (state) => Queue.offerUnsafe(queue, state))),
					(observer) => Effect.sync(observer.dispose),
				)
				let lastJump = initial.jump
				yield* Stream.runForEach(changes, ({ jump }) =>
					Effect.sync(() => {
						if (jump === lastJump) {
							return
						}
						lastJump = jump
						observer.jump()
					}),
				).pipe(Effect.forkScoped)
			}),
		),
)

/** how close to an end counts as reaching it, so more messages arrive before the reader gets there */
const endDistance = 240

interface Options {
	readonly unread: string | undefined
	readonly openAt: string | undefined
	readonly unfinished: boolean
	readonly report: (message: typeof Message.Type) => void
}

function observeViewport(viewport: HTMLElement, options: Options) {
	let unfinished = options.unfinished
	let following = !unfinished
	let unreadAbove = false
	let previousTop = viewport.scrollTop
	// the row the reader is reading, how far below the viewport's top it sits, and how far down the
	// view was scrolled then
	let anchor: {
		readonly node: Element
		readonly offset: number
		readonly scrolled: number
	} | null = null
	let lastHeight = 0
	let lastStartHeight = -1
	let lastEndHeight = -1
	let unread = options.unread
	let openAt = options.openAt
	// the row last opened at: naming it again leaves the reader where they are
	let openedAt: string | undefined
	// the view opens at its row (the one asked for, else the unread line) once, when it is there: at
	// the start, or when what the row sits in arrives after the view did, until the reader scrolls
	let opening = true

	const follow = (next: boolean) => {
		if (following === next) {
			return
		}
		following = next
		options.report(Message.FollowingChanged({ following: next }))
	}

	// a row of this view: the page may draw the same message elsewhere too, in the thread open beside it
	const nodeOf = (id: string | undefined) =>
		id === undefined ? null : viewport.querySelector(`#${CSS.escape(id)}`)
	const unreadNode = () => nodeOf(unread)

	const measureUnread = () => {
		const node = unreadNode()
		const above =
			node !== null &&
			node.getBoundingClientRect().bottom < viewport.getBoundingClientRect().top + 4
		if (above === unreadAbove) {
			return
		}
		unreadAbove = above
		options.report(Message.UnreadAboveChanged({ above }))
	}

	// The row to keep in place: the first in view, but not the list's first while another shows. That
	// one stops being the first when older rows are read in, and what it carried as the first (its
	// day, its writer's name) goes, so the rows under it would move.
	const remember = () => {
		const { top, bottom } = viewport.getBoundingClientRect()
		const rows = viewport.querySelectorAll("[data-anchor]")
		const at = [...rows].findIndex((row) => row.getBoundingClientRect().bottom > top)
		const next = at === 0 ? rows[1] : undefined
		const node = next !== undefined && next.getBoundingClientRect().top < bottom ? next : rows[at]
		anchor =
			node === undefined
				? null
				: {
						node,
						offset: node.getBoundingClientRect().top - top,
						scrolled: viewport.scrollTop,
					}
	}

	// Content grew or shrank above the reader: the row they were reading goes back where it was. Rows
	// may arrive between a scroll and its event, so the row is looked for where the scroll took it,
	// before anything else is made of the new rows.
	const keepPlace = () => {
		if (following || anchor === null || !anchor.node.isConnected) {
			return
		}
		const offset = anchor.node.getBoundingClientRect().top - viewport.getBoundingClientRect().top
		const grown = offset - anchor.offset + (viewport.scrollTop - anchor.scrolled)
		if (Math.abs(grown) > 0.5) {
			viewport.scrollTop += grown
			previousTop += grown
		}
	}

	const sync = () => {
		if (viewport.clientHeight === 0) {
			return
		}
		const top = viewport.scrollTop
		const bottom = viewport.scrollHeight - viewport.clientHeight
		if (bottom - top <= bottomTolerance) {
			if (!unfinished) {
				follow(true)
			}
			previousTop = bottom
		} else {
			// Growth alone leaves the previous scroll position in place. Only actual upward
			// movement pauses following, even when a scroll and a resize arrive in one frame.
			if (previousTop - top > bottomTolerance) {
				follow(false)
				opening = false
			}
			if (following) {
				viewport.scrollTop = bottom
			}
			previousTop = viewport.scrollTop
		}
		remember()
		measureUnread()
		// rows were let go: an end come to again is told again, though the list was this tall before
		if (viewport.scrollHeight < lastHeight) {
			lastStartHeight = -1
			lastEndHeight = -1
		}
		lastHeight = viewport.scrollHeight
		if (viewport.scrollTop < endDistance && viewport.scrollHeight !== lastStartHeight) {
			lastStartHeight = viewport.scrollHeight
			options.report(Message.ReachedTop())
		}
		if (
			unfinished &&
			bottom - viewport.scrollTop < endDistance &&
			viewport.scrollHeight !== lastEndHeight
		) {
			lastEndHeight = viewport.scrollHeight
			options.report(Message.ReachedBottom())
		}
	}

	// open at its row, a third of the way down, when it's further up than one screen
	const openAtRow = () => {
		const start = nodeOf(openAt ?? unread)
		if (!opening || start === null || viewport.clientHeight === 0) {
			return
		}
		opening = false
		openedAt = openAt
		const offset =
			start.getBoundingClientRect().top - viewport.getBoundingClientRect().top + viewport.scrollTop
		if (unfinished || viewport.scrollHeight - offset > viewport.clientHeight) {
			viewport.scrollTop = Math.max(0, offset - viewport.clientHeight / 3)
			previousTop = viewport.scrollTop
			follow(false)
		}
	}

	// the row to open at before the ends: at the top of a list about to be left, nothing is asked for
	const moved = () => {
		keepPlace()
		openAtRow()
		sync()
	}

	openAtRow()

	const dispose = watchScrollport(viewport, moved, moved)
	sync()
	options.report(Message.FollowingChanged({ following }))

	return {
		jump: (focus: boolean) => {
			// the Jump button disappears once following, so focus moves to the region it scrolled; a send
			// leaves focus in the composer
			opening = false
			openedAt = undefined
			// an unfinished view goes on following until the newest messages it asked for are in
			follow(true)
			jumpToBottom(viewport, focus)
			sync()
		},
		jumpToUnread: () => {
			const node = unreadNode()
			if (node === null) {
				return
			}
			const offset = node.getBoundingClientRect().top - viewport.getBoundingClientRect().top
			// a little room above the line, so it reads as the start of what's new
			viewport.scrollTop += offset - 8
			previousTop = viewport.scrollTop
			follow(viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= bottomTolerance)
			viewport.focus({ preventScroll: true })
			sync()
		},
		setUnread: (next: string | undefined) => {
			unread = next
			openAtRow()
			measureUnread()
		},
		setOpenAt: (next: string | undefined) => {
			// named no longer, it moves nobody; and a view not shown yet (a thread covers it on a phone)
			// still opens there once it is
			if (next === undefined || next === openedAt) {
				return
			}
			openAt = next
			opening = true
			openAtRow()
		},
		setUnfinished: (next: boolean) => {
			unfinished = next
			// all of it is here and its reader has gone nowhere: it is followed, as one opened so is
			if (next || opening) {
				follow(!next)
			}
			moved()
		},
		dispose,
	}
}

/** What a change in the view's asks means it should do. */
interface Asks {
	readonly jump: number
	readonly toUnread: number
	readonly latest?: string | undefined
}

/**
 * Where a change in what the view is given sends it: back to the unread line when that was asked
 * for; to the bottom when the reader asked for the newest ("asked", which also takes focus there)
 * or sent something of their own ("sent": `latest` moved, from one send to the next or from none
 * to the first); otherwise nowhere.
 */
export const movedBy = (previous: Asks, next: Asks): "unread" | "asked" | "sent" | null =>
	next.toUnread !== previous.toUnread
		? "unread"
		: next.jump !== previous.jump
			? "asked"
			: next.latest !== previous.latest
				? "sent"
				: null

/** Watches the scroller: what it reports, and where a change in what it is given sends it. */
export const ObserveViewport = Mount.makeStream(
	"ConversationViewport.Observe",
	{
		args: {
			jump: Schema.Number,
			toUnread: Schema.Number,
			latest: Schema.optional(Schema.String),
			unread: Schema.optional(Schema.String),
			openAt: Schema.optional(Schema.String),
			unfinished: Schema.Boolean,
		},
	},
	(viewport: HTMLElement, initial, changes) =>
		Stream.callback<typeof Message.Type>(
			Effect.fnUntraced(function* (queue) {
				const observer = yield* Effect.acquireRelease(
					Effect.sync(() =>
						observeViewport(viewport, {
							unread: initial.unread,
							openAt: initial.openAt,
							unfinished: initial.unfinished,
							report: (message) => Queue.offerUnsafe(queue, message),
						}),
					),
					(observer) => Effect.sync(observer.dispose),
				)
				let last = initial
				yield* Stream.runForEach(changes, (next) =>
					Effect.sync(() => {
						const previous = last
						last = next
						if (next.unfinished !== previous.unfinished) {
							observer.setUnfinished(next.unfinished)
						}
						if (next.openAt !== previous.openAt) {
							observer.setOpenAt(next.openAt)
						}
						if (next.unread !== previous.unread) {
							observer.setUnread(next.unread)
						}
						const go = movedBy(previous, next)
						if (go === "unread") {
							return observer.jumpToUnread()
						}
						if (go !== null) {
							observer.jump(go === "asked")
						}
					}),
				).pipe(Effect.forkScoped)
			}),
		),
)

const ArrowIcon = <M>(h: Html.H<M>, up: boolean) =>
	h.svg
		.attrs({
			viewBox: "0 0 16 16",
			width: "14",
			height: "14",
			fill: "none",
			"aria-hidden": "true",
			...sx(styles.icon),
		})
		.children(
			h.path.attrs({
				d: up ? "M8 13V3M3.5 7.5 8 3l4.5 4.5" : "M8 3v10M3.5 8.5 8 13l4.5-4.5",
				stroke: "currentColor",
				"stroke-width": "1.6",
				"stroke-linecap": "round",
				"stroke-linejoin": "round",
			}),
		)

/** A bounded conversation region that follows new content until the reader scrolls back.
 * Place a chronological transcript in the content slot and the composer outside the viewport.
 * Set maxHeight in CSS pixels or let a constrained parent size the viewport.
 */
export const ConversationViewport = Html.component({
	name: "ConversationViewport",
	props: Schema.Struct({
		/** the region's accessible name: "Conversation with the agent" */
		label: Schema.String,
		/** the tallest the viewport grows, in CSS pixels; without it, a constrained parent sizes it */
		maxHeight: Schema.optional(Schema.Number),
		/**
		 * The id of the reader's own newest message. When it changes (they sent something), the view
		 * jumps to the bottom and follows again, even if they had scrolled back.
		 */
		latest: Schema.optional(Schema.String),
		/** the element id of the unread line: the view opens there, and a pill leads back to it */
		unread: Schema.optional(Schema.String),
		/** the pill's words while the unread line is above the view: "3 new messages" */
		unreadLabel: Schema.optional(Schema.String),
		/** the element id of the row the view opens at, before the unread line; a new one is gone to */
		openAt: Schema.optional(Schema.String),
		/** the messages after the last one here are not loaded: there is nothing to follow yet */
		unfinished: Schema.optional(Schema.Boolean),
		/** no message is here yet, only what stands in for them: there is no latest to jump to */
		loading: Schema.optional(Schema.Boolean),
		/** a chat's: it fills its parent, and a few messages rest at the bottom, by the composer */
		bottom: Schema.optional(Schema.Boolean),
		/** it fills its parent, and a few messages rest at the top: a thread under the message it is about */
		fill: Schema.optional(Schema.Boolean),
	}),
	model: Schema.Struct({
		following: Schema.Boolean,
		jump: Schema.Number,
		toUnread: Schema.Number,
		unreadAbove: Schema.Boolean,
	}),
	message: Message,
	events: ConversationViewportEvents,
	slots: ["content"],
	restore: false,
}).make({
	init: ($) => ({
		following: $.props.unfinished !== true,
		jump: 0,
		toUnread: 0,
		unreadAbove: false,
	}),
	update: {
		FollowingChanged: ($, { following }) =>
			$.evolve({ following }).emit(ConversationViewportEvents.Following({ following })),
		UnreadAboveChanged: ($, { above }) => $.evolve({ unreadAbove: above }),
		ReachedTop: ($) => $.emit(ConversationViewportEvents.ReachedStart()),
		ReachedBottom: ($) => $.emit(ConversationViewportEvents.ReachedEnd()),
		ClickedJump: ($) => {
			const jumped = $.evolve({ jump: (jump) => jump + 1 })
			return $.props.unfinished === true
				? jumped.emit(ConversationViewportEvents.AskedLatest())
				: jumped
		},
		ClickedJumpToUnread: ($) => $.evolve({ toUnread: (n) => n + 1 }),
		KeptLetter: ($) => $.model,
	},
	view: (h, model) => {
		const { label, maxHeight, unread, unreadLabel } = h.props
		const bottom = h.props.bottom === true
		return h.div.attrs(sx(styles.root, (bottom || h.props.fill === true) && styles.fill)).children(
			h.div
				.key("viewport")
				.attrs({
					role: "region",
					"aria-label": label,
					tabindex: "0",
					...sx(
						styles.viewport,
						maxHeight !== undefined && styles.limit(maxHeight),
						bottom && styles.toEnd,
					),
				})
				// a click in the messages gives the scroller focus; a letter typed next runs no page key
				.on("keydown", lettersStay(Message.KeptLetter()), { preventDefault: true })
				.onMount(
					ObserveViewport({
						jump: model.jump,
						toUnread: model.toUnread,
						latest: h.props.latest,
						unread,
						openAt: h.props.openAt,
						unfinished: h.props.unfinished === true,
					}),
				)
				.children(h.div.attrs(sx(styles.content, bottom && styles.end)).children(h.slots.content)),
			unread !== undefined &&
				model.unreadAbove &&
				h.div
					.key("unread")
					.attrs(sx(styles.actions, styles.top))
					.children(
						h.button
							.attrs({ type: "button", ...sx(styles.unread) })
							.on("click", Message.ClickedJumpToUnread())
							.children(ArrowIcon(h, true), unreadLabel ?? "Jump to unread"),
					),
			h.props.loading !== true &&
				(!model.following || h.props.unfinished === true) &&
				h.div
					.key("actions")
					.attrs(sx(styles.actions))
					.children(
						Button(h, { style: styles.jump })
							.on("click", Message.ClickedJump())
							.children(ArrowIcon(h, false), "Jump to latest"),
					),
		)
	},
})
