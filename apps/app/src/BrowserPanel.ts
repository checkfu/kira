import { BrowserStands, PAGE } from "@kira/wire/BrowserView"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Command, Mount, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import {
	BrowserCanvas,
	BrowserKeyboard,
	BrowserSaid,
	HandBrowser,
	ShowBrowser,
} from "./BrowserView.ts"
import { ALLOW } from "./SessionRun.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { CopyButton } from "./ui/uicontext/components/CopyButton.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, family, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// The browser an agent drives on its person's machine, for that person alone: watched here, taken
// over, for a sign-in say, and given back. Who has it is said by the machine, never decided here.

const PanelMessage = UiSchema.TaggedEnum({
	Said: { said: BrowserSaid },
	PressedTake: {},
	PressedGiveBack: {},
})

const styles = stylex.create({
	panel: { display: "flex", flexDirection: "column", gap: space.sm, minWidth: 0 },
	bar: { display: "flex", alignItems: "center", gap: space.sm, minWidth: 0 },
	address: {
		flexGrow: 1,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontFamily: family.mono,
		fontSize: font.sm,
		color: color.muted,
	},
	words: { margin: 0, fontSize: font.sm, lineHeight: 1.5, color: color.muted },
	code: { fontFamily: family.mono, fontSize: font.sm },
	screen: {
		display: "block",
		width: "100%",
		height: "auto",
		backgroundColor: color.panel,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: { default: color.line, ":focus": color.focusRing },
		borderRadius: corner.control,
	},
	away: { display: "none" },
	held: { cursor: "default" },
})

export const BrowserPanel = Html.component({
	name: "BrowserPanel",
	props: Schema.Struct({
		id: Schema.String,
		machine: Schema.String,
		/** whether its machine is connected */
		up: Schema.Boolean,
	}),
	model: Schema.Struct({
		/** as the machine last said; null until it has */
		stands: Schema.NullOr(BrowserStands),
		lost: Schema.Boolean,
		/** taking it over was asked for: its agent finishes what it is in the middle of first */
		taking: Schema.Boolean,
	}),
	message: PanelMessage,
	// the machine says how it stands each time this opens
	restore: false,
}).make({
	init: () => ({ stands: null, lost: false, taking: false }),
	update: ($, message) =>
		PanelMessage.match(message, {
			Said: ({ said }) =>
				BrowserSaid.match(said, {
					Lost: () => $.evolve({ lost: true, taking: false }),
					Stood: ({ stands }) =>
						$.evolve({
							stands,
							lost: false,
							taking: (taking) => taking && stands._tag === "Up" && stands.typing && !stands.held,
						}),
				}),
			PressedTake: () =>
				$.model.taking
					? $.model
					: $.evolve({ taking: true }).run(HandBrowser.make({ to: "person" }).pipe(Command.asNoop)),
			PressedGiveBack: () =>
				$.set($.model).run(HandBrowser.make({ to: "agent" }).pipe(Command.asNoop)),
		}),
	view: (h, { lost, stands, taking }) => {
		const { id: session, machine, up } = h.props
		const shown = stands?._tag === "Up" ? stands : undefined
		const held = shown?.held === true
		const live = up && shown !== undefined && !lost
		return h.section.attrs({ "aria-label": "Its agent's browser", ...sx(styles.panel) }).children(
			h.p
				.attrs({ role: "status", ...sx(styles.words) })
				.children(
					!up
						? `${machine} is offline. The browser is shown again when it is back.`
						: lost
							? `The browser on ${machine} can't be reached. Trying again. If this stays, update the connector there.`
							: stands === null
								? "Connecting…"
								: shown === undefined
									? "Its browser is not open. Its agent opens it when it needs it."
									: held
										? "You have the browser. Its agent can't use it until you give it back."
										: "Its agent has the browser. You are watching.",
				),
			live &&
				h.div.attrs(sx(styles.bar)).children(
					h.span.attrs({ title: shown.address, ...sx(styles.address) }).children(shown.address),
					held
						? Button(h, { size: "sm" })
								.key("back")
								.on("click", PanelMessage.PressedGiveBack())
								.children("Give back")
						: shown.typing &&
								Button(h, { size: "sm" })
									.key("take")
									.disabled(taking)
									.on("click", PanelMessage.PressedTake())
									.children(taking ? "Taking over…" : "Take over"),
				),
			live &&
				!shown.typing &&
				h.div
					.key("off")
					.attrs(sx(styles.panel))
					.children(
						h.p
							.attrs(sx(styles.words))
							.children(
								`Typing from kira is off on ${machine}, so you can only watch. Only you can turn it on, and only there. Run this on it, and type on when it asks about terminals:`,
							),
						h.div.attrs(sx(styles.bar)).children(
							h.code.attrs(sx(styles.code)).children(ALLOW),
							CopyButton(h, {
								key: "copy-allow",
								props: { value: ALLOW, label: "Copy the command", iconOnly: true },
							}),
						),
					),
			h.canvas
				// another once its machine is back: its line is dialed at once
				.key(up ? "screen" : "screen:away")
				.ref(BrowserCanvas)
				.attrs({
					width: String(PAGE.width),
					height: String(PAGE.height),
					role: held ? "application" : "img",
					"aria-label":
						shown === undefined || shown.title === ""
							? "What the browser shows"
							: `What the browser shows: ${shown.title}`,
					tabindex: held ? "0" : "-1",
					...sx(styles.screen, shown === undefined && styles.away, held && styles.held),
				})
				.onMount(ShowBrowser({ session }).pipe(Mount.map((said) => PanelMessage.Said({ said })))),
			live &&
				held &&
				shown.typing &&
				Input(h)
					.key("keyboard")
					.attrs({
						"aria-label": "Type in the remote browser",
						placeholder: "Type in the remote browser",
						autocomplete: "off",
						autocapitalize: "off",
						autocorrect: "off",
						spellcheck: "false",
					})
					.onMount(BrowserKeyboard()),
			held &&
				live &&
				InlineNotice(h, {
					text: "Click in the page to type in it. F6, then Tab, leaves it. Closing this panel does not give the browser back.",
				}),
			h.p
				.attrs(sx(styles.words))
				.children(
					`It runs on ${machine}, on a profile of its own that is deleted when the session's agent ends, with whatever was signed in to there. Its agent can use what you sign in to once you give it back. Only you see this, and kira keeps nothing of it.`,
				),
		)
	},
})
