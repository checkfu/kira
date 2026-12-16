import * as stylex from "@stylexjs/stylex"
import { CONNECTOR } from "@kira/wire/ConnectorInstall"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Html } from "effect/ui/html"
import { DOOR_UNREAD, GetDoor } from "./settings/Door.ts"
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
		// a long command goes on to a second line, whole and with its copy button in reach: scrolled
		// sideways, a phone showed its first half and put the button off the screen
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	grow: { flexGrow: 1 },
})

/** Run on a machine to read what a project's setup would run there, and allow it. */
export const ALLOW_SETUP = `${CONNECTOR} setup`

/** The step that connects: the one the others lead to. */
const CONNECT_STEP =
	"2. In that folder, connect, then approve it in the browser. Sessions start there; add --dir <folder> for another."

/** What the connector needs: its packages, and herdr-core, which keeps each session's terminal running. */
export const PREPARE_CONNECTOR =
	"bun install && curl -fsSL https://releases.herdr.dev/core/install.sh | sh"

/** The commands that connect a computer, in the order they are run, and what connecting one means. */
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
		// The command carries the door's own address, so it runs as pasted; where the app cannot
		// tell it (local dev), it is the door address `bun run dev` prints.
		const connect =
			door === undefined
				? null
				: `${CONNECTOR} connect ${door.url ?? "<the door address bun run dev prints>"}`
		const folder =
			h.props.folderFor === undefined
				? null
				: `${CONNECTOR} folder "${h.props.folderFor ?? "<a project's name>"}" <its folder>`
		const step = (key: string, says: string, command: string) => [
			h.p.attrs(sx(styles.note)).children(says),
			h.div
				.attrs(sx(styles.command))
				.children(
					h.span.attrs(sx(styles.grow)).children(command),
					CopyButton(h, { key, props: { value: command, label: `Copy: ${says}`, iconOnly: true } }),
				),
		]
		return h.section.attrs({ "aria-label": "Connect a machine", ...sx(styles.card) }).children(
			h.h2.attrs(sx(styles.name)).children("Connect a machine"),
			h.p
				.attrs(sx(styles.note))
				.children(
					"On the computer that should run your sessions, with git and Bun on it. Your coding tools stay signed in there; Kira is given none of those sign-ins.",
				),
			...step(
				"copy-get",
				"1. In your clone of Kira, install what the connector needs. It links this machine to Kira; herdr-core keeps each session's terminal running when you close the page.",
				PREPARE_CONNECTOR,
			),
			// The command is shown once the door's address is known, so what is copied is what runs.
			// Until then the step is still said: without it the steps read as one, and it does not connect.
			...(connect === null
				? [
						h.p.attrs(sx(styles.note)).children(CONNECT_STEP),
						h.p
							.attrs({ role: "status", ...sx(styles.note) })
							.children(
								AsyncResult.isFailure(h.queries.door)
									? DOOR_UNREAD
									: "Reading this workspace's address for that command…",
							),
					]
				: step("copy-connect", CONNECT_STEP, connect)),
			...(folder === null
				? []
				: step(
						"copy-folder",
						"To start one project's sessions in a folder of its own on that computer, run this once.",
						folder,
					)),
		)
	},
})
