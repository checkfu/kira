import { LIST_FIELD_KEYS } from "../fields.ts"
import { keyFor } from "../ui/uicontext/components/OwnKeys.ts"
import type { OwnKeys } from "../ui/uicontext/components/OwnKeys.ts"

// The keys of an issue's page, as one table: the page binds each row and the keys sheet lists each
// row's words, so a key cannot be bound there without being listed.

type Field = (typeof LIST_FIELD_KEYS)[number]["field"]

/** The fields the issue keys open, as the keys sheet names them. */
export const FIELD_NAMES: Readonly<Record<Field, string>> = {
	status: "status",
	priority: "priority",
	assignee: "assignee",
	project: "project",
	labels: "labels",
}

/** Opens the Filter menu of whichever list is open: issues, projects, a table's rows. */
export const FILTER_KEY = { id: "list.filter", key: "f" } as const

/** That key as this person has it, as the Filter button says it. */
export const filterKey = (own: OwnKeys | undefined) =>
	keyFor(own, FILTER_KEY.id, FILTER_KEY.key).toUpperCase()

/** Starts a new issue, from any page but a canvas. */
export const NEW_ISSUE_KEY = { id: "app.new-issue", key: "c" } as const

/**
 * The keys of an issue list itself, beside its rows' keys (j, k, x and the field keys): the list
 * binds each row and the keys sheet lists each row's words.
 */
export const ISSUE_LIST_KEYS = [{ ...FILTER_KEY, does: "Filter the list" }] as const

/** What an issue in Triage can become, each with its key, in the order its bar offers them. */
export const TRIAGE_MOVES = [
	{
		id: "triage.accept",
		key: "1",
		move: "accept",
		label: "Accept",
		does: "Into the backlog",
		says: "In Triage: accept it into the backlog",
	},
	{
		id: "triage.decline",
		key: "2",
		move: "decline",
		label: "Decline",
		does: "Canceled",
		says: "In Triage: decline it",
	},
	{
		id: "triage.duplicate",
		key: "3",
		move: "duplicate",
		label: "Mark duplicate",
		does: "Of another issue",
		says: "In Triage: mark it a duplicate",
	},
] as const

/** What a key on an issue's page asks the page for. */
type IssueKeyAct =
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
	/** names it for a person who changes the key; Escape has none */
	readonly id?: string
	readonly key: string
	readonly does: string
	readonly act: IssueKeyAct
	readonly edits: boolean
}> = [
	...LIST_FIELD_KEYS.map(({ id, key, field }) => ({
		id,
		key,
		does: `Change its ${FIELD_NAMES[field]}`,
		act: { _tag: "Field", field } as const,
		edits: true,
	})),
	// out of Triage, as its bar offers them; on an issue not in Triage they do nothing
	...TRIAGE_MOVES.map(({ id, key, move, says }) => ({
		id,
		key,
		does: says,
		act: { _tag: "Triage", move } as const,
		edits: true,
	})),
	// only where it stands in a list: the one it was opened from, or its project's
	{
		id: "move.next",
		key: "j",
		does: "Next issue in the list",
		act: { _tag: "Step", by: 1 },
		edits: false,
	},
	{
		id: "move.previous",
		key: "k",
		does: "Previous issue in the list",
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
