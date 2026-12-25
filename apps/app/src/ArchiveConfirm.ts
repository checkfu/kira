import { whereRuns } from "@kira/board/CodeSessions"
import type { CodeSession } from "@kira/board/CodeSessions"
import type { MachineListed } from "@kira/board/Machines"
import type { Html } from "effect/ui/html"
import { ConfirmDialog } from "./ui/uicontext/components/Dialog.ts"

// Asking before a session that still has something running on a machine is archived: an agent, or
// the terminal of a session from the days of them (the life `Terminal`).

/** What archiving a session does on its machine. */
const closesWords = (machine: string, up: boolean, agentAlone: boolean): string =>
	`Its agent stops${agentAlone ? "" : " and its terminal closes"} on ${machine}${up ? "" : ", once that machine is back"}.`

/** Whether archiving a session closes a terminal on a machine: one that is open there. */
export const closesWhenArchived = (session: Pick<CodeSession, "machine" | "life">): boolean =>
	session.machine !== null && session.life._tag === "Terminal"

/** Asks before a session whose terminal is open is archived. Shut without one. */
export const ArchiveConfirm = <M>(
	h: Html.H<M>,
	options: {
		readonly session: Pick<CodeSession, "title" | "machine" | "harness"> | undefined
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
		description: `${closesWords(machine?.name ?? "its machine", machine?.online === true, session !== undefined && whereRuns(session) === "agent")} What it changed is kept there, and restoring the session brings it back.`,
		confirmLabel: "Archive and close",
		onCancel: options.onCancel,
		onConfirm: options.onConfirm,
	})
}
