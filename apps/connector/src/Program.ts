import type { Terminal } from "./Core.ts"

// Which program runs in a session's terminal. The core keeps one that is lost (the machine started
// again, say) and brings it back in place: the same address and the same labels, with another program
// in it, which is the agent taken up again or only a shell. So a terminal with a session's label is
// not yet the agent a message was written for. The program's number is written on its terminal when
// it is started, and read against the one running there: this connector may have started again since.

/** The number of the program kira was last told of, on its terminal. */
const PROGRAM_LABEL = "kira.program"
/** On a terminal whose program is not known to be the one it was started with. */
const REPLACED_LABEL = "kira.replaced"

/** What to write on a terminal just started; null when its program has no number yet. */
export const startedAs = ({ pid }: Terminal): Record<string, string> | null =>
	pid === null || pid === undefined ? null : { [PROGRAM_LABEL]: String(pid) }

/** What to write on one whose other program kira was told of. */
export const replacedAs = (terminal: Terminal): Record<string, string> | null => {
	const started = startedAs(terminal)
	return started === null ? null : { ...started, [REPLACED_LABEL]: "yes" }
}

/** Whether the program kira knows of is the one running there. No when nobody can say. */
export const isKnown = ({ pid, labels }: Terminal): boolean =>
	pid !== null && pid !== undefined && labels?.[PROGRAM_LABEL] === String(pid)

const saysNothing = ({ status }: Terminal) => status === null || status === undefined

/** Whether another program took the place of the one it was started with, and says nothing of how it stands. */
export const isSilentOther = (terminal: Terminal): boolean =>
	terminal.labels?.[REPLACED_LABEL] !== undefined && saysNothing(terminal)

/**
 * Whether what runs there may be no agent at all: not the program it was started with, as far as is
 * known, and saying nothing of how it stands. Words typed into a shell are run.
 */
export const mayBeShell = (terminal: Terminal): boolean =>
	isSilentOther(terminal) || (!isKnown(terminal) && saysNothing(terminal))
