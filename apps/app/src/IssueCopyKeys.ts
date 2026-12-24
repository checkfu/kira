import type { Issue } from "./Issue.ts"
import { issueKey } from "./Issue.ts"
import { linkCopied } from "./Clipboard.ts"
import { issueBranchName, issueHref } from "./routes.ts"

// What an issue can be copied as, and the key of each, as one table: the issue's page and its list
// bind each row, the Actions palette and the ⋯ menu offer each, and the keys sheet lists each row's
// words, so a copy cannot be bound without being listed, or put on the clipboard in two ways.

export type IssueCopy = "link" | "id" | "branch"

export const ISSUE_COPIES = [
	{
		id: "copy-link",
		shortcut: "issue.copy-link",
		copy: "link",
		label: "Copy issue link",
		does: "Copy the issue's link",
		/** the key, as the keys sheet and the list's actions write it: ⌘⇧U, U for URL */
		keys: "mod+shift+u",
		key: "u",
	},
	{
		id: "copy-id",
		shortcut: "issue.copy-id",
		copy: "id",
		label: "Copy issue ID",
		does: "Copy the issue's ID",
		keys: "mod+shift+i",
		key: "i",
	},
	{
		id: "copy-branch",
		shortcut: "issue.copy-branch",
		copy: "branch",
		label: "Copy git branch name",
		does: "Copy the issue's git branch name",
		keys: "mod+shift+b",
		key: "b",
	},
] as const satisfies ReadonlyArray<{
	readonly id: string
	/** names its key for a person who changes it (OwnKeys.ts) */
	readonly shortcut: string
	readonly copy: IssueCopy
	readonly label: string
	readonly does: string
	readonly keys: string
	readonly key: string
}>

/** The copy a list action is, by its id, or none. */
export const copyOfAction = (action: string): IssueCopy | undefined =>
	ISSUE_COPIES.find((each) => each.id === action)?.copy

/** What a copy puts on the clipboard, and what the notice says: the one place all of them are made. */
export const copying = (
	what: IssueCopy,
	prefix: string,
	issue: Pick<Issue, "number" | "title">,
) => {
	const key = issueKey(prefix, issue)
	switch (what) {
		case "link":
			return { text: issueHref(prefix, issue), here: true, title: linkCopied(key) }
		case "id":
			return { text: key, title: `Copied ${key}` }
		case "branch":
			return {
				text: issueBranchName(prefix, issue),
				title: `Copied the branch name for ${key}`,
			}
	}
}
