import { FolderPath } from "@kira/board/MachineArranging"
import { repoName } from "@kira/board/Projects"
import { Schema } from "effect"

// What a folder on a machine is said to be, where more than one page says it: why one will not do,
// what a path looks like, and where a clone of a repository is put when its person leaves that to
// the machine (the connector's own choice: Arranging.ts).

/** Why a folder can't be used, in words. */
export const FAULTS = {
	missing: "There is no such folder on this machine.",
	no_repository: "That folder is not in a git repository.",
	clone_failed: "This machine could not clone that repository.",
	no_access:
		"This machine could not open that repository. The address may be wrong, or the repository is private and git here has no sign-in for it.",
	other_repo: "That folder is for another repo.",
	not_kept:
		"This machine could not read or write the file it keeps this in (folders.json or agents.json, beside its sign-in). Nothing was changed.",
	bot_here: "This bot still runs on this machine. Nothing was deleted.",
	not_deleted:
		"This machine could not delete all of that folder. Delete what is left there yourself, or try again.",
} as const

export const PATH_WORDS = "A folder starts with / or ~/."

export const isPath = Schema.is(FolderPath)

/** Where a machine puts a clone of a repository when it is asked to: ~/kira-code/<owner>/<repo>. */
export const cloneFolder = (repo: string): string => `~/kira-code/${repoName(repo)}`
