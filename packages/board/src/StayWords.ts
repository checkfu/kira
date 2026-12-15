/**
 * Why the worktree of an archived session stayed on its machine, or did not come back whole, in the
 * words its machine's output and the session's page share.
 *
 * Imports nothing, like MachineWords.ts, so the connector takes the words without taking the board.
 */
const STAY_WORDS = {
	unread: "git could not read it",
	locked: "it is locked",
	half_done: "a merge or a rebase is half done in it",
	partial: "only a part of its repository is checked out in it",
	worktree_inside: "there is another worktree in it",
	repository_inside: "there is another repository in it",
	filtered: "git changes some of its files as it saves them",
	staged_unsaved: "git could not save what is staged in it",
	files_unsaved: "git could not save its files",
	ignored_unread: "git could not say which files it ignores in it",
	ignored_large: "the files git ignores in it take more than 500 MB",
	changed: "something in it changed while it was saved, or could not be saved",
	folder_left: "its folder could not be removed",
	unwritten: "what was saved of it could not be written down",
	lost: "what was saved of it is no longer in its repository",
	unmade: "git could not make its worktree again",
	not_all_back: "not all of its files could be put back",
} as const
export type Stay = keyof typeof STAY_WORDS

/** The words for a reason; a machine newer than this page may say one it does not know. */
export const stayWords = (why: string): string =>
	new Map<string, string>(Object.entries(STAY_WORDS)).get(why) ?? "it could not be saved whole"
