import * as stylex from "@stylexjs/stylex"
import { CLONE_KIRA, CONNECTOR } from "@kira/wire/ConnectorInstall"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { GetMe, Machines } from "./Kira.ts"
import { DOOR_UNREAD, GetDoor } from "./settings/Door.ts"
import { CopyButton } from "./ui/uicontext/components/CopyButton.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Dialog, DialogBody } from "./ui/uicontext/components/Dialog.ts"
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
	// the trigger reads as a link: the words it opens a panel with, not a button to press
	link: {
		display: "inline",
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		font: "inherit",
		color: color.fg,
		textDecorationLine: "underline",
		textUnderlineOffset: 2,
		cursor: "pointer",
	},
	connected: { color: color.fg },
})

/** Run on a machine to read what a project's setup would run there, and allow it. */
export const ALLOW_SETUP = `${CONNECTOR} setup`

/** What each place a session starts is: said once, where a person picks how to connect. */
const WHICH_IS_WHICH =
	"Cloud runs a session on the agent service, in a copy of the repository, with the workspace's model key. Local runs it on your own machine, on the coding tools signed in there: no keys go to kira."

/** What the connector runs from: a clone of this repository, with git and Bun on the machine. */
const CLONE_STEP =
	"1. On the computer that should run your sessions, with git and Bun 1.4 or newer on it, get kira. The connector runs from this clone."

/** The step that connects: the one the others lead to. */
const CONNECT_STEP =
	"3. In that folder, connect, then approve it in the browser. Sessions start there; add --dir <folder> for another."

/** What the connector needs: its packages, and herdr-core, which keeps each session's terminal running. */
const PREPARE_CONNECTOR =
	"bun install && curl -fsSL https://releases.herdr.dev/core/install.sh | sh"

/** Where the panel's machine wait stands, read from the board and not kept beside it. */
type Standing =
	| { readonly _tag: "Reading" }
	| { readonly _tag: "Unread" }
	| { readonly _tag: "Waiting" }
	| { readonly _tag: "Connected"; readonly names: ReadonlyArray<string> }

/** The reader's own machines that are online, or that they could not be read. */
const standingOf = (
	machines: AsyncResult.AsyncResult<
		ReadonlyArray<{ readonly owner: string; readonly name: string; readonly online: boolean }>,
		unknown
	>,
	me: AsyncResult.AsyncResult<{ readonly email: string }, unknown>,
): Standing => {
	if (AsyncResult.isFailure(machines) || AsyncResult.isFailure(me)) {
		return { _tag: "Unread" }
	}
	const list = Option.getOrUndefined(AsyncResult.value(machines))
	const email = Option.getOrUndefined(AsyncResult.value(me))?.email
	if (list === undefined || email === undefined) {
		return { _tag: "Reading" }
	}
	const names = list.filter((each) => each.owner === email && each.online).map((each) => each.name)
	return names.length === 0 ? { _tag: "Waiting" } : { _tag: "Connected", names }
}

/** What the panel says of it: the line that turns once the machine is there. */
const standingWords = (standing: Standing): string => {
	switch (standing._tag) {
		case "Reading":
			return "Looking for your machines…"
		case "Unread":
			return "Couldn't read your machines. Reload the page to try again."
		case "Waiting":
			return "Waiting for your machine…"
		case "Connected":
			return standing.names.length === 1
				? `${standing.names[0] ?? "Your machine"} is connected`
				: `${standing.names.join(", ")} are connected`
	}
}

/**
 * The commands that connect a computer, in the order they are run, and what connecting one means.
 * It waits with the reader: its last line turns to "<name> is connected" when the machine shows in
 * the machines list. Where it is opened from a link, see ConnectMachineLink.
 */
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
	queries: {
		door: { query: GetDoor, args: () => ({}) },
		machines: { query: Machines, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
	},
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
		const standing = standingOf(h.queries.machines, h.queries.me)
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
			h.p.attrs(sx(styles.note)).children(WHICH_IS_WHICH),
			...step("copy-clone", CLONE_STEP, CLONE_KIRA),
			...step(
				"copy-get",
				"2. In that folder, install what the connector needs. It links this machine to kira; herdr-core keeps each session's terminal running when you close the page.",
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
			h.p
				.attrs({
					role: "status",
					...sx(styles.note, standing._tag === "Connected" && styles.connected),
				})
				.children(standingWords(standing)),
		)
	},
})

const LinkMessage = UiSchema.TaggedEnum({ ChangedOpen: { open: Schema.Boolean } })

/**
 * "Connect a machine" as a link that opens the panel in a dialog where the reader is, so what
 * they typed there stays. Its props are its words and whether it shows. The panel is drawn while it is open: it asks
 * the board for the machines then, and starts its wait afresh each time.
 */
export const ConnectMachineLink = Html.component({
	name: "ConnectMachineLink",
	props: Schema.Struct({
		label: Schema.String,
		/**
		 * whether the link shows. The caller draws this always: once a machine is connected the
		 * link goes, and the panel, if it is open, stays to say so until it is closed.
		 */
		offered: Schema.Boolean,
	}),
	model: Schema.Struct({ open: Schema.Boolean }),
	message: LinkMessage,
	restore: false,
}).make({
	init: () => ({ open: false }),
	update: ($, message) =>
		LinkMessage.match(message, { ChangedOpen: ({ open }) => $.evolve({ open }) }),
	view: (h, model) =>
		Dialog(h, {
			key: "connect-machine",
			open: model.open,
			onOpenChange: (open) => LinkMessage.ChangedOpen({ open }),
			title: "Connect a machine",
			hideTitle: true,
			size: "lg",
			trigger: h.props.offered
				? (dialog) =>
						dialog
							.trigger(h.button.attrs({ type: "button", ...sx(styles.link) }))
							.children(h.props.label)
				: undefined,
			footer: [
				Button(h, {})
					.on("click", LinkMessage.ChangedOpen({ open: false }))
					.children("Done"),
			],
			children: DialogBody(h, model.open ? [ConnectMachine(h, { key: "panel", props: {} })] : []),
		}),
})
