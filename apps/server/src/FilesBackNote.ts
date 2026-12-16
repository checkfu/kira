// What a hosted session's agent is told when its person puts its files back, or undoes that: the
// words, and the reading of them from what the host keeps. Both are here, so what is written and
// what is found again cannot drift apart.

/** A turn's first words, for the agent to know it by. */
const FIRST_WORDS = 120
const wordsOf = (asked: string) => {
	const line = asked.trim().split("\n")[0]?.trim() ?? ""
	return line.length > FIRST_WORDS ? `${line.slice(0, FIRST_WORDS - 1).trimEnd()}…` : line
}

/** What the agent is told: context for its next turn, and nothing for it to answer now. */
export const backWords = (asked: string, at: string) =>
	`At ${at} your person put the files in /workspace back to how they were before the turn that began ${JSON.stringify(wordsOf(asked))}. ` +
	"What you changed in that turn and after it is no longer in the files, though this conversation still tells of it. " +
	"Anything already pushed is still pushed. Read a file again before you rely on what it held."
export const undoneWords = (at: string) =>
	`At ${at} your person undid that: the files in /workspace are again as they were before they were put back.`

const PUT_BACK =
	/^At \S+ your person put the files in \/workspace back to how they were before the turn that began ("(?:[^"\\]|\\.)*")\. /
const UNDONE = /^At \S+ your person undid that: /

/** What a note of the session says of its files: put back to before a turn that began so, or put again as they were. */
export type FilesBackNote =
	| { readonly _tag: "PutBack"; readonly asked: string }
	| { readonly _tag: "Undone" }

/** The note a text is, or null when it is no note of this kind. */
export const putBackNote = (text: string): FilesBackNote | null => {
	const put = PUT_BACK.exec(text)
	if (put?.[1] !== undefined) {
		try {
			const asked: unknown = JSON.parse(put[1])
			return typeof asked === "string" ? { _tag: "PutBack", asked } : null
		} catch {
			return null
		}
	}
	return UNDONE.test(text) ? { _tag: "Undone" } : null
}
