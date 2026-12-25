import { modeName } from "./TokensFor.ts"
import { widthChosen, widthOptions } from "./InspectorWidths.ts"
import * as stylex from "@stylexjs/stylex"
import { scheme } from "../ui/uicontext/components/themes.stylex.ts"
import type { PresentationChoices, Trial } from "./PresentChoices.ts"
import { Select } from "../ui/uicontext/components/FormControls.ts"
import { Effect, Queue, Stream, Schema } from "effect"
import { Mount } from "effect/ui"
import { Dialog } from "effect/ui/kit"
import type { Html } from "effect/ui/html"
import { Button } from "../ui/uicontext/components/Button.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { faceRules, facesHere } from "../PageFaces.ts"
import { colorValues } from "../ui/uicontext/components/tokenValues.ts"
import { DRAWN_RULES, DRAWN_WORDS } from "@kira/board/LookDocument"

// Present: a page's top frames over the whole window, one at a time.

const NARROW = "@media (max-width: 639px)"

const styles = stylex.create({
	// the presentation covers the whole window, its bar above the frame shown
	present: {
		position: "fixed",
		inset: 0,
		zIndex: 50,
		display: "flex",
		flexDirection: "column",
		backgroundColor: "#0b0b0c",
		outline: "none",
	},
	bar: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		justifyContent: "flex-end",
		gap: 8,
		paddingBlock: 8,
		paddingInline: 16,
		color: "#e4e4e7",
		fontSize: 13,
		borderBottom: "1px solid rgb(255 255 255 / 0.08)",
	},
	/** on a phone the choices leave it no room, so it stands over them, with Done beside it */
	name: {
		order: -2,
		flexGrow: 1,
		flexBasis: { default: 0, [NARROW]: "calc(100% - 80px)" },
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	done: { order: { default: 0, [NARROW]: -1 } },
	picker: { width: "auto", maxWidth: "38vw", minWidth: 0 },
	frame: { flex: 1, width: "100%", borderWidth: 0 },
})

/** The page a frame is presented from: its own color, and the file's tokens that color may name. */
interface PresentedPage {
	readonly background?: string | undefined
	readonly tokens?: ReadonlyArray<{ readonly name: string; readonly value: string }> | undefined
}

/** The rules of what a frame's page is drawn on: its page's own color, else the canvas's ground in the app's scheme. */
export const groundRules = (page: PresentedPage = {}) => {
	const own = page.background ?? ""
	const tokens = own === "" ? [] : (page.tokens ?? [])
	return (
		// a color that names a token needs the file's tokens, defined here for it
		(tokens.length === 0
			? ""
			: `:root{${tokens.map((token) => `--${token.name}:${token.value}`).join(";")}}`) +
		`body{background:${own === "" ? colorValues.app.light : own};}` +
		(own === ""
			? `@media (prefers-color-scheme:dark){body{background:${colorValues.app.dark}}}`
			: "")
	)
}

/**
 * A frame as a page of its own, to present: the engine's HTML of it, defining the file's
 * tokens, on the page's own color or else the canvas's own ground in the app's scheme (the scheme the frame
 * element is drawn in), with the rules that load the fonts the file carries (`faces`, as
 * the engine writes them). Shown in a frame that may load this file's pictures and fonts but
 * runs no script, so what is drawn is only ever looked at.
 */
export const presented = (html: string, faces = "", page: PresentedPage = {}) =>
	`<!doctype html><html><head><meta charset="utf-8"><style>${groundRules(page)}` +
	`html,body{margin:0}body{display:flex;justify-content:safe center;` +
	`align-items:flex-start;padding:40px 16px;min-height:100vh;` +
	// words with no font of their own read as they do on the canvas
	`${DRAWN_WORDS}}` +
	// a frame wider than the screen keeps its width and is scrolled across, not squeezed out of its layout
	`body>*{flex-shrink:0}` +
	`${DRAWN_RULES}[data-link],[data-try]{cursor:pointer}[data-try]{outline:2px solid #818cf8;outline-offset:3px}${faces}` +
	`</style></head><body>${html}</body></html>`

/** What the presented page leaves round its frame: its padding, `40px 16px`, in both. */
const PAGE_ENDS = 80
const PAGE_SIDES = 32
/** The id of the rule that scales the frame in the presented page. */
const SCALE_RULE = "present-scale"

/** The most a frame is raised to fill the window. */
const MOST_RAISED = 4

/**
 * The scale a frame of `frame`'s size is shown at in a window with `room` for it: one that fits is
 * raised until a side meets the window, one wider than it comes down to its width, and one taller
 * than it, but not wider, stays as drawn and is scrolled down.
 */
export const presentScale = (
	frame: { readonly w: number; readonly h: number },
	room: { readonly w: number; readonly h: number },
) => {
	if (frame.w <= 0 || frame.h <= 0 || room.w <= 0 || room.h <= 0) {
		return 1
	}
	const across = room.w / frame.w
	const fits = frame.w <= room.w && frame.h <= room.h
	return fits ? Math.min(MOST_RAISED, across, room.h / frame.h) : Math.min(1, across)
}

/** What a press on the frame, where nothing links, is heard as: a step on. */
const PRESSED_FRAME = "Click"

/** What a person did inside the frame shown: pressed a linked layer, or a key. */
export type Inside =
	| { readonly _tag: "Toggle" }
	| { readonly _tag: "Followed"; readonly frame: string }
	| { readonly _tag: "Pressed"; readonly key: string }

/** What a person types in, ticks or picks from. */
const CONTROLS: ReadonlySet<string | undefined> = new Set(["input", "textarea", "select", "option"])
const isControl = (element: { readonly localName?: string }) => CONTROLS.has(element.localName)

/**
 * The innermost layer with a link among those at a point, top first: the frame it goes to. A control
 * takes its own presses, so what it is in goes nowhere by one.
 */
export const linkAt = (
	under: ReadonlyArray<{
		readonly localName?: string
		readonly getAttribute: (name: string) => string | null
	}>,
): string | undefined => {
	for (const element of under) {
		const link = element.getAttribute("data-link")
		if (link !== null && link !== "") {
			return link
		}
		if (isControl(element)) {
			return undefined
		}
	}
	return undefined
}

/** The elements an event passed, the innermost first. */
export const elementsOf = (event: Event): ReadonlyArray<Element> =>
	event.composedPath().filter((each): each is Element => "getAttribute" in each)

const isButton = (element: { readonly localName?: string }) => element.localName === "button"

/** Whether a key pressed in these is theirs, and not the presentation's: Escape never is. */
export const takesKey = (
	inside: ReadonlyArray<{ readonly localName?: string }>,
	key: string,
): boolean =>
	key !== "Escape" &&
	(inside.some(isControl) || ((key === " " || key === "Enter") && inside.some(isButton)))

/**
 * The frame shown runs no script, so the presentation listens in it: a click on a linked layer
 * goes where it links, and a key pressed there is heard as if pressed on the presentation, so
 * Escape still works once the frame has been clicked. Heard again each time the frame loads.
 */
const ListenInside = Mount.makeStream(
	"Present.ListenInside",
	{ args: { instance: Schema.String, label: Schema.String } },
	(node: HTMLIFrameElement, { instance, label }) =>
		Stream.callback<Inside>((queue) => {
			let control: Element | undefined
			const onKey = (event: KeyboardEvent) => {
				if (control && event.target === control && (event.key === " " || event.key === "Enter")) {
					event.preventDefault()
					if (!event.repeat) {
						Queue.offerUnsafe(queue, { _tag: "Toggle" })
					}
					return
				}
				if (takesKey(elementsOf(event), event.key)) {
					return
				}
				Queue.offerUnsafe(queue, { _tag: "Pressed", key: event.key })
			}
			return Effect.acquireRelease(
				Effect.sync(() => {
					let inside: Document | null = null
					const onClick = (event: MouseEvent) => {
						const inControl = elementsOf(event).some(isControl)
						// a button pressed with a key is clicked at no point: what was pressed is what counts, as
						// it is of a select, whose list is drawn over what is beside it
						const under =
							event.detail === 0 || inControl
								? elementsOf(event)
								: (inside?.elementsFromPoint(event.clientX, event.clientY) ?? [])
						const frame = linkAt(under)
						if (frame !== undefined) {
							event.preventDefault()
							Queue.offerUnsafe(queue, { _tag: "Followed", frame })
						} else if (inControl) {
							return
						} else if (control && control.contains(under[0] ?? null)) {
							event.preventDefault()
							Queue.offerUnsafe(queue, { _tag: "Toggle" })
						} else if (!elementsOf(event).some(isButton)) {
							Queue.offerUnsafe(queue, { _tag: "Pressed", key: PRESSED_FRAME })
						}
					}
					/** The frame at the scale `presentScale` gives it for the room the window leaves, kept as the window is resized. */
					const fit = () => {
						const shown = inside?.querySelector("[data-layer]")
						if (inside === null || shown === null || shown === undefined) {
							return
						}
						// the scale is a rule of the frame's page, so it is measured from the frame as drawn
						const rule = inside.getElementById(SCALE_RULE) ?? inside.createElement("style")
						rule.id = SCALE_RULE
						rule.textContent = ""
						inside.head.append(rule)
						const size = shown.getBoundingClientRect()
						const scale = presentScale(
							{ w: size.width, h: size.height },
							{ w: node.clientWidth - PAGE_SIDES, h: node.clientHeight - PAGE_ENDS },
						)
						rule.textContent = scale === 1 ? "" : `body>*{zoom:${scale}}`
					}
					const listen = () => {
						inside?.removeEventListener("click", onClick)
						inside?.removeEventListener("keydown", onKey)
						inside = node.contentDocument
						// the app's own fonts, which the frame's page knows nothing of
						if (inside !== null) {
							const rules = inside.createElement("style")
							rules.textContent = faceRules(facesHere())
							inside.head.append(rules)
						}
						inside?.addEventListener("click", onClick)
						inside?.addEventListener("keydown", onKey)
						fit()
						// the frame a press or a link stepped to is a new one: the keys go on to it
						control =
							instance === ""
								? undefined
								: Array.from(inside?.querySelectorAll<HTMLElement>("[data-layer]") ?? []).find(
										(element) => element.getAttribute("data-layer") === instance,
									)
						if (control) {
							control.setAttribute("role", "button")
							control.setAttribute("tabindex", "0")
							control.setAttribute("aria-label", label)
							control.setAttribute("data-try", "")
						}
						node.focus({ preventScroll: true })
						inside?.querySelector<HTMLElement>("[data-try]")?.focus({ preventScroll: true })
					}
					node.addEventListener("load", listen)
					window.addEventListener("resize", fit)
					listen()
					return () => {
						node.removeEventListener("load", listen)
						window.removeEventListener("resize", fit)
						inside?.removeEventListener("click", onClick)
						inside?.removeEventListener("keydown", onKey)
					}
				}),
				(stop) => Effect.sync(stop),
			).pipe(Effect.andThen(Effect.never))
		}),
)

/** The frame shown after stepping by `by` from `at`, among the `count` there are: on from the last is the first, and back from the first stays. */
export const stepped = (at: number, by: number, count: number) =>
	by > 0 && at >= count - 1 ? 0 : Math.min(count - 1, Math.max(0, at + by))

/** Where a key takes the presentation: another frame, null when it ends, undefined when the key does nothing. */
export const presentKey = (at: number, key: string, count: number): number | null | undefined => {
	if (key === "Escape") {
		return null
	}
	const by =
		key === PRESSED_FRAME ||
		key === "ArrowRight" ||
		key === "ArrowDown" ||
		key === " " ||
		key === "PageDown"
			? 1
			: key === "ArrowLeft" || key === "ArrowUp" || key === "PageUp"
				? -1
				: 0
	return by === 0 ? undefined : stepped(at, by, count)
}

/** The choice a width shown is: one of the design's, or a screen's. */
const shownWidth = (
	width: number | undefined,
	widths: ReadonlyArray<readonly [width: string, pixels: number]>,
): string => {
	const named = widths.find(([, pixels]) => pixels === width)
	return width === undefined ? "" : named === undefined ? String(width) : `from:${named[0]}`
}

const ClearTrial = Mount.make("Present.ClearTrial", {}, () => Effect.void)
/** The presentation: a bar naming the frame and where it is among them, over the frame drawn. */
export const Present = <M>(
	h: Html.H<M>,
	options: {
		/** the design's title, which names the dialog */
		readonly choices: PresentationChoices
		readonly expired: boolean
		/** the design's modes, when its tokens have any, and the one the frame is shown in */
		readonly modes: ReadonlyArray<string>
		readonly mode?: string | undefined
		/** the design's widths, and how wide the frame is shown in place of its own */
		readonly widths: ReadonlyArray<readonly [width: string, pixels: number]>
		readonly width?: number | undefined
		readonly title: string
		readonly frame: { readonly id: string; readonly label: string }
		/** the frame's place among the page's top frames, from 0; null for one a link went to */
		readonly at: number | null
		readonly count: number
		/** the frame's HTML, with the file's tokens defined */
		readonly html: string
		/** the rules that load the file's fonts */
		readonly faces: string
		/** the page it is on: its own color behind the frame, as the stage draws it */
		readonly page?: PresentedPage
		readonly to: {
			readonly tried: (trial?: Trial) => M
			readonly moded: (mode?: string) => M
			readonly wide: (width?: number) => M
			readonly closed: () => M
			readonly pressed: (key: string) => M
			/** a linked layer was pressed: the frame it goes to */
			readonly followed: (frame: string) => M
		}
	},
) => {
	const { active, selected, choices, option } = options.choices
	const toggle = () =>
		options.to.tried(active && { ...active, value: active.other, other: active.value })
	const label = choices[selected]?.label ?? ""
	return Dialog(h, {
		key: "present",
		props: { open: true },
		onEmit: {
			RequestedOpen: () => undefined,
			RequestedClose: () => undefined,
			Settled: () => undefined,
		},
		view: (dialog) =>
			dialog.portal(h.div)?.children(
				dialog
					.popup(h.div)
					.attrs({
						"aria-label": `Presenting ${options.title}`,
						...sx(styles.present),
					})
					.on("keydown", ({ key, editable }) =>
						(editable && key !== "Escape") || key === " " ? undefined : options.to.pressed(key),
					)
					.children(
						// SEEN in a light theme: the bar's buttons took the light theme's dark words onto its
						// dark ground and could not be read. The bar is dark whatever the theme; the frame below
						// keeps the app's scheme, which picks the ground a page with no color is drawn on
						h.div.attrs(sx(scheme.dark, styles.bar)).children(
							h.span.attrs(sx(styles.name)).children(options.frame.label),
							options.expired &&
								h.span
									.attrs({ hidden: "" })
									.onMount(ClearTrial().pipe(Mount.map(() => options.to.tried()))),
							choices.length > 0 &&
								Select(h, { style: styles.picker })
									.attrs({ "aria-label": "Try choices" })
									.on("change", ({ value }) => options.to.tried(choices[Number(value)]?.trial))
									.children(
										h.option
											.attrs({ value: "-1", selected: active ? undefined : "" })
											.children(active ? "Reset preview" : "Try choices"),
										choices.map((item, i) =>
											h.option
												.key(String(i))
												.attrs({ value: String(i), selected: selected === i ? "" : undefined })
												.children(`${i + 1}. ${item.label}`),
										),
									),
							options.modes.length > 0 &&
								Select(h, { style: styles.picker })
									.key(`mode:${options.mode ?? ""}`)
									.attrs({ "aria-label": "Mode" })
									.on("change", ({ value }) => options.to.moded(value === "" ? undefined : value))
									.children(
										[
											["", "Its own mode"] as const,
											...options.modes.map((mode) => [mode, modeName(mode)] as const),
										].map(([value, name]) =>
											h.option
												.key(value)
												.attrs({ value, selected: value === (options.mode ?? "") ? "" : undefined })
												.children(name),
										),
									),
							Select(h, { style: styles.picker })
								.key(`width:${options.width ?? ""}`)
								.attrs({ "aria-label": "Width" })
								.on("change", ({ value }) =>
									options.to.wide(widthChosen(value, options.widths)?.width),
								)
								.children(
									widthOptions(h, {
										own: "Its own width",
										offered: options.widths,
										shown: shownWidth(options.width, options.widths),
									}),
								),
							active &&
								Button(h, { size: "sm", emphasis: "ghost" })
									.attrs({ "aria-label": `Toggle ${label} · ${option}` })
									.on("click", toggle())
									.children(option ?? active.value),
							options.at === null
								? Button(h, { size: "sm", emphasis: "ghost" })
										.on("click", options.to.pressed("Escape"))
										.children("Back")
								: h.span.children(`${options.at + 1} / ${options.count}`),
							Button(h, { size: "sm", emphasis: "ghost" })
								.attrs({
									"aria-label": "Previous frame",
									disabled: options.at === 0 ? "" : undefined,
								})
								.on("click", options.to.pressed("ArrowLeft"))
								.children("←"),
							Button(h, { size: "sm", emphasis: "ghost" })
								.attrs({
									"aria-label": "Next frame",
									disabled: options.count < 2 ? "" : undefined,
								})
								.on("click", options.to.pressed("ArrowRight"))
								.children("→"),
							Button(h, { size: "sm", emphasis: "ghost", style: styles.done })
								.on("click", options.to.closed())
								.children("Done"),
						),
						h.iframe
							.key(
								JSON.stringify([
									options.frame.id,
									active,
									label,
									option,
									options.mode,
									options.width,
								]),
							)
							.attrs({
								title: options.frame.label,
								sandbox: "allow-same-origin",
								srcdoc: presented(options.html, options.faces, options.page),
								...sx(styles.frame),
							})
							.onMount(
								ListenInside({
									instance: active?.instance ?? "",
									label: `${label} · ${option ?? ""}`,
								}).pipe(
									Mount.map((inside: Inside) =>
										inside._tag === "Toggle"
											? toggle()
											: inside._tag === "Followed"
												? options.to.followed(inside.frame)
												: options.to.pressed(inside.key),
									),
								),
							),
					),
			) ?? h.span.attrs({ hidden: "" }),
	})
}
