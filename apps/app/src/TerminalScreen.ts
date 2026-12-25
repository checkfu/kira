import type { Size } from "@kira/wire/Machine"
import { FitAddon } from "@xterm/addon-fit"
import type { IBufferLine } from "@xterm/xterm"
import { Terminal } from "@xterm/xterm"
import "@xterm/xterm/css/xterm.css"
import type { Screen, ScreenHears } from "./TerminalView.ts"
import { findNext } from "./TerminalLine.ts"
import type { Spot } from "./TerminalLine.ts"
import { terminal as surface } from "./terminal.stylex.ts"

// The emulator that draws a terminal. TerminalView.ts fetches this file when a terminal is first
// shown, and nothing else may import it: it is large, and most people never open one.

/** How many lines above the screen can be scrolled to. */
const SCROLLBACK = 5000
/** The most columns or rows a shell is told of. */
const CELLS_MOST = 1000

const utf8 = new TextEncoder()

/** The emulator wants plain colours, so each token is read as it is where the terminal is drawn. */
const themeOf = (node: HTMLElement) => {
	const styles = getComputedStyle(node)
	// a token is `var(--name)`
	const valueOf = (token: string) => styles.getPropertyValue(token.slice(4, -1)).trim()
	const ink = valueOf(surface.ink)
	return {
		background: valueOf(surface.ground),
		foreground: ink,
		cursor: ink,
		selectionBackground: valueOf(surface.selection),
	}
}

/** The column a letter of a line is drawn in: a wide letter takes two. */
const columnOf = (line: IBufferLine, at: number): number => {
	let read = 0
	for (let column = 0; column < line.length; column += 1) {
		const cell = line.getCell(column)
		const isDrawn = cell !== undefined && cell.getWidth() > 0
		if (isDrawn && read >= at) {
			return column
		}
		read += isDrawn ? Math.max(1, cell.getChars().length) : 0
	}
	return line.length
}

export const openScreen = (node: HTMLElement, hears: ScreenHears): Screen => {
	const terminal = new Terminal({
		cursorBlink: true,
		fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
		fontSize: 13,
		scrollback: SCROLLBACK,
		theme: themeOf(node),
	})
	const fit = new FitAddon()
	terminal.loadAddon(fit)
	terminal.open(node)
	fit.fit()
	// Tab goes to the shell, so there is another way out: F6, and Tab goes on from here
	terminal.attachCustomKeyEventHandler((event) => {
		if (event.key !== "F6") {
			return true
		}
		terminal.blur()
		return false
	})
	const size = (): Size => ({
		cols: Math.min(CELLS_MOST, terminal.cols),
		rows: Math.min(CELLS_MOST, terminal.rows),
	})
	terminal.onData((typed) => hears.typed(utf8.encode(typed)))
	terminal.onBinary((typed) =>
		hears.typed(Uint8Array.from(typed, (letter) => letter.charCodeAt(0))),
	)
	terminal.onResize(() => hears.sized(size()))
	terminal.onSelectionChange(() => hears.picked(terminal.hasSelection()))
	const sizes = new ResizeObserver(() => fit.fit())
	sizes.observe(node)
	let last: { readonly text: string; readonly spot: Spot } | null = null
	return {
		size,
		write: (bytes, drawn) => terminal.write(bytes, drawn),
		// the terminal's own word for a full reset, so it comes after what is still to be drawn
		wipe: () => terminal.write("\u001Bc"),
		focus: () => terminal.focus(),
		clear: () => terminal.clear(),
		picked: () => terminal.getSelection(),
		find: (text, way) => {
			const buffer = terminal.buffer.active
			const lines = Array.from(
				{ length: buffer.length },
				(_, line) => buffer.getLine(line)?.translateToString(true) ?? "",
			)
			const spot = findNext(lines, text, last?.text === text ? last.spot : null, way)
			const line = spot === null ? undefined : buffer.getLine(spot.line)
			if (spot === null || line === undefined) {
				last = null
				terminal.clearSelection()
				return false
			}
			last = { text, spot }
			const column = columnOf(line, spot.at)
			terminal.select(column, spot.line, columnOf(line, spot.at + text.length) - column)
			terminal.scrollToLine(Math.max(0, spot.line - Math.floor(terminal.rows / 2)))
			return true
		},
		close: () => {
			sizes.disconnect()
			terminal.dispose()
		},
	}
}
