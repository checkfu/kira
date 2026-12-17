import { readPaths } from "@kira/board/SentWith"
import type { SentFile } from "@kira/board/SentWith"
import type { CodeSession, EndedWhy } from "@kira/board/CodeSessions"
import type { Turn } from "./CodeRun.ts"
import { codeAfterHref } from "./routes.ts"

// Carrying a session on in a new one. A session on the host that is over hears nothing more:
// its workspace there is gone, and what is left of its work is whatever it pushed. A new
// session can go on from that. It is told, after what its person asks, which session it
// carries on, how that one ended and where its work was; and those same lines, which kira
// writes and reads, are how the new session's page links back to the earlier one. Nothing
// new is stored for it.

/** What `carryOnOf` goes by. */
export interface CarryOnFacts {
	readonly session: Pick<CodeSession, "id" | "owner" | "machine" | "prompt"> & {
		readonly life: { readonly _tag: CodeSession["life"]["_tag"] }
	}
	/** who is looking; undefined before they are read */
	readonly me: string | undefined
}

/**
 * Whether a session can be carried on from its page: offered, with where that starts; or not.
 * Only its owner, since what it was asked is theirs to ask again; only one on the host that
 * is over; and only one that was asked something.
 */
export type CarryOn =
	| { readonly _tag: "None" }
	| { readonly _tag: "Offered"; readonly href: string }

export const carryOnOf = ({ session, me }: CarryOnFacts): CarryOn =>
	session.owner === me &&
	session.machine === null &&
	session.prompt !== null &&
	(session.life._tag === "Ended" || session.life._tag === "Closed")
		? { _tag: "Offered", href: codeAfterHref(session.id) }
		: { _tag: "None" }

/** The earlier session, as the new one is told of it. */
export interface Earlier {
	readonly id: string
	readonly title: string
	readonly endedWhy: EndedWhy | null
	/** the branch its work was on; null when its project had no repository */
	readonly branch: string | null
	/** its newest pull request, when the code host told of one */
	readonly pull: { readonly number: number; readonly url: string } | null
}

const ENDED: Readonly<Record<EndedWhy, string>> = {
	finished: "finished",
	failed: "failed before it finished",
	stopped: "was stopped",
	at_budget: "ran out of budget",
	timed_out: "ran out of time",
	refused: "was refused",
	unanswered: "stopped waiting for approval that never came",
}

/** Where the lines about the earlier session begin, after what the person asks. */
const RULE = "\n\n---\n"
const OPENING = "This carries on from an earlier session, "

/**
 * What a new session is told of the one it carries on, after what its person asks: which it
 * was, how it ended, and where its work was. The host starts every session on a branch of its
 * own, so the new one is told to begin from the earlier branch, if that was pushed.
 */
export const carryOnPreface = (earlier: Earlier): string =>
	[
		`${RULE}${OPENING}"${earlier.title}" (${earlier.id}), which ${
			earlier.endedWhy === null ? "ended" : ENDED[earlier.endedWhy]
		}.`,
		earlier.branch === null
			? "It had no repository, so nothing of its work was kept: begin again from what is asked above."
			: `Its work was on the branch ${earlier.branch}${
					earlier.pull === null
						? ""
						: `, in pull request #${earlier.pull.number} (${earlier.pull.url})`
				}. If that branch is on the repository, begin your own branch from it and go on from what is there. If it is not there, that work was never pushed and is gone: begin again from what is asked above.`,
	].join("\n")

/** The last of those openings in a prompt: where what the person asked ends. */
const READ =
	/\n\n---\nThis carries on from an earlier session, "(.*)" \(([A-Za-z0-9_-]+)\), which [^\n]*\n[^\n]*$/u

/** The session a prompt says it carries on, by the lines kira wrote after what was asked. */
export const carriedFrom = (
	prompt: string | null,
): { readonly id: string; readonly title: string } | null => {
	const found = prompt === null ? null : READ.exec(prompt)
	const [, title, id] = found ?? []
	return title === undefined || id === undefined ? null : { id, title }
}

/** What its person asked, without the lines about an earlier session. */
export const askedFirst = (prompt: string): string => {
	const found = READ.exec(prompt)
	return found === null ? prompt : prompt.slice(0, found.index)
}

/**
 * A session's first message as its person sent it: its words, without what it was told of an earlier
 * session, and its files. Those of one from before files went beside the words are named under them.
 */
export const firstAsked = (
	prompt: string,
	files: ReadonlyArray<SentFile> | undefined,
): Pick<Turn, "prompt" | "files"> => {
	const said = readPaths(askedFirst(prompt))
	const sent = files ?? said.files
	return { prompt: said.text, ...(sent.length === 0 ? {} : { files: sent }) }
}
