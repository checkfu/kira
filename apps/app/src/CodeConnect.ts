import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Html } from "effect/ui/html"
import { GetDoor } from "./settings/Door.ts"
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
	props: Schema.Struct({
		/**
		 * Set where the page also says how a machine keeps a folder for a project: a project's
		 * name to show in the command, or null for a placeholder. Left out, that is not said.
		 */
		folderFor: Schema.optional(Schema.NullOr(Schema.String)),
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: { door: { query: GetDoor, args: () => ({}) } },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const door = Option.getOrUndefined(AsyncResult.value(h.queries.door))
		// run from a checkout of Kira until the connector has a release of its own. The command
		// carries the door's own address, so it runs as pasted; where the app cannot tell it
		// (local dev), it is the door address `bun run dev` prints.
		const connect =
			door === undefined
				? null
				: `bun apps/connector/src/main.ts connect ${door.url ?? "<the door address bun run dev prints>"}`
		const folder =
			h.props.folderFor === undefined
				? null
				: `bun apps/connector/src/main.ts folder "${h.props.folderFor ?? "<a project's name>"}" <its folder>`
		return h.section.attrs({ "aria-label": "Connect a machine", ...sx(styles.card) }).children(
			h.h2.attrs(sx(styles.name)).children("Connect a machine"),
			h.p
				.attrs(sx(styles.note))
				.children(
					"On the computer that should run your sessions, run these two from a checkout of Kira, then say yes in the browser. Your coding tools stay signed in there; Kira is given none of those sign-ins.",
				),
			h.div.attrs(sx(styles.command)).children(
				h.span.attrs(sx(styles.grow)).children(INSTALL_CORE),
				CopyButton(h, {
					key: "copy-core",
					props: { value: INSTALL_CORE, label: "Copy", iconOnly: true },
				}),
			),
			// shown once the door's address is known, so what is copied is what runs
			connect !== null &&
				h.div.attrs(sx(styles.command)).children(
					h.span.attrs(sx(styles.grow)).children(connect),
					CopyButton(h, {
						key: "copy-connect",
						props: { value: connect, label: "Copy", iconOnly: true },
					}),
				),
			folder !== null &&
				h.p
					.attrs(sx(styles.note))
					.children(
						"Sessions start in the folder the connector was run from. To start a project's sessions in a folder of its own on that computer, run this there once:",
					),
			folder !== null &&
				h.div.attrs(sx(styles.command)).children(
					h.span.attrs(sx(styles.grow)).children(folder),
					CopyButton(h, {
						key: "copy-folder",
						props: { value: folder, label: "Copy", iconOnly: true },
					}),
				),
		)
	},
})
