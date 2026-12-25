import { ShellId } from "@kira/board/MachineWords"
import type { FromPage, Size } from "@kira/wire/Machine"
import { readToPage, SHELL_AHEAD } from "@kira/wire/Machine"
import { Effect, Option, Queue, Schedule, Schema, Stream } from "effect"
import { Mount, Renderer, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AppCommand } from "./AppCommand.ts"
import { waitToRetry } from "./RetryWait.ts"
import { heard, inPieces, JOINING, LOST, Standing, waitBefore } from "./TerminalLine.ts"

// A shell on a person's machine, shown in an element of the page: its line to kira for as long as the
// element is there, and what the page asks of it. What it shows and what is typed go between the
// emulator and the line and nowhere else on the page, but for what its person adds to their message.

/** What a terminal's screen tells of. */
export interface ScreenHears {
	readonly typed: (keys: Uint8Array<ArrayBuffer>) => void
	readonly sized: (size: Size) => void
	/** whether any of it is selected */
	readonly picked: (some: boolean) => void
}

/** A terminal as it is drawn. */
export interface Screen {
	readonly size: () => Size
	readonly write: (bytes: Uint8Array, drawn: () => void) => void
	/** Empties it, once what was written before is drawn. */
	readonly wipe: () => void
	readonly focus: () => void
	/** Lets go of the lines above the one that is typed in. The shell is not told. */
	readonly clear: () => void
	readonly picked: () => string
	/** Selects the next place that has the text, and says whether there is one. */
	readonly find: (text: string, way: "up" | "down") => boolean
	readonly close: () => void
}

/** What a page hears of a terminal it shows. */
export const TerminalSaid = UiSchema.TaggedEnum({
	Stood: { standing: Standing },
	Picked: { some: Schema.Boolean },
})
export type TerminalSaid = typeof TerminalSaid.Type

const NOT_LOADED = "The terminal could not be loaded. Check your connection, then reload the page."

/** How many drawn bytes are told of at once, and how long fewer wait to be. */
const TOLD_AT = SHELL_AHEAD / 4
const TOLD_AFTER = "250 millis"

const isBuffer = Schema.is(Schema.instanceOf(ArrayBuffer))

/** The screens on the page, by the element each is drawn in. */
const screens = new WeakMap<HTMLElement, Screen>()

const keepLine = (
	at: string,
	node: HTMLElement,
	focus: boolean,
	said: (words: TerminalSaid) => void,
) =>
	Effect.gen(function* () {
		said(TerminalSaid.Stood({ standing: JOINING }))
		const { openScreen } = yield* Effect.tryPromise({
			try: () => import("./TerminalScreen.ts"),
			catch: () => NOT_LOADED,
		})
		let standing: Standing = JOINING
		let line: WebSocket | null = null
		// of what this showing of the shell sent: how much is still what it printed before, and how
		// much was drawn and not told of
		let shown = { before: 0, drawn: 0 }

		const stands = (next: Standing) => {
			standing = next
			said(TerminalSaid.Stood({ standing: next }))
		}
		const hasEnded = () => standing._tag === "Ended"
		const say = (words: FromPage) => {
			if (line?.readyState === WebSocket.OPEN) {
				line.send(JSON.stringify(words))
			}
		}
		const tellDrawn = (least: number) => {
			if (shown.drawn >= least) {
				say({ _tag: "drew", bytes: shown.drawn })
				shown.drawn = 0
			}
		}

		const screen = yield* Effect.acquireRelease(
			Effect.sync(() =>
				openScreen(node, {
					// what was printed before may ask the terminal something: answered now, it would be typed
					typed: (keys) => {
						if (standing._tag === "Open" && shown.before === 0) {
							for (const piece of inPieces(keys)) {
								line?.send(piece)
							}
						}
					},
					sized: (size) => say({ _tag: "size", ...size }),
					picked: (some) => said(TerminalSaid.Picked({ some })),
				}),
			),
			({ close }) => Effect.sync(close),
		)
		yield* Effect.acquireRelease(
			Effect.sync(() => screens.set(node, screen)),
			() => Effect.sync(() => screens.delete(node)),
		)
		if (focus) {
			screen.focus()
		}

		/** One line, until it closes: whether kira ever said anything on it. */
		const dial = Effect.callback<boolean>((resume) => {
			const socket = new WebSocket(at)
			let answered = false
			line = socket
			socket.binaryType = "arraybuffer"
			socket.addEventListener("open", () => say({ _tag: "size", ...screen.size() }))
			socket.addEventListener("message", (event) => {
				const data: unknown = event.data
				if (line !== socket) {
					return
				}
				if (isBuffer(data)) {
					const bytes = new Uint8Array(data)
					const to = shown
					screen.write(bytes, () => {
						to.before = Math.max(0, to.before - bytes.length)
						to.drawn += bytes.length
						tellDrawn(TOLD_AT)
					})
					return
				}
				const words = typeof data === "string" ? readToPage(data) : undefined
				if (words === undefined) {
					return
				}
				answered = true
				if (words._tag === "opened") {
					shown = { before: words.bytes, drawn: 0 }
					screen.wipe()
				}
				stands(heard(standing, words))
			})
			socket.addEventListener("close", () => resume(Effect.succeed(answered)))
			return Effect.sync(() => {
				line = null
				socket.close(1000)
			})
		})

		yield* Effect.forkScoped(
			Effect.repeat(
				Effect.sync(() => tellDrawn(1)),
				Schedule.spaced(TOLD_AFTER),
			),
		)
		let tries = 0
		while (!hasEnded()) {
			tries = (yield* dial) ? 0 : tries + 1
			if (!hasEnded()) {
				stands(LOST)
				yield* waitToRetry(waitBefore(tries))
			}
		}
	}).pipe(
		Effect.catch((error) =>
			Effect.sync(() => said(TerminalSaid.Stood({ standing: { _tag: "Ended", why: error } }))),
		),
	)

/** Shows a shell of a session in the element, and keeps its line while the element is on the page. */
export const ShowTerminal = Mount.makeStream(
	"ShowTerminal",
	{
		args: {
			session: Schema.String,
			shell: ShellId,
			/** whether it is typed into as soon as it is there: its person just opened it */
			focus: Schema.Boolean,
		},
	},
	(node: HTMLElement, { session, shell, focus }) =>
		Stream.callback<TerminalSaid>((queue) =>
			keepLine(
				`${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/api/code/sessions/${encodeURIComponent(session)}/shells/${shell}/line`,
				node,
				focus,
				(words) => Queue.offerUnsafe(queue, words),
			),
		),
)

/** The element a shell is shown in, by the shell's id. */
export const TerminalAt = Html.ref("Terminal.at", "div")

/** Asks the screen a shell is shown on; `otherwise` where it isn't there yet, or any more. */
const onScreen = <A>(shell: string, otherwise: A, ask: (screen: Screen) => A) =>
	Effect.map(
		Renderer.Refs.use((refs) => refs.lookup(TerminalAt.at(shell))),
		(found) => {
			const screen = Option.isSome(found) ? screens.get(found.value) : undefined
			return screen === undefined ? otherwise : ask(screen)
		},
	)

export const ClearTerminal = AppCommand.make(
	"ClearTerminal",
	{ args: { shell: ShellId } },
	({ shell }) =>
		onScreen(shell, undefined, ({ clear, focus }) => {
			clear()
			focus()
		}),
)

/** Has a shell shown typed into. */
export const FocusTerminal = AppCommand.make(
	"FocusTerminal",
	{ args: { shell: ShellId } },
	({ shell }) => onScreen(shell, undefined, ({ focus }) => focus()),
)

/** Selects the next place that has the text, and says whether there is one. */
export const FindInTerminal = AppCommand.make(
	"FindInTerminal",
	{ args: { shell: ShellId, text: Schema.String, way: Schema.Literals(["up", "down"]) } },
	({ shell, text, way }) => onScreen(shell, false, ({ find }) => find(text, way)),
)

/** What is selected of what a shell shows, for its person's message. */
export const ReadSelection = AppCommand.make(
	"ReadSelection",
	{ args: { shell: ShellId } },
	({ shell }) => onScreen(shell, "", ({ picked }) => picked()),
)
