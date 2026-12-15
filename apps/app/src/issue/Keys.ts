import { ISSUE_KEYS } from "../fields.ts"

// The keys of an issue's page, as one table: the page binds each row and the keys sheet lists each
// row's words, so a key cannot be bound there without being listed.

/**
 * The field keys an issue's page has beyond a list's: a list's rows take no labels by key, so L is
 * the page's alone.
 */
const PAGE_FIELD_KEYS = [{ key: "l", field: "labels" }] as const

type Field = (typeof ISSUE_KEYS)[number]["field"] | (typeof PAGE_FIELD_KEYS)[number]["field"]

/** The fields the issue keys open, as the keys sheet names them. */
export const FIELD_NAMES: Readonly<Record<Field, string>> = {
	status: "status",
	priority: "priority",
	assignee: "assignee",
	project: "project",
	labels: "labels",
}

/**
 * The keys of an issue list itself, beside its rows' keys (j, k, x and the field keys): the list
 * binds each row and the keys sheet lists each row's words.
 */
export const ISSUE_LIST_KEYS = [{ key: "f", does: "Filter the list" }] as const

/** What an issue in Triage can become, each with its key, in the order its bar offers them. */
export const TRIAGE_MOVES = [
	{
		key: "1",
		move: "accept",
		label: "Accept",
		does: "Into the backlog",
		says: "In Triage: accept it into the backlog",
	},
	{
		key: "2",
		move: "decline",
		label: "Decline",
		does: "Canceled",
		says: "In Triage: decline it",
	},
	{
		key: "3",
		move: "duplicate",
		label: "Mark duplicate",
		does: "Of another issue",
		says: "In Triage: mark it a duplicate",
	},
] as const

/** What a key on an issue's page asks the page for. */
export type IssueKeyAct =
	| { readonly _tag: "Field"; readonly field: Field }
	| { readonly _tag: "Triage"; readonly move: (typeof TRIAGE_MOVES)[number]["move"] }
	/** to the next issue, or the one before, of the list it was opened from */
	| { readonly _tag: "Step"; readonly by: 1 | -1 }
	| { readonly _tag: "Escape" }

/**
 * Every key an issue's page binds, with what the keys sheet says it does. `edits` is whether the
 * key changes the issue (or opens what changes it): an archived issue's page binds none of those,
 * only the keys that read or move.
 */
export const ISSUE_PAGE_KEYS: ReadonlyArray<{
	readonly key: string
	readonly does: string
	readonly act: IssueKeyAct
	readonly edits: boolean
}> = [
	...[...ISSUE_KEYS, ...PAGE_FIELD_KEYS].map(({ key, field }) => ({
		key,
		does: `Change its ${FIELD_NAMES[field]}`,
		act: { _tag: "Field", field } as const,
		edits: true,
	})),
	// out of Triage, as its bar offers them; on an issue not in Triage they do nothing
	...TRIAGE_MOVES.map(({ key, move, says }) => ({
		key,
		does: says,
		act: { _tag: "Triage", move } as const,
		edits: true,
	})),
	// only where it was opened from a list: anywhere else they are no keys of the page's
	{
		key: "j",
		does: "Next issue in the list you opened it from",
		act: { _tag: "Step", by: 1 },
		edits: false,
	},
	{
		key: "k",
		does: "Previous issue in the list you opened it from",
		act: { _tag: "Step", by: -1 },
		edits: false,
	},
	{
		key: "Escape",
		does: "Back to where you opened it from",
		act: { _tag: "Escape" },
		edits: false,
	},
]
