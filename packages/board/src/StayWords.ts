/**
 * What came of an archived session's worktree on its machine: why it stayed or did not come back
 * whole, and how its project's archive script went, in the words its machine's output and the session's page share.
 *
 * Imports nothing, like MachineWords.ts: the connector takes the words through the wire, never the board.
 */
const STAY_WORDS = {
	unread: "git could not read it",
	locked: "it is locked",
	half_done: "a merge or a rebase is half done in it",
	partial: "only a part of its repository is checked out in it",
	worktree_inside: "there is another folder in it",
	repository_inside: "there is another repository in it",
	loose_files: "there are files in its folder that are in none of its repositories",
	filtered: "git changes some of its files as it saves them",
	staged_unsaved: "git could not save what is staged in it",
	files_unsaved: "git could not save its files",
	ignored_unread: "git could not say which files it ignores in it",
	ignored_large: "the files git ignores in it take more than 500 MB",
	changed: "something in it changed while it was saved, or could not be saved",
	folder_left: "its folder could not be removed",
	unwritten: "what was saved of it could not be written down",
	lost: "what was saved of it is no longer in its repository",
	unmade: "git could not make its folder again",
	not_all_back: "not all of its files could be put back",
} as const
export type Stay = keyof typeof STAY_WORDS

/** The words for a reason; a machine newer than this page may say one it does not know. */
export const stayWords = (why: string): string =>
	new Map<string, string>(Object.entries(STAY_WORDS)).get(why) ?? "it could not be saved whole"

/** What came of a project's archive script, run before a worktree is saved. */
const SCRIPT_WORDS = {
	ran: "Its project's archive script ran first.",
	failed: "Its project's archive script ran first and failed.",
	timed_out: "Its project's archive script ran first and was stopped after two minutes.",
	not_allowed:
		"Its project's archive script did not run: the machine's owner has not allowed it there.",
} as const
export type ScriptEnd = keyof typeof SCRIPT_WORDS

export const scriptWords = (end: string): string =>
	new Map<string, string>(Object.entries(SCRIPT_WORDS)).get(end) ??
	"Its project has an archive script."
