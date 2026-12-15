import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Button } from "../ui/uicontext/components/Button.ts"
import { sketchFonts } from "../ui/uicontext/components/canvas/Sketch.ts"
import { Kbd } from "../ui/uicontext/components/Kbd.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import type { Style } from "../ui/uicontext/components/Sx.ts"
import { color, font, leading, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { BoardMessage } from "./BoardMessages.ts"

// What an empty board says, until a tool is picked or something is on it: in its middle what to do
// first, and by hand beside the bars what each is for, an arrow from the words to the bar. Only the
// buttons take the pointer: a drag through the words draws.

/** What an empty board says of pictures: one pastes, drops, or comes from the Image tool. */
export const PICTURE_HINT = "Paste a picture, drop one here, or pick Image to choose one."

/** What it says on a phone, where nothing is dropped: Image is among the tools under More. */
export const PHONE_PICTURE_HINT = "Pick Image, under More, to choose a picture."

// the notes beside the bars need room: a phone's board, and a short window, have the middle alone
const ROOM = "@media (min-width: 900px) and (min-height: 560px)"

const styles = stylex.create({
	middle: {
		position: "absolute",
		insetBlockStart: "50%",
		insetInlineStart: "50%",
		transform: "translate(-50%, -50%)",
		display: "grid",
		gap: space.sm,
		justifyItems: "center",
		maxWidth: "min(26rem, calc(100% - 48px))",
		textAlign: "center",
		pointerEvents: "none",
	},
	title: { margin: 0, color: color.fg, fontSize: font.xl, lineHeight: leading.title },
	hint: {
		margin: 0,
		color: color.muted,
		fontSize: font.sm,
		lineHeight: leading.body,
		textWrap: "balance",
	},
	actions: {
		display: "flex",
		flexWrap: "wrap",
		justifyContent: "center",
		gap: space.sm,
		marginBlockStart: space.md,
		pointerEvents: "auto",
	},
	note: {
		position: "absolute",
		display: { default: "none", [ROOM]: "flex" },
		alignItems: "flex-end",
		gap: space.sm,
		margin: 0,
		color: color.muted,
		fontSize: font.lg,
		lineHeight: leading.title,
		pointerEvents: "none",
	},
	arrow: { flexShrink: 0 },
	// under the menu, at the board's top left
	menu: { insetBlockStart: 60, insetInlineStart: 28 },
	// under the tools, below the line that says what the tool in hand does
	tools: {
		insetBlockStart: 92,
		insetInlineStart: "50%",
		transform: "translateX(-50%)",
		flexDirection: "column",
		alignItems: "center",
	},
	// over the help button, at the bottom right
	help: { insetBlockEnd: 60, insetInlineEnd: 28, alignItems: "flex-start" },
})

const dyn = stylex.create({ family: (fontFamily: string) => ({ fontFamily }) })
const byHand = dyn.family(sketchFonts.hand)

/** An arrow drawn by hand: its line, then its head. */
const arrow = <M>(h: Html.H<M>, w: number, height: number, d: string) =>
	h.svg
		.attrs({
			width: String(w),
			height: String(height),
			viewBox: `0 0 ${w} ${height}`,
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.75",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			...sx(styles.arrow),
		})
		.children(h.path.attrs({ d }))

export const Welcome = (
	h: Html.H<typeof BoardMessage.Type>,
	{ phone }: { readonly phone: boolean },
) => {
	// the words and buttons in the middle, and the bars' own names, say the same to a screen reader
	const note = <C extends View.Input<typeof BoardMessage.Type, never>>(
		key: string,
		style: Style,
		children: C,
	) =>
		h.p
			.key(key)
			.attrs({ "aria-hidden": "true", ...sx(styles.note, style, byHand) })
			.children(children)
	return h.div.key("welcome").children(
		!phone &&
			note("menu", styles.menu, [
				arrow(h, 44, 52, "M40 46 C14 46 2 28 10 5 M3 14 L10 4 L19 11"),
				"Open, save and export",
			]),
		!phone &&
			note("tools", styles.tools, [
				arrow(h, 40, 44, "M14 41 C38 34 34 16 19 20 C8 24 14 10 24 4 M13 5 L25 3 L24 14"),
				"Pick a tool and start drawing",
			]),
		!phone &&
			note("help", styles.help, [
				"Shortcuts and help",
				arrow(h, 44, 52, "M4 6 C30 6 42 24 34 47 M25 40 L34 48 L41 38"),
			]),
		h.div
			.key("middle")
			.attrs(sx(styles.middle))
			.children(
				h.p.attrs(sx(styles.title, byHand)).children("Nothing on this board yet"),
				// a phone's tools are at the bottom, and it has no keys
				phone
					? h.p
							.attrs(sx(styles.hint))
							.children("Pick a tool below, then drag on the board to draw.")
					: h.p.attrs(sx(styles.hint)).children(
							// SEEN as a stranger: three bare letters did not say what each draws, a drag with
							// no tool picked draws nothing, and an empty board has no shape to double-click:
							// each key is named, and the first words are a double-click anywhere
							"Pick a tool above and drag on the board, or press ",
							Kbd(h, "R", { size: "sm" }),
							" for a box, ",
							Kbd(h, "O", { size: "sm" }),
							" for an ellipse, ",
							Kbd(h, "A", { size: "sm" }),
							" for an arrow. Double-click anywhere to write.",
						),
				// SEEN in a bug bash: nobody found that a picture pastes or drops onto the board; on a
				// phone nothing is dropped, so it says only how a phone adds one
				h.p.attrs(sx(styles.hint)).children(phone ? PHONE_PICTURE_HINT : PICTURE_HINT),
				h.div
					.attrs(sx(styles.actions))
					.children(
						Button(h, { size: "sm" })
							.key("open")
							.on("click", BoardMessage.ClickedOpenFile())
							.children("Open a file"),
						!phone &&
							Button(h, { size: "sm" })
								.key("help")
								.on("click", BoardMessage.ClickedHelp())
								.children("Help"),
					),
			),
	)
}
