import { BrowserStands, PAGE, readStands, TEXT_MOST, writeFromViewer } from "@kira/wire/BrowserView"
import type { BrowserInput, FromViewer } from "@kira/wire/BrowserView"
import { Data, Effect, Option, Queue, Schema, Stream } from "effect"
import { Mount, Renderer, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AppCommand } from "./AppCommand.ts"
import { waitToRetry } from "./RetryWait.ts"
import { waitBefore } from "./TerminalLine.ts"

// The browser an agent drives on its person's machine, drawn on a canvas: its line to kira for as long
// as the canvas is there, and what its person does on it while they have the browser. What they type
// goes from the event to the line and nowhere else on the page.

/** What a page hears of the browser it shows. */
export const BrowserSaid = UiSchema.TaggedEnum({
	Stood: { stands: BrowserStands },
	/** the line broke, or could not be made: it is dialed again */
	Lost: {},
})
export type BrowserSaid = typeof BrowserSaid.Type

const isBuffer = Schema.is(Schema.instanceOf(ArrayBuffer))

/** The line of the canvas a browser is drawn on. */
const lines = new WeakMap<HTMLElement, (words: FromViewer) => void>()

type Held = Pick<KeyboardEvent, "altKey" | "ctrlKey" | "metaKey" | "shiftKey">

const modifiersOf = (event: Held): number =>
	(event.altKey ? 1 : 0) +
	(event.ctrlKey ? 2 : 0) +
	(event.metaKey ? 4 : 0) +
	(event.shiftKey ? 8 : 0)

const within = (value: number, most: number) => Math.min(most, Math.max(0, value))

/** Where on the page an event was, however large the canvas is drawn. */
export const placeOf = (
	{ clientX, clientY }: Pick<MouseEvent, "clientX" | "clientY">,
	box: Pick<DOMRect, "left" | "top" | "width" | "height">,
) => ({
	x: within(((clientX - box.left) / Math.max(1, box.width)) * PAGE.width, PAGE.width),
	y: within(((clientY - box.top) / Math.max(1, box.height)) * PAGE.height, PAGE.height),
})

const BUTTONS = ["left", "middle", "right"] as const

/** Those that move or delete, by the word or the line with Control or Command: here, one leaves the page. */
const EDITS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Backspace", "Delete"])

/** What was pasted, in pieces a message may carry, none of which cuts a letter in two. */
export const textsOf = (text: string): ReadonlyArray<string> => {
	const pieces: Array<string> = []
	for (let from = 0; from < text.length;) {
		const most = from + TEXT_MOST
		const cuts = most < text.length && /[\uD800-\uDBFF]/u.test(text.charAt(most - 1))
		const to = cuts ? most - 1 : most
		pieces.push(text.slice(from, to))
		from = to
	}
	return pieces
}

/** What a key does in the browser there; undefined for one that is this page's own browser's. */
export const keyIn = (
	event: Held & Pick<KeyboardEvent, "key" | "code" | "repeat" | "getModifierState">,
	down: boolean,
): BrowserInput | undefined => {
	const { key, code, repeat } = event
	const writes = key.length === 1
	// a letter made with Option or AltGr, which reads as a shortcut on some keyboards
	if (writes && (event.altKey || event.getModifierState("AltGraph"))) {
		return down ? { _tag: "Text", text: key } : undefined
	}
	// every other shortcut stays here, so Paste is heard as one
	const goes = EDITS.has(key) || key.toLowerCase() === "a"
	if ((event.ctrlKey || event.metaKey) && !goes) {
		return undefined
	}
	return key.length > 32 || code.length > 32
		? undefined
		: { _tag: "Key", down, key, code, modifiers: modifiersOf(event), repeat }
}

/** A picture the browser could not read: the next one is drawn in its place. */
class NotDrawn extends Data.TaggedError("NotDrawn") {}

const far = (value: number) => Math.min(10_000, Math.max(-10_000, value))

/** Hears what its person does on the canvas, until the signal: nothing goes anywhere while `has` is no. */
const hearing = (
	node: HTMLCanvasElement,
	has: () => boolean,
	say: (words: BrowserInput) => void,
	signal: AbortSignal,
) => {
	const at = (event: MouseEvent) => placeOf(event, node.getBoundingClientRect())
	// a mouse moves and rolls more often than a page is drawn: what gathered goes once a frame
	let moved: Extract<BrowserInput, { _tag: "Mouse" }> | undefined
	let rolled: Extract<BrowserInput, { _tag: "Wheel" }> | undefined
	let due = false
	const flush = () => {
		if (moved !== undefined) {
			say(moved)
		}
		if (rolled !== undefined) {
			say(rolled)
		}
		moved = undefined
		rolled = undefined
	}
	const gathered = () => {
		if (!due) {
			due = true
			requestAnimationFrame(() => {
				due = false
				if (has()) {
					flush()
				}
			})
		}
	}
	const press = (kind: "Pressed" | "Released") => (event: MouseEvent) => {
		const button = BUTTONS[event.button]
		if (!has() || button === undefined) {
			return
		}
		const place = at(event)
		if (kind === "Pressed") {
			// or the page's own selection would start; so the canvas is focused by hand
			event.preventDefault()
			node.focus({ preventScroll: true })
		}
		flush()
		say({
			_tag: "Mouse",
			kind,
			...place,
			button,
			buttons: event.buttons & 7,
			clicks: Math.min(3, Math.max(1, event.detail)),
			modifiers: modifiersOf(event),
		})
	}
	let pressed = false
	node.addEventListener(
		"mousedown",
		(event) => {
			pressed = has()
			press("Pressed")(event)
		},
		{ signal },
	)
	// let go of outside the canvas too, or the page there would go on dragging
	window.addEventListener(
		"mouseup",
		(event) => {
			if (pressed) {
				pressed = false
				press("Released")(event)
			}
		},
		{ signal },
	)
	node.addEventListener(
		"mousemove",
		(event) => {
			if (has()) {
				moved = {
					_tag: "Mouse",
					kind: "Moved",
					...at(event),
					button: (event.buttons & 1) === 1 ? "left" : "none",
					buttons: event.buttons & 7,
					clicks: 0,
					modifiers: modifiersOf(event),
				}
				gathered()
			}
		},
		{ signal },
	)
	node.addEventListener(
		"wheel",
		(event) => {
			if (!has()) {
				return
			}
			event.preventDefault()
			const step = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? PAGE.height : 1
			rolled = {
				_tag: "Wheel",
				...at(event),
				dx: far((rolled?.dx ?? 0) + event.deltaX * step),
				dy: far((rolled?.dy ?? 0) + event.deltaY * step),
				modifiers: modifiersOf(event),
			}
			gathered()
		},
		{ signal, passive: false },
	)
	node.addEventListener(
		"contextmenu",
		(event) => {
			if (has()) {
				event.preventDefault()
			}
		},
		{ signal },
	)
	const typed = (down: boolean) => (event: KeyboardEvent) => {
		if (!has() || event.isComposing) {
			return
		}
		// Tab goes to the page there, so there is another way out: F6, and Tab goes on from here
		if (event.key === "F6") {
			event.preventDefault()
			node.blur()
			return
		}
		const input = keyIn(event, down)
		if (input !== undefined) {
			event.preventDefault()
			// kira's own keys are not pressed by what is typed there
			event.stopPropagation()
			say(input)
		}
	}
	node.addEventListener("keydown", typed(true), { signal })
	node.addEventListener("keyup", typed(false), { signal })
	node.addEventListener(
		"paste",
		(event) => {
			const text = event.clipboardData?.getData("text/plain") ?? ""
			if (has() && text !== "") {
				event.preventDefault()
				event.stopPropagation()
				for (const piece of textsOf(text)) {
					say({ _tag: "Text", text: piece })
				}
			}
		},
		{ signal },
	)
}

/** Once the page is looked at: at once where it is. */
const looked = Effect.callback<void>((resume) => {
	if (!document.hidden) {
		resume(Effect.void)
		return Effect.void
	}
	const seen = () => {
		if (!document.hidden) {
			resume(Effect.void)
		}
	}
	document.addEventListener("visibilitychange", seen)
	return Effect.sync(() => document.removeEventListener("visibilitychange", seen))
})

const keepLine = (at: string, node: HTMLCanvasElement, said: (words: BrowserSaid) => void) =>
	Effect.gen(function* () {
		let line: WebSocket | null = null
		let has = false
		const say = (words: FromViewer) => {
			if (
				line?.readyState === WebSocket.OPEN &&
				(has || words._tag === "Take" || words._tag === "GiveBack" || words._tag === "Drew")
			) {
				line.send(writeFromViewer(words))
			}
		}
		yield* Effect.acquireRelease(
			Effect.sync(() => {
				const heard = new AbortController()
				hearing(node, () => has, say, heard.signal)
				lines.set(node, say)
				return heard
			}),
			(heard) =>
				Effect.sync(() => {
					heard.abort()
					lines.delete(node)
				}),
		)
		const pictures = yield* Queue.sliding<Blob>(1)
		const draw = Effect.gen(function* () {
			const picture = yield* Queue.take(pictures)
			yield* Effect.ignore(
				Effect.tryPromise({
					try: async () => {
						if (picture.size === 0) {
							node.getContext("2d")?.clearRect(0, 0, PAGE.width, PAGE.height)
							return
						}
						const drawn = await createImageBitmap(picture)
						node.getContext("2d")?.drawImage(drawn, 0, 0, PAGE.width, PAGE.height)
						drawn.close()
					},
					catch: () => new NotDrawn(),
				}),
			)
			// nothing more is sent to a page nobody looks at
			yield* looked
			say({ _tag: "Drew" })
		})
		yield* Effect.forkScoped(Effect.forever(draw))

		/** One line, until it closes: whether anything came on it. */
		const dial = Effect.callback<boolean>((resume) => {
			const socket = new WebSocket(at)
			let answered = false
			line = socket
			socket.binaryType = "arraybuffer"
			socket.addEventListener("message", (event) => {
				const data: unknown = event.data
				if (line !== socket) {
					return
				}
				answered = true
				if (isBuffer(data)) {
					Queue.offerUnsafe(pictures, new Blob([data], { type: "image/jpeg" }))
					return
				}
				const stands =
					typeof data === "string" ? Option.getOrUndefined(readStands(data)) : undefined
				if (stands !== undefined) {
					has = stands._tag === "Up" && stands.held && stands.typing
					said(BrowserSaid.Stood({ stands }))
				}
			})
			socket.addEventListener("close", () => resume(Effect.succeed(answered)))
			return Effect.sync(() => {
				line = null
				socket.close(1000)
			})
		})
		let tries = 0
		return yield* Effect.forever(
			Effect.gen(function* () {
				tries = (yield* dial) ? 0 : tries + 1
				has = false
				said(BrowserSaid.Lost())
				yield* waitToRetry(waitBefore(tries))
			}),
		)
	})

/** Shows a session's browser on the canvas, and keeps its line while the canvas is on the page. */
export const ShowBrowser = Mount.makeStream(
	"ShowBrowser",
	{ args: { session: Schema.String } },
	(node: HTMLCanvasElement, { session }) =>
		Stream.callback<BrowserSaid>((queue) =>
			keepLine(
				`${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/api/code/sessions/${encodeURIComponent(session)}/browser/line`,
				node,
				(words) => Queue.offerUnsafe(queue, words),
			),
		),
)

/** The canvas a session's browser is drawn on. */
export const BrowserCanvas = Html.ref("BrowserView.canvas", "canvas")

/** A canvas cannot open a phone keyboard. Forward committed text without keeping it in the model. */
export const BrowserKeyboard = Mount.make("BrowserKeyboard", {}, (field: HTMLInputElement) =>
	Effect.flatMap(
		Renderer.Refs.use((refs) => refs.lookup(BrowserCanvas)),
		(canvas) =>
			Effect.callback<never>(() => {
				if (Option.isNone(canvas)) {
					return
				}
				const controller = new AbortController()
				const on = <K extends keyof HTMLElementEventMap>(
					name: K,
					listen: (event: HTMLElementEventMap[K]) => void,
				) => field.addEventListener(name, listen, { signal: controller.signal })
				const send = (input: BrowserInput) => lines.get(canvas.value)?.(input)
				const text = (value: string) => {
					for (const piece of textsOf(value)) {
						send({ _tag: "Text", text: piece })
					}
				}
				const flush = () => {
					const value = field.value
					field.value = ""
					text(value)
				}
				let composing = false
				on("compositionstart", () => {
					composing = true
				})
				on("compositionend", () => {
					composing = false
					flush()
				})
				on("input", () => {
					if (!composing) {
						flush()
					}
				})
				on("paste", (event) => {
					event.preventDefault()
					event.stopPropagation()
					text(event.clipboardData?.getData("text/plain") ?? "")
				})
				const press = (key: string, modifiers = 0) => {
					for (const down of [true, false]) {
						send({ _tag: "Key", key, code: key, down, modifiers, repeat: false })
					}
				}
				on("keydown", (event) => {
					if (!composing && !event.isComposing && (EDITS.has(event.key) || event.key === "Enter")) {
						event.preventDefault()
						event.stopPropagation()
						press(event.key, modifiersOf(event))
					}
				})
				on("beforeinput", (event) => {
					if (event.isComposing || composing) {
						return
					}
					if (
						event.inputType === "deleteContentBackward" ||
						event.inputType === "insertLineBreak"
					) {
						event.preventDefault()
						press(event.inputType === "deleteContentBackward" ? "Backspace" : "Enter")
					}
				})
				return Effect.sync(() => controller.abort())
			}),
	),
)

/** Takes the browser over, or gives it back. How it stands after is said on its line. */
export const HandBrowser = AppCommand.make(
	"HandBrowser",
	{ args: { to: Schema.Literals(["person", "agent"]) } },
	({ to }) =>
		Effect.map(
			Renderer.Refs.use((refs) => refs.lookup(BrowserCanvas)),
			(found) => {
				if (Option.isSome(found)) {
					lines.get(found.value)?.({ _tag: to === "person" ? "Take" : "GiveBack" })
				}
			},
		),
)
