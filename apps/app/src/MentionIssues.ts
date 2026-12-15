import type { Actor } from "./ui/uicontext/components/domain/Actor.ts"
import { insertMention, mentionQuery } from "./ui/uicontext/components/Mention.ts"
import { issueKey } from "./Issue.ts"

// An "@" in a description offers issues beside people: by key ("@KIR-17") or by words ("@merging").
// The doc editor's "@" does the same, and an issue is kept as the same link, "[KIR-17](/issue/KIR-17)",
// so any markdown reader follows it. The words after the "@" are what the issues are searched by.

/** An issue "@" offers: its key, title and whether it is archived. */
export interface MentionedIssue {
	readonly key: string
	readonly title: string
	readonly archived: boolean
}

/** The issues most offered under the people: enough to pick from, few enough to read. */
const OFFERED = 5

/** What to search issues for: the "@words" before the caret; none when there are none yet. */
export const issueSearchFor = (draft: string, caret: number | null): string | null => {
	const query = mentionQuery(draft, caret)?.trim() ?? ""
	return query === "" ? null : query
}

/** The read's arguments for an "@" being typed; none reads nothing. */
export const issueSearch = (draft: string, caret: number | null) => {
	const text = issueSearchFor(draft, caret)
	return text === null ? undefined : { filter: { text, archived: true } }
}

/** The issues a read answered, as "@" offers them: those not archived first. */
export const mentionedIssues = (
	prefix: string,
	issues: ReadonlyArray<{
		readonly number: number
		readonly title: string
		readonly archived: boolean
	}>,
): ReadonlyArray<MentionedIssue> =>
	issues
		.toSorted((a, b) => Number(a.archived) - Number(b.archived))
		.slice(0, OFFERED)
		.map((issue) => ({
			key: issueKey(prefix, issue),
			title: issue.title,
			archived: issue.archived,
		}))

/** The draft with the "@words" before the caret put right: the issue, as its link, and the caret after it. */
export const insertIssue = (draft: string, caret: number | null, issue: MentionedIssue) => {
	const at = Math.min(caret ?? draft.length, draft.length)
	const before = draft
		.slice(0, at)
		.replace(/@([\p{L}\p{N}_.-]*)$/u, `[${issue.key}](/issue/${issue.key}) `)
	const after = draft.slice(at)
	return { text: before + (after.startsWith(" ") ? after.slice(1) : after), caret: before.length }
}

/** One thing "@" offers: who or what it is, and the words a description becomes when it is taken. */
export interface Offered {
	readonly id: string
	readonly label: string
	readonly insert: (
		draft: string,
		caret: number | null,
	) => { readonly text: string; readonly caret: number }
}

/** The people, then the issues, an "@" before the caret offers. */
export const offeredFor = (
	people: ReadonlyArray<Actor>,
	issues: ReadonlyArray<MentionedIssue>,
): ReadonlyArray<Offered> => [
	...people.map((actor) => ({
		id: actor.id,
		label: actor.name,
		insert: (draft: string, caret: number | null) => insertMention(draft, caret, actor),
	})),
	...issues.map((issue) => ({
		id: issue.key,
		label: `${issue.key} ${issue.title}${issue.archived ? " (archived)" : ""}`,
		insert: (draft: string, caret: number | null) => insertIssue(draft, caret, issue),
	})),
]
