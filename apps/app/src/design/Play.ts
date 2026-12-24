import * as stylex from "@stylexjs/stylex"
import { DRAWN_RULES, DRAWN_WORDS } from "@kira/board/LookDocument"
import { Effect, Queue, Schema, Stream } from "effect"
import { Component, Mount } from "effect/ui"
import type { Html } from "effect/ui/html"
import { faceRules, facesHere } from "../PageFaces.ts"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { Button, ButtonLink } from "../ui/uicontext/components/Button.ts"
import { Kbd } from "../ui/uicontext/components/Kbd.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { isHtml } from "./LieOf.ts"
import { patched } from "./Patched.ts"
import { elementsOf, linkAt } from "./Present.ts"
import type { Box } from "./StageTypes.ts"

// Play: one frame of the canvas used where it stands, its states, links and controls live, while
// everything round it waits. Its page lies over the frame drawn by the stage, on the same plane, so
// the camera carries and scales the two alike.

/** Below this the page is a phone's: its tools are at the foot, and the bar above them. */
const NARROW = "@media (max-width: 639px)"

/** How far the played page reaches past its frame on each side, for its shadow and what grows out of it. */
const BLEED = 64

const styles = stylex.create({
	page: {
		position: "absolute",
		insetBlockStart: -BLEED,
		insetInlineStart: -BLEED,
		// the app's own rule for a frame element keeps it inside what holds it
		maxWidth: "none",
		borderWidth: 0,
		visibility: "visible",
		outline: "none",
	},
	alone: { flex: 1, width: "100%", borderWidth: 0 },
	bar: {
		position: "absolute",
		insetBlockEnd: { default: 12, [NARROW]: 72 },
		insetInlineStart: 12,
		maxWidth: { default: "calc(100% - 220px)", [NARROW]: "calc(100% - 24px)" },
		display: "flex",
		alignItems: "center",
		gap: 4,
		paddingBlock: 4,
		paddingInlineStart: 10,
		paddingInlineEnd: 4,
		borderRadius: 8,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.panel,
		fontSize: font.base,
		color: color.muted,
	},
	// a phone has no keys to name
	key: { display: { default: null, [NARROW]: "none" } },
	name: {
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		marginInlineEnd: 4,
	},
})

/** Over the canvas: room for the frame to reach into, on no ground, so the canvas shows through round it. */
const OVER_CANVAS = `html{overflow:hidden}body{background:transparent;padding:${BLEED}px}`

/** A frame as the page it is played in, with what is round it said by `ground`. It runs no script. */
const playedPage = (html: string, faces: string, ground: string) =>
	`<!doctype html><html><head><meta charset="utf-8"><style>` +
	// the scheme of the page it lies in: another one would be drawn on a ground of its own
	`:root{color-scheme:light dark}html,body{margin:0}` +
	`body{display:flex;align-items:flex-start;${DRAWN_WORDS}}body>*{flex-shrink:0}${ground}` +
	`${DRAWN_RULES}[data-link]{cursor:pointer}</style><style id="faces">${faces}</style></head><body>${html}</body></html>`

/** What is heard from a frame being played. */
export type Played =
	| { readonly _tag: "Placed"; readonly box: Box }
	| { readonly _tag: "Followed"; readonly frame: string }
	| { readonly _tag: "Ended" }

const mayScroll = (overflow: string) => overflow === "auto" || overflow === "scroll"
/** Whether a wheel turned over these elements scrolls one of them. */
const scrolls = (elements: ReadonlyArray<Element>) =>
	elements.some((element) => {
		const { overflowX, overflowY } = getComputedStyle(element)
		return (
			(mayScroll(overflowY) && element.scrollHeight > element.clientHeight) ||
			(mayScroll(overflowX) && element.scrollWidth > element.clientWidth)
		)
	})

/**
 * Plays the frame: its page is written once, and a change to the design is patched into it, so what
 * was typed, scrolled and focused stays. The page runs no script, so its clicks, Escape and the
 * wheel are heard here.
 */
const PlayInside = Mount.makeStream(
	"Play.PlayInside",
	{
		args: {
			html: Schema.String,
			faces: Schema.String,
			/** the rules of what is round the frame, in a page of its own; null over the canvas */
			ground: Schema.NullOr(Schema.String),
		},
	},
	(node: HTMLIFrameElement, first, changes) =>
		Stream.callback<Played>((queue) => {
			let drawn = first
			let inside: Document | null = null
			const say = (heard: Played) => Queue.offerUnsafe(queue, heard)
			const onClick = (event: MouseEvent) => {
				const frame = linkAt(elementsOf(event))
				if (frame !== undefined) {
					event.preventDefault()
					say({ _tag: "Followed", frame })
				}
			}
			// a press beside the frame, in the room its page has round it
			const onDown = (event: PointerEvent) => {
				if (!elementsOf(event).some((element) => element.hasAttribute("data-layer"))) {
					say({ _tag: "Ended" })
				}
			}
			const onKey = (event: KeyboardEvent) => {
				if (event.key === "Escape") {
					event.preventDefault()
					say({ _tag: "Ended" })
				}
			}
			// what the frame does not scroll moves and zooms the canvas, as beside the frame
			const onWheel = (event: WheelEvent) => {
				if (!event.ctrlKey && !event.metaKey && scrolls(elementsOf(event))) {
					return
				}
				event.preventDefault()
				const box = node.getBoundingClientRect()
				const scale = box.width / Math.max(1, node.clientWidth)
				node.dispatchEvent(
					new WheelEvent("wheel", {
						bubbles: true,
						cancelable: true,
						clientX: box.left + event.clientX * scale,
						clientY: box.top + event.clientY * scale,
						deltaX: event.deltaX,
						deltaY: event.deltaY,
						deltaMode: event.deltaMode,
						ctrlKey: event.ctrlKey,
						metaKey: event.metaKey,
					}),
				)
			}
			const draw = () => {
				const faces = inside?.getElementById("faces")
				if (inside === null || faces === null || faces === undefined) {
					return
				}
				const rules = `${drawn.faces}${faceRules(facesHere())}`
				if (faces.textContent !== rules) {
					faces.textContent = rules
				}
				const wanted = inside.createElement("template")
				wanted.innerHTML = drawn.html
				patched(inside.body, wanted.content)
			}
			const onLoad = () => {
				inside = node.contentDocument
				if (inside?.getElementById("faces") === null) {
					// the empty page a frame element starts on
					return
				}
				inside?.addEventListener("pointerdown", onDown)
				inside?.addEventListener("click", onClick)
				inside?.addEventListener("keydown", onKey)
				inside?.addEventListener("wheel", onWheel, { passive: false })
				draw()
				node.focus({ preventScroll: true })
			}
			// a frame placed on the canvas gives its element no size of its own: it is the frame's
			const frame = node.parentElement?.querySelector(":scope > [data-kind][data-layer]") ?? null
			const cover = () => {
				if (frame !== null && isHtml(frame)) {
					node.style.width = `${frame.offsetWidth + 2 * BLEED}px`
					node.style.height = `${frame.offsetHeight + 2 * BLEED}px`
				}
			}
			const sizes = new ResizeObserver(cover)
			const listen = Effect.acquireRelease(
				Effect.sync(() => {
					node.addEventListener("load", onLoad)
					node.srcdoc = playedPage(first.html, first.faces, first.ground ?? OVER_CANVAS)
					if (frame !== null) {
						sizes.observe(frame)
					}
					cover()
					const stage = node.closest("[role=application]")?.getBoundingClientRect()
					const { left, top, width, height } = node.getBoundingClientRect()
					const bleed = (BLEED * width) / Math.max(1, node.clientWidth)
					say({
						_tag: "Placed",
						box: {
							x: left + bleed - (stage?.left ?? 0),
							y: top + bleed - (stage?.top ?? 0),
							width: width - 2 * bleed,
							height: height - 2 * bleed,
						},
					})
				}),
				() =>
					Effect.sync(() => {
						sizes.disconnect()
						node.removeEventListener("load", onLoad)
					}),
			)
			return listen.pipe(
				Effect.andThen(
					Stream.runForEach(changes, (next) =>
						Effect.sync(() => {
							drawn = next
							draw()
						}),
					),
				),
				Effect.andThen(Effect.never),
			)
		}),
)

/** The page a frame is played in, laid over the frame drawn, which is the element it is put in. */
export const PlayedFrame = <M>(
	h: Html.H<M>,
	options: {
		readonly frame: string
		readonly label: string
		readonly html: string
		readonly faces: string
		readonly heard: (played: Played) => M
	},
) =>
	h.iframe
		.key(`play:${options.frame}`)
		.attrs({
			title: `Playing ${options.label}`,
			sandbox: "allow-same-origin",
			...sx(styles.page),
		})
		.onMount(
			PlayInside({ html: options.html, faces: options.faces, ground: null }).pipe(
				Mount.map(options.heard),
			),
		)

/** A frame played in a browser tab of its own: the whole of it, at its own size, on its page's ground. */
export const PlayedAlone = <M>(
	h: Html.H<M>,
	options: {
		readonly frame: string
		readonly label: string
		readonly html: string
		readonly faces: string
		readonly ground: string
		readonly followed: (frame: string) => M
	},
) =>
	h.iframe
		.key(`play:${options.frame}`)
		.attrs({ title: options.label, sandbox: "allow-same-origin", ...sx(styles.alone) })
		.onMount(
			PlayInside({
				html: options.html,
				faces: options.faces,
				ground: `body{justify-content:safe center;min-height:100vh}${options.ground}`,
			}).pipe(
				Mount.map((heard) =>
					heard._tag === "Followed" ? options.followed(heard.frame) : Component.noop,
				),
			),
		)

const Left = Mount.make("Play.Left", {}, () => Effect.void)

/** Said once a frame being played is no longer on the page shown: it ends. */
export const PlayLeft = <M>(h: Html.H<M>, ended: M) =>
	h.span
		.key("play-left")
		.attrs({ hidden: "" })
		.onMount(Left().pipe(Mount.map(() => ended)))

/** What is played, and the ways out of it. */
export const PlayBar = <M>(
	h: Html.H<M>,
	options: {
		readonly label: string
		/** a link was followed: Back goes to the frame it was on */
		readonly back: boolean
		/** the frame in a tab of its own */
		readonly href: string
		readonly to: { readonly back: M; readonly ended: M }
	},
) =>
	h.div
		.key("play-bar")
		.attrs({ role: "group", "aria-label": "Playing", ...sx(styles.bar) })
		.children(
			h.span.attrs({ role: "status", ...sx(styles.name) }).children(`Playing ${options.label}`),
			options.back &&
				Button(h, { size: "sm", emphasis: "ghost" }).on("click", options.to.back).children("Back"),
			ButtonLink(h, options.href, { size: "sm", emphasis: "ghost" })
				.attrs({ target: "_blank", rel: "noopener" })
				.children("Open in a new tab"),
			Button(h, { size: "sm", emphasis: "ghost" })
				.on("click", options.to.ended)
				.children("Stop", Kbd(h, "Esc", { size: "sm", style: styles.key })),
		)
