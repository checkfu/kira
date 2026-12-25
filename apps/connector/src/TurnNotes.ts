/** A commit its person made from kira: its short name and its first line. */
export interface PersonsCommit {
	readonly name: string
	readonly subject: string
}

// Said to an agent ahead of its person's next words, and never shown: what its person did to its files
// from kira since its last turn, which nothing in its own conversation tells of.

export const FILES_PUT_BACK =
	"[From kira, not your person: they put files in this folder back to how they were earlier, after your last turn. What you wrote may be gone, though this conversation still tells of it. Commits were left alone. Read a file again before you change it, and don't redo that work unless they ask.]"

/** Said to the agent of a session made from a turn of another, ahead of its first words. */
export const forkedNote = (soFar: string): string =>
	[
		"[From kira, not your person: this session was made from an earlier one, to go on from there another way. The files in this folder are as they were at that point, on a branch of your own; the earlier session keeps its own folder and branch, so leave those alone. The conversation until then is below, for you to know what was done. Answer only the message after it.]",
		soFar,
		"[That is the end of the earlier conversation. Your person's message follows.]",
	].join("\n\n")

/** Said to the agent that runs a bot, ahead of the first words of its session: which bot it is, from kira. */
export const botNote = (about: string): string =>
	[
		"[From kira, not your person: this is who you are in this conversation, and how you work in it. Keep to it for all of it.]",
		about,
		"[That is the end of it. Your person's message follows.]",
	].join("\n\n")

/** The most commits or files named; the rest are counted. */
const NAMED_MOST = 10

export const editedNote = (names: ReadonlyArray<string>): string => {
	const named = names.slice(0, NAMED_MOST).map((name) => JSON.stringify(name))
	const more = names.length - named.length
	return `[From kira, not your person: since your last turn they changed files in this folder themselves: ${named.join(", ")}${more > 0 ? ` and ${more} more` : ""}. Read a file again before you change it, and keep what they wrote unless they ask.]`
}

export const committedNote = (commits: ReadonlyArray<PersonsCommit>): string => {
	const named = commits
		.slice(0, NAMED_MOST)
		.map(({ name, subject }) => `${name} ${JSON.stringify(subject.slice(0, 120))}`)
	const more = commits.length - named.length
	return `[From kira, not your person: since your last turn they committed files on this branch themselves: ${named.join(", ")}${more > 0 ? ` and ${more} more` : ""}. Those changes are committed already, so don't commit them again.]`
}

/** What its person did to a session's files from kira since its agent's last turn. */
export interface SinceTurn {
	/** they put files back, and those are not again as that turn left them */
	readonly putBack: boolean
	/** the files they wrote, by name */
	readonly edited: ReadonlyArray<string>
	readonly commits: ReadonlyArray<PersonsCommit>
}

export const turnNotes = ({ putBack, edited, commits }: SinceTurn): ReadonlyArray<string> => [
	...(putBack ? [FILES_PUT_BACK] : []),
	...(edited.length === 0 ? [] : [editedNote(edited)]),
	...(commits.length === 0 ? [] : [committedNote(commits)]),
]
