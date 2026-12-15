import type { CodeSession, CodeSessionListed } from "@kira/board/CodeSessions"
import type { MachineListed } from "@kira/board/Machines"
import { SessionTerminal, TERMINALS_A_SESSION } from "@kira/board/CodeTerminals"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { harnessLabel } from "./Code.ts"
import { CloseTerminal, closesWords, OpenTerminal } from "./CodeRun.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { ConfirmDialog } from "./ui/uicontext/components/Dialog.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"
import { PillRow } from "./ui/uicontext/components/PillRow.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { space } from "./ui/uicontext/components/tokens.stylex.ts"

// The terminals of a session on a machine, a tab each: its agent's first, then the ones its owner
// opened beside it. Its owner opens and closes them; everyone else picks which to watch.

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: space.sm, marginBlockEnd: space.sm },
	row: { display: "flex", alignItems: "center", gap: space.xs, minWidth: 0 },
	// many tabs scroll sideways in their own box, and what stands beside them stays
	scroll: { minInlineSize: 0, overflowX: "auto", scrollbarWidth: "none" },
})

/** The session's agent among the tabs, whose own ids never look like this. */
const AGENT = "agent:"
/** What made its worktree ready, among the tabs: not a terminal any more, only what was kept of one. */
export const SETUP_TAB = "setup:"

/** What a terminal's tab says: its name, and what it is at when that is something to know. */
export const tabWords = ({
	title,
	state,
	closing,
}: Pick<SessionTerminal, "title" | "state" | "closing">): string => {
	if (closing) {
		return `${title}, closing`
	}
	switch (state) {
		case null: {
			return `${title}, starting`
		}
		case "failed": {
			return `${title}, not started`
		}
		case "waiting": {
			return `${title}, asking`
		}
		case "working":
		case "idle":
		case "ended": {
			return title
		}
	}
}

/** Whether archiving a session closes terminals on a machine: one that is open there. */
export const closesWhenArchived = (session: Pick<CodeSession, "machine" | "life">): boolean =>
	session.machine !== null && session.life._tag === "Terminal"

/** Asks before a session whose terminals are open is archived, and says how many close. Shut without one. */
export const ArchiveConfirm = <M>(
	h: Html.H<M>,
	options: {
		readonly session: Pick<CodeSessionListed, "title" | "machine" | "otherTerminals"> | undefined
		readonly machines: ReadonlyArray<Pick<MachineListed, "id" | "name" | "online">>
		readonly onCancel: M
		readonly onConfirm: M
	},
) => {
	const { session } = options
	const machine = options.machines.find((each) => each.id === session?.machine)
	return ConfirmDialog(h, {
		key: "archive-session",
		open: session !== undefined,
		title: `Archive ${session?.title ?? "this session"}?`,
		description: `${closesWords(machine?.name ?? "its machine", machine?.online === true, session?.otherTerminals ?? 0)} What it changed is kept there, and restoring the session brings it back.`,
		confirmLabel: "Archive and close",
		onCancel: options.onCancel,
		onConfirm: options.onConfirm,
	})
}

const MachineTerminalsMessage = UiSchema.TaggedEnum({
	PickedTab: { value: Schema.String },
	PickedNew: { value: Schema.String },
	Opened: { id: Schema.String },
	AskedClose: { id: Schema.String },
	CanceledClose: {},
	ConfirmedClose: {},
	Closed: {},
	Refused: { reason: Schema.String },
})

/** What its page hears: which terminal to show; null is the session's agent's. */
export const MachineTerminalsEvents = UiSchema.TaggedEnum({
	Picked: { terminal: Schema.NullOr(Schema.String) },
})

/** Says which terminal is shown: null for the agent's. */
const shows = (terminal: string | null) => MachineTerminalsEvents.Picked({ terminal })

export const MachineTerminals = Html.component({
	name: "MachineTerminals",
	props: Schema.Struct({
		session: Schema.String,
		/** what its agent's tab is called */
		agent: Schema.String,
		terminals: Schema.Array(SessionTerminal),
		/** whether its worktree was made ready first, which has a tab then */
		setup: Schema.Boolean,
		/** its run of the project's run script, while that goes: stopped by its own button, not closed here */
		run: Schema.NullOr(Schema.String),
		/** the one shown, by its id; null for its agent's */
		picked: Schema.NullOr(Schema.String),
		/** its owner's, while its machine is connected: then more may be opened */
		opens: Schema.Boolean,
		/** its owner's: they may be closed, a machine that is away closing them when it is back */
		closes: Schema.Boolean,
	}),
	model: Schema.Struct({
		/** the one whose closing is being confirmed */
		closing: Schema.NullOr(Schema.String),
		error: Schema.NullOr(Schema.String),
	}),
	message: MachineTerminalsMessage,
	events: MachineTerminalsEvents,
}).make({
	init: () => ({ closing: null, error: null }),
	update: ($, message) => {
		const { session, terminals } = $.props
		const close = (terminal: string) =>
			$.evolve({ closing: null, error: null }).run(
				CloseTerminal.make({ session, terminal }).pipe(
					Command.match({
						onSuccess: () => MachineTerminalsMessage.Closed(),
						onFailure: (reason: string) => MachineTerminalsMessage.Refused({ reason }),
					}),
				),
			)
		return MachineTerminalsMessage.match(message, {
			PickedTab: ({ value }) => $.emit(shows(value === AGENT ? null : value)),
			PickedNew: ({ value }) =>
				$.evolve({ error: null }).run(
					OpenTerminal.make({
						session,
						tool: value === "claude-code" || value === "codex" ? value : null,
					}).pipe(
						Command.match({
							onSuccess: (id) => MachineTerminalsMessage.Opened({ id }),
							onFailure: (reason: string) => MachineTerminalsMessage.Refused({ reason }),
						}),
					),
				),
			Opened: ({ id }) => $.emit(shows(id)),
			AskedClose: ({ id }) =>
				// one that never started has nothing in it to lose
				terminals.find((each) => each.id === id)?.state === "failed"
					? close(id)
					: $.evolve({ closing: id }),
			CanceledClose: () => $.evolve({ closing: null }),
			ConfirmedClose: () => ($.model.closing === null ? $.model : close($.model.closing)),
			Closed: () => $.model,
			Refused: ({ reason }) => $.evolve({ error: reason }),
		})
	},
	view: (h, model) => {
		const { agent, terminals, setup, run, picked, opens, closes } = h.props
		const shown = terminals.find((each) => each.id === picked)
		const asked = terminals.find((each) => each.id === model.closing)
		return h.div.attrs(sx(styles.root)).children(
			h.div.attrs(sx(styles.row)).children(
				h.div.attrs(sx(styles.scroll)).children(
					PillRow(h, {
						key: "tabs",
						label: "Terminals",
						value:
							(setup && picked === SETUP_TAB) || (run !== null && picked === run)
								? picked
								: (shown?.id ?? AGENT),
						options: [
							{ value: AGENT, label: agent, icon: "bot" },
							...terminals.map((each) => ({
								value: each.id,
								label: tabWords(each),
								icon: each.tool === null ? ("terminal" as const) : ("bot" as const),
							})),
							...(run === null ? [] : [{ value: run, label: "Run", icon: "terminal" as const }]),
							...(setup ? [{ value: SETUP_TAB, label: "Setup", icon: "terminal" as const }] : []),
						],
						onChange: (value) => MachineTerminalsMessage.PickedTab({ value }),
					}),
				),
				closes &&
					shown !== undefined &&
					!shown.closing &&
					Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
						.attrs({ "aria-label": `Close ${shown.title}`, title: `Close ${shown.title}` })
						.on("click", MachineTerminalsMessage.AskedClose({ id: shown.id }))
						.children(FrameIcon(h, "close", 14)),
				opens &&
					Menu(h, {
						key: "new",
						props: {
							label: "New terminal",
							iconOnly: true,
							icon: "plus",
							size: "xs",
							emphasis: "ghost",
							quiet: true,
							disabled: terminals.length >= TERMINALS_A_SESSION,
							entries: [
								{ _tag: "Label", label: "Your team can watch this terminal." },
								{ _tag: "Item", value: "shell", label: "Terminal" },
								{ _tag: "Separator" },
								{ _tag: "Label", label: "Another agent" },
								{ _tag: "Item", value: "claude-code", label: harnessLabel("claude-code") },
								{ _tag: "Item", value: "codex", label: harnessLabel("codex") },
							],
						},
						onEmit: only({
							RequestedPick: ({ value }) => MachineTerminalsMessage.PickedNew({ value }),
						}),
					}),
			),
			model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
			ConfirmDialog(h, {
				key: "close-terminal",
				open: asked !== undefined,
				title: `Close ${asked?.title ?? "this terminal"}?`,
				description: "What runs in it stops, and what it shows is gone. The session goes on.",
				confirmLabel: "Close terminal",
				onCancel: MachineTerminalsMessage.CanceledClose(),
				onConfirm: MachineTerminalsMessage.ConfirmedClose(),
			}),
		)
	},
})
