import { readPaths } from "@kira/board/SentWith"
import type { SentFile } from "@kira/board/SentWith"
import { isAtRest } from "@kira/board/CodeSessions"
import type { CodeSession } from "@kira/board/CodeSessions"
import type { Turn } from "./CodeRun.ts"
import { codeAfterHref } from "./routes.ts"

// Going on from a session in a new one: with another agent, or in another place. The new one is told what
// was said in the first and, on the same machine, works in its folder (GoesOn in the board's words).
//
// Sessions begun before that were told of the one they carried on in lines kira wrote after what their
// person asked. Those lines are still read here: they link back, and are not shown as the person's.

/** What `carryOnOf` goes by. */
export interface CarryOnFacts {
	readonly session: Pick<CodeSession, "id" | "owner" | "archived" | "life">
	/** who is looking; undefined before they are read */
	readonly me: string | undefined
	/** the session that went on from it last */
	readonly wentOnIn: { readonly here: boolean } | null
}

/**
 * Whether its person can go on from a session elsewhere: offered, with where that starts; or not. Only
 * its owner's to do, only while no agent is at work in it, and not once another has its folder.
 */
export type CarryOn =
	| { readonly _tag: "None" }
	| { readonly _tag: "Offered"; readonly href: string }

export const carryOnOf = ({ session, me, wentOnIn }: CarryOnFacts): CarryOn =>
	session.owner === me && !session.archived && isAtRest(session.life) && wentOnIn?.here !== true
		? { _tag: "Offered", href: codeAfterHref(session.id) }
		: { _tag: "None" }

/**
 * What the field starts with: what the first was asked, where it never did that, and nothing where it
 * did, since what comes next only its person knows.
 */
export const askedAgain = ({
	life,
	endedWhy,
	prompt,
}: Pick<CodeSession, "life" | "endedWhy" | "prompt">): string =>
	prompt !== null &&
	(life._tag === "NotStarted" ||
		(endedWhy !== null && endedWhy !== "finished" && endedWhy !== "stopped"))
		? askedFirst(prompt)
		: ""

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
