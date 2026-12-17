import { FitAddon } from "@xterm/addon-fit"
import { Schema } from "effect"
import { Terminal } from "@xterm/xterm"
import "@xterm/xterm/css/xterm.css"
import { terminal as surface } from "./terminal.stylex.ts"
import type { LineState } from "./TerminalLine.ts"
import { closed, fitsToPage, heard, keptToDraw, keysToSend, UNHEARD } from "./TerminalLine.ts"

/**
 * <kira-terminal>: a Code session's terminal, as it is on its owner's
 * machine. Give it a session's id; it opens that session's line through
 * kira, draws what the terminal shows and, when the person may steer it,
 * sends what they type.
 *
 * The page never names a terminal on the machine: it asks for a session, or for one of its other
 * terminals by its id in kira (`terminal`), and kira says whether it may type. Someone watching a session that is not their own
 * sees it at the size its owner has it, and their keys go nowhere.
 *
 * It tells its page how the line stands with a `line` event:
 * { online, steer, ended }.
 *
 * Given `kept` in place of `session`, it shows what kira kept of what that
 * session's terminal showed, once it is over: text, fetched once and drawn
 * in the same terminal, with no line and nothing to type into. It tells
 * its page whether that could be read with a `kept` event: { read }.
 */

export const TERMINAL_TAG = "kira-terminal"

export type { LineState }

const RETRY_AFTER = 2000
const FONT_SIZE = 13
/** The smallest a watcher's view of a terminal is drawn, as a share of its full size. */
const SMALLEST_ZOOM = 0.6
const utf8 = new TextEncoder()
const isBuffer = Schema.is(Schema.instanceOf(ArrayBuffer))

/**
 * The terminal's colours, read from the page's tokens: the drawing library wants plain
 * colours, not custom properties, so each is resolved against the element once it is in the page.
 */
const themeOf = (element: HTMLElement) => {
	const styles = getComputedStyle(element)
	// a token is `var(--name)`: its value is that property's on the element
	const valueOf = (token: string) => styles.getPropertyValue(token.slice(4, -1)).trim()
	const ink = valueOf(surface.ink)
	return {
		background: valueOf(surface.ground),
		foreground: ink,
		cursor: ink,
		selectionBackground: valueOf(surface.selection),
	}
}

const define = () => {
	class KiraTerminal extends HTMLElement {
		#session = ""
		#other = ""
		#kept = ""
		/** Stops the reading of what was kept that is under way, when another begins or the element leaves. */
		#reading: AbortController | undefined
		#terminal: Terminal | undefined
		#fit: FitAddon | undefined
		#socket: WebSocket | undefined
		#sizes: ResizeObserver | undefined
		#retry: ReturnType<typeof setTimeout> | undefined
		#state: LineState = UNHEARD
		/** How many times running the line was refused before it opened. */
		#refusals = 0

		get session() {
			return this.#session
		}
		set session(id: string) {
			if (id === this.#session) {
				return
			}
			this.#session = id
			if (this.isConnected) {
				this.#dial()
			}
		}

		/** One of the session's other terminals, by its id in kira; empty for its agent's. */
		get terminal() {
			return this.#other
		}
		set terminal(id: string) {
			if (id === this.#other) {
				return
			}
			this.#other = id
			if (this.isConnected) {
				this.#dial()
			}
		}

		get kept() {
			return this.#kept
		}
		set kept(id: string) {
			if (id === this.#kept) {
				return
			}
			this.#kept = id
			if (this.isConnected) {
				this.#dial()
			}
		}

		connectedCallback() {
			this.style.display = "block"
			this.style.overflow = "auto"
			this.style.backgroundColor = surface.ground
			const terminal = new Terminal({
				fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
				fontSize: FONT_SIZE,
				theme: themeOf(this),
				cursorBlink: true,
				scrollback: 5000,
			})
			const fit = new FitAddon()
			terminal.loadAddon(fit)
			terminal.open(this)
			this.#terminal = terminal
			this.#fit = fit
			terminal.onData((typed) => this.#send(utf8.encode(typed)))
			terminal.onBinary((typed) =>
				this.#send(Uint8Array.from(typed, (letter) => letter.charCodeAt(0))),
			)
			terminal.onResize(({ cols, rows }) => this.#say(cols, rows))
			this.#sizes = new ResizeObserver(() => {
				// what was kept is text of no size of its own: it takes the page's
				if (this.#kept !== "") {
					fit.fit()
					return
				}
				this.#fitted()
				this.#shrunk()
			})
			this.#sizes.observe(this)
			this.#dial()
		}

		disconnectedCallback() {
			clearTimeout(this.#retry)
			this.#reading?.abort()
			this.#sizes?.disconnect()
			this.#hangUp()
			this.#terminal?.dispose()
			this.#terminal = undefined
		}

		/** A watcher draws the terminal at its own size; only the person steering fits it to the page. */
		#fitted() {
			if (fitsToPage(this.#state)) {
				this.#fit?.fit()
			}
		}

		/**
		 * A watcher cannot change the terminal's size, so the whole of it is
		 * drawn smaller until every column shows: a line cut off at the edge
		 * reads as if the terminal said less than it did. Never smaller than
		 * can be read; past that the view scrolls sideways.
		 */
		#shrunk() {
			const box = this.#terminal?.element
			if (box === undefined) {
				return
			}
			box.style.zoom = ""
			if (fitsToPage(this.#state)) {
				return
			}
			// measured at full size, once the new size has been drawn
			requestAnimationFrame(() => {
				const natural = box.querySelector<HTMLElement>(".xterm-screen")?.offsetWidth ?? 0
				// room left for the scroll bar beside the rows
				const room = this.clientWidth - 16
				box.style.zoom =
					natural > room && room > 0 ? `${Math.max(SMALLEST_ZOOM, room / natural)}` : ""
			})
		}

		#send(bytes: Uint8Array<ArrayBuffer>) {
			if (this.#socket?.readyState === WebSocket.OPEN) {
				for (const piece of keysToSend(this.#state, bytes)) {
					this.#socket.send(piece)
				}
			}
		}

		#say(cols: number, rows: number) {
			if (this.#socket?.readyState === WebSocket.OPEN) {
				this.#socket.send(JSON.stringify({ _tag: "size", cols, rows }))
			}
		}

		#tell(state: Partial<LineState>) {
			this.#state = { ...this.#state, ...state }
			if (this.#terminal !== undefined) {
				this.#terminal.options.disableStdin = !this.#state.steer
			}
			this.dispatchEvent(new CustomEvent("line", { detail: this.#state }))
		}

		#hangUp() {
			const socket = this.#socket
			this.#socket = undefined
			socket?.close(1000)
		}

		/**
		 * Draws what kira kept of a session's terminal: read once, as text. No line is
		 * opened and nothing typed goes anywhere: its terminal is over.
		 */
		#read(terminal: Terminal, session: string) {
			const reading = new AbortController()
			this.#reading = reading
			terminal.options.disableStdin = true
			terminal.options.cursorBlink = false
			this.#fit?.fit()
			const told = (read: "shown" | "gone" | "failed") => {
				if (!reading.signal.aborted) {
					this.dispatchEvent(new CustomEvent("kept", { detail: { read } }))
				}
			}
			fetch(`/api/code/sessions/${encodeURIComponent(session)}/shown`, {
				signal: reading.signal,
				credentials: "same-origin",
			})
				.then(async (answer) => {
					if (!answer.ok) {
						told(answer.status === 404 ? "gone" : "failed")
						return
					}
					const text = await answer.text()
					if (reading.signal.aborted) {
						return
					}
					// lines end as a terminal ends them, and the cursor is hidden: nothing waits here
					terminal.write(`${keptToDraw(text)}\u001B[?25l`, () => {
						terminal.scrollToBottom()
						told("shown")
					})
				})
				.catch(() => told("failed"))
		}

		#dial() {
			clearTimeout(this.#retry)
			this.#hangUp()
			this.#reading?.abort()
			this.#reading = undefined
			const terminal = this.#terminal
			if (terminal === undefined) {
				return
			}
			if (this.#kept !== "") {
				terminal.reset()
				this.#read(terminal, this.#kept)
				return
			}
			if (this.#session === "") {
				return
			}
			terminal.reset()
			// a new line: nobody types into it until kira says who may
			this.#tell(UNHEARD)
			const scheme = location.protocol === "https:" ? "wss:" : "ws:"
			const socket = new WebSocket(
				`${scheme}//${location.host}/api/code/sessions/${encodeURIComponent(this.#session)}/terminal${this.#other === "" ? "" : `?terminal=${encodeURIComponent(this.#other)}`}`,
			)
			socket.binaryType = "arraybuffer"
			this.#socket = socket
			socket.addEventListener("open", () => {
				this.#refusals = 0
				this.#fit?.fit()
				this.#say(terminal.cols, terminal.rows)
			})
			socket.addEventListener("message", (event) => {
				if (socket !== this.#socket) {
					return
				}
				const data: unknown = event.data
				if (typeof data !== "string") {
					if (isBuffer(data)) {
						terminal.write(new Uint8Array(data))
					}
					return
				}
				const { state, reset, drawAt } = heard(this.#state, data)
				if (reset) {
					terminal.reset()
				}
				if (state !== this.#state) {
					this.#tell(state)
					this.#fitted()
				}
				if (drawAt !== null) {
					terminal.resize(drawAt.cols, drawAt.rows)
					this.#shrunk()
				}
			})
			socket.addEventListener("close", () => {
				if (socket !== this.#socket) {
					return
				}
				this.#socket = undefined
				const { state, refusals, again } = closed(this.#state, this.#refusals)
				this.#refusals = refusals
				if (state !== this.#state) {
					this.#tell(state)
				}
				if (again) {
					this.#retry = setTimeout(() => this.#dial(), RETRY_AFTER)
				}
			})
		}
	}
	customElements.define(TERMINAL_TAG, KiraTerminal)
}

/** Defines the element in a browser, once. On the server there is nothing to define. */
export const defineTerminal = () => {
	if (typeof customElements !== "undefined" && customElements.get(TERMINAL_TAG) === undefined) {
		define()
	}
}
