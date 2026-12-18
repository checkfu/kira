import type { CodeSession, CodeSessionListed } from "@kira/board/CodeSessions"
import type { MachineListed } from "@kira/board/Machines"
import type { Html } from "effect/ui/html"
import { ConfirmDialog } from "./ui/uicontext/components/Dialog.ts"

// Asking before a session that still has terminals open on a machine is archived. Only a session
// from the days of terminals has any (the life `Terminal`): an agent that is not in one is archived
// at once.

/**
 * What archiving a session does on its machine, with how many terminals close: its agent's and the
 * `others`.
 */
const closesWords = (machine: string, up: boolean, others: number): string =>
	`Its agent stops and ${others === 0 ? "its terminal closes" : `all ${others + 1} of its terminals close`} on ${machine}${up ? "" : ", once that machine is back"}.`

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
