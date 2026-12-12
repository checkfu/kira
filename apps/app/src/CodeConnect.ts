import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Html } from "effect/ui/html"
import { GetDoor } from "./Settings.ts"
import { CopyButton } from "./ui/uicontext/components/CopyButton.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, font, space, weight } from "./ui/uicontext/components/tokens.stylex.ts"

// How to connect a machine: said on the Machines page, and on Code home while you have none.

const styles = stylex.create({
	card: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		padding: space.lg,
		borderRadius: corner.card,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.raised,
		textAlign: "start",
	},
	name: { margin: 0, fontSize: font.base, fontWeight: weight.semibold, color: color.fg },
	note: { margin: 0, fontSize: font.sm, lineHeight: 1.5, color: color.muted },
	command: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		paddingInline: space.md,
		paddingBlock: space.sm,
		borderRadius: corner.control,
		backgroundColor: color.app,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
		fontSize: font.meta,
		color: color.fg,
		overflowX: "auto",
		whiteSpace: "nowrap",
	},
	grow: { flexGrow: 1 },
})

/** Where herdr-core, which keeps the terminals on a machine, is installed from. */
const INSTALL_CORE = "curl -fsSL https://releases.herdr.dev/core/install.sh | sh"

/** The two commands that connect a computer, and what connecting one means. */
export const ConnectMachine = Html.component({
	name: "ConnectMachine",
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: { door: { query: GetDoor, args: () => ({}) } },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const door = Option.getOrUndefined(AsyncResult.value(h.queries.door))?.url ?? null
		// run from a checkout of Kira until the connector has a release of its own
		const connect = `bun apps/connector/src/main.ts connect ${door ?? "<the door address in Settings>"}`
		return h.section.attrs({ "aria-label": "Connect a machine", ...sx(styles.card) }).children(
			h.h2.attrs(sx(styles.name)).children("Connect a machine"),
			h.p
				.attrs(sx(styles.note))
				.children(
					"On the computer that should run your sessions, install herdr-core, which keeps the terminals, then run the Kira connector from a checkout of Kira and say yes in the browser. Your coding tools stay signed in there; Kira is given none of those sign-ins. Everyone in this workspace can watch the sessions on a connected machine; only you can type in yours.",
				),
			h.div.attrs(sx(styles.command)).children(
				h.span.attrs(sx(styles.grow)).children(INSTALL_CORE),
				CopyButton(h, {
					key: "copy-core",
					props: { value: INSTALL_CORE, label: "Copy", iconOnly: true },
				}),
			),
			h.div.attrs(sx(styles.command)).children(
				h.span.attrs(sx(styles.grow)).children(connect),
				CopyButton(h, {
					key: "copy-connect",
					props: { value: connect, label: "Copy", iconOnly: true },
				}),
			),
		)
	},
})
