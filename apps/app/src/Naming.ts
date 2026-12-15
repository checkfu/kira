import type { DocListed } from "@kira/board/Docs"
import type { IssueListed } from "@kira/board/Issues"
import type { ProjectListed } from "@kira/board/Projects"
import { AsyncResult } from "effect/reactivity"
import { Schema } from "effect"
import { issueKey } from "./Issue.ts"
import type { Person } from "./Issue.ts"
import { prefixShown, valueOr } from "./kira/Selectors.ts"
import type { IssuePages, Loaded } from "./kira/Selectors.ts"
import { withIcon } from "./doc/Icon.ts"
import { docHref, projectHref } from "./routes.ts"
import { mentionMatches, namingAt, startsIn } from "./ui/uicontext/components/Mention.ts"
import type { Naming } from "./ui/uicontext/components/Mention.ts"
import { personOffered } from "./ui/uicontext/components/MentionMenu.ts"
import type { NameOffered } from "./ui/uicontext/components/MentionMenu.ts"

// What "@" and "#" offer wherever words are typed: people, issues, docs and projects, in one list.
// "@" has the people first, "#" the things. A person goes in by name, and anything else as words
// that link to it: a description keeps "[KIR-17](/issue/KIR-17)", as a doc does, so any markdown
// reader follows it; a message keeps the bare key, which it draws as a link itself.

/** The most of each kind offered: enough to pick from, few enough to read. */
const OFFERED = 5

/**
 * The list under a plain field: offered, with one lit, until put away; more typing offers it again.
 */
export const NameMenu = Schema.Union([
	Schema.TaggedStruct("Offered", { active: Schema.Int }),
	Schema.TaggedStruct("Dismissed", {}),
])
export type NameMenu = typeof NameMenu.Type
export const OFFERED_FIRST: NameMenu = { _tag: "Offered", active: 0 }

/** The list with the one lit moved by `by`, past either end to the other. */
export const menuMoved = (menu: NameMenu, by: number, count: number): NameMenu =>
	menu._tag === "Dismissed" || count === 0
		? menu
		: { _tag: "Offered", active: (((menu.active + by) % count) + count) % count }

/** What is being named before the caret, while its list is not put away. */
export const namingWith = (menu: NameMenu, draft: string, caret: number | null): Naming | null =>
	menu._tag === "Dismissed" ? null : namingAt(draft, caret)

/** The issues to read for the letters typed, by key or words; with none typed, the newest. */
export const issuesNamed = (query: string | null) =>
	query === null
		? undefined
		: query === ""
			? { filter: {} }
			: { filter: { text: query.slice(0, 200), archived: true } }

/** The docs to read while something is being named: all of them, as the sidebar does. */
export const docsNamed = (query: string | null) => (query === null ? undefined : { filter: {} })

/** The reads a screen that names things holds. */
export interface NamingReads {
	readonly me: Parameters<typeof prefixShown>[0]
	readonly mentioned: IssuePages
	readonly docs: Loaded<ReadonlyArray<DocListed>>
	readonly projects: Loaded<ReadonlyArray<ProjectListed>>
}

/** A title as a link's words: the brackets that would end them early left out. */
const linkTo = (title: string, href: string) => `[${title.replaceAll(/[[\]]/gu, "")}](${href})`

/** Whether an issue answers the letters typed: one read for other letters may be held a moment longer. */
const answers = (key: string, issue: IssueListed, query: string) =>
	`${key} ${issue.title}`.toLowerCase().includes(query.toLowerCase())

/** A record the letters typed name, as a picker of records shows it. */
export interface RecordNamed {
	readonly type: "issue" | "doc" | "project"
	readonly id: string
	/** an issue's key; what words that link to it say */
	readonly key: string
	readonly label: string
	readonly archived: boolean
}

/**
 * The issues, docs and projects the letters typed name, those not archived first. None until the
 * issues are in, so nothing is put above what the reader is about to take.
 */
export const recordsNamed = (
	reads: NamingReads,
	query: string | null,
): ReadonlyArray<RecordNamed> => {
	if (query === null || AsyncResult.isInitial(reads.mentioned)) {
		return []
	}
	const prefix = prefixShown(reads.me)
	const waiting = AsyncResult.isWaiting(reads.mentioned)
	const issues = valueOr(reads.mentioned, [], ({ items }) => items)
		.map((issue) => ({ key: issueKey(prefix, issue), issue }))
		.filter(({ key, issue }) => !waiting || answers(key, issue, query))
		.toSorted((a, b) => Number(a.issue.archived) - Number(b.issue.archived))
		.slice(0, OFFERED)
		.map(({ key, issue }): RecordNamed => ({
			type: "issue",
			id: issue.id,
			key,
			label: `${key} ${issue.title}`,
			archived: issue.archived,
		}))
	const docs = valueOr(reads.docs, [], (all) => all)
		.filter((doc) => doc.kind === "doc" && !doc.archived && startsIn(doc.title, query))
		.slice(0, OFFERED)
		.map((doc): RecordNamed => {
			const title = doc.title.trim() === "" ? "Untitled" : doc.title
			return {
				type: "doc",
				id: doc.id,
				key: title,
				label: withIcon(doc.icon, title),
				archived: false,
			}
		})
	const projects = valueOr(reads.projects, [], (all) => all)
		.filter((project) => !project.archived && startsIn(project.title, query))
		.slice(0, OFFERED)
		.map((project): RecordNamed => ({
			type: "project",
			id: project.id,
			key: project.title,
			label: project.title,
			archived: false,
		}))
	return [...issues, ...docs, ...projects]
}

/** The same, as "@" and "#" offer them where words are typed. */
export const thingsNamed = (
	reads: NamingReads,
	query: string | null,
	/** how an issue goes in: as a link, or as its key where keys are drawn as links */
	issuesAs: "link" | "key",
): ReadonlyArray<NameOffered> => {
	const offered: Readonly<Record<RecordNamed["type"], (record: RecordNamed) => NameOffered>> = {
		issue: ({ key, label, archived }) => ({
			id: key,
			group: "Issues",
			label,
			...(archived ? { detail: "Archived" } : {}),
			figure: { _tag: "Icon", name: "issues" },
			text: issuesAs === "key" ? key : linkTo(key, `/issue/${key}`),
		}),
		doc: ({ id, key, label }) => ({
			id,
			group: "Docs",
			label,
			figure: { _tag: "Icon", name: "doc" },
			text: linkTo(key, docHref(id)),
		}),
		project: ({ id, key, label }) => ({
			id,
			group: "Projects",
			label,
			figure: { _tag: "Icon", name: "cube" },
			text: linkTo(key, projectHref(id)),
		}),
	}
	return recordsNamed(reads, query).map((record) => offered[record.type](record))
}

/** All that a description offers for what is being named in it: none when nothing is. */
export const offeredIn = (
	reads: NamingReads,
	people: ReadonlyArray<Person>,
	naming: Naming | null,
): ReadonlyArray<NameOffered> => {
	if (naming === null) {
		return []
	}
	const members = mentionMatches(
		people.flatMap((person) =>
			person.state === "active"
				? [{ id: person.email, name: person.name, kind: "person" as const }]
				: [],
		),
		naming.query,
	).map(personOffered)
	const things = thingsNamed(reads, naming.query, "link")
	return naming.mark === "#" ? [...things, ...members] : [...members, ...things]
}
