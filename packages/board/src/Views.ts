import { Effect, Schema } from "effect"
import { ViewGrouping, ViewGroupingRead } from "./IssueGroups.ts"
import { ViewLayout } from "./IssueLayouts.ts"
import { ViewOrdering } from "./IssueOrders.ts"
import { personOnly } from "./People.ts"
import type { Records, RecordType } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { any, Flag, rows, stored } from "./Sql.ts"
import type { Sql, Value } from "./Sql.ts"
import { Id, Title } from "./Values.ts"
import type { Actor } from "./Values.ts"

/** The personal Issues page's pills, as its address holds them (`?tab=created`); Assigned is the page itself. */
export const MINE_TABS = ["assigned", "created", "subscribed", "activity"] as const
export type MineTab = (typeof MINE_TABS)[number]

/** Existing personal views kept only "mine", the Assigned list. */
export const mineHome = (tab: MineTab) => (tab === "assigned" ? "mine" : `mine:${tab}`)
export const mineTab = (home: string) => MINE_TABS.find((tab) => mineHome(tab) === home)

/** How many views one person may save. */
export const VIEWS_A_PERSON = 50

/** One filter's chosen values, as the list's filter bar holds them. */
const Picks = Schema.Array(Schema.String.check(Schema.isMaxLength(200))).check(
	Schema.isMaxLength(50),
)

/**
 * What a list's filter bar has chosen, by filter. The values are the screen's own (a status, an
 * email, an id, "none"): the board keeps them as given and the list reads them back.
 */
export const ViewChosen = Schema.Struct({
	status: Picks,
	priority: Picks,
	assignee: Picks,
	delegate: Picks,
	project: Picks,
	archived: Picks,
	parent: Picks,
	outside: Picks,
	/** a view saved before labels has none */
	labels: Picks.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/** and none of these, saved before they were: who filed it, its due day, when filed and changed, words of its title */
	creator: Picks.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/** a project's member, saved after: none for a view from before */
	member: Picks.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	milestone: Picks.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	cycle: Picks.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	due: Picks.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	created: Picks.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	updated: Picks.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	title: Picks.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/** the fields turned round, "is not" */
	not: Picks.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
})
export type ViewChosen = typeof ViewChosen.Type

/** The fields a view held before the filter grew: always written, as they always were. */
const OLD_FIELDS = [
	"status",
	"priority",
	"assignee",
	"delegate",
	"project",
	"archived",
	"parent",
	"outside",
	"labels",
] as const

/**
 * A view's chosen filters as the text that is kept and compared. A field added since (who filed it,
 * the dates, the title's words, "is not") is written only when it holds something, so a view saved
 * before them has the very text it would have now, and saving changes to it is not a conflict.
 */
export const chosenText = (chosen: ViewChosen): string =>
	JSON.stringify({
		...Object.fromEntries(OLD_FIELDS.map((field) => [field, chosen[field]])),
		...Object.fromEntries(
			(
				[
					"creator",
					"member",
					"milestone",
					"cycle",
					"due",
					"created",
					"updated",
					"title",
					"not",
				] as const
			).flatMap((field) => (chosen[field].length === 0 ? [] : [[field, chosen[field]]])),
		),
	})

const ViewTab = Schema.Literals(["all", "active", "backlog"])
// How a list is laid out: the table is IssueLayouts.ts.
export { ViewLayout } from "./IssueLayouts.ts"
// What a list's rows are grouped by: null is the list's own (by status). The table is IssueGroups.ts.
export { ViewGrouping } from "./IssueGroups.ts"
// The order of a list's rows: null is the list's own (by priority, then number). The table is IssueOrders.ts.
export { ViewOrdering } from "./IssueOrders.ts"

/**
 * A view's ordering as it is read: one added since the reader's version reads as the list's own
 * (null), so a newer ordering never leaves a page, or the server after a rollback, unable to read
 * the view or the list of views it is in.
 */
const ViewOrderingRead = Schema.NullOr(ViewOrdering).pipe(
	Schema.catchDecoding(() => Effect.succeedSome(null)),
)

/**
 * How a view shows what it holds beyond its grouping and order: the properties pressed off, a
 * second grouping within each group, whether sub-issues are listed, whether a group with no rows
 * still has its heading. Every field has the value a view saved before them has.
 */
export const ViewDisplay = Schema.Struct({
	hidden: Schema.Array(Schema.String.check(Schema.isMaxLength(40))).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed([])),
	),
	subGrouping: ViewGroupingRead.pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	subIssues: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(true))),
	emptyGroups: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
})
export type ViewDisplay = typeof ViewDisplay.Type

/** What a view that says nothing of its display shows. */
export const PLAIN_DISPLAY: ViewDisplay = {
	hidden: [],
	subGrouping: null,
	subIssues: true,
	emptyGroups: false,
}

/**
 * A view's display as the text that is kept and compared: only what differs from the plain, so a
 * view that shows it plain is "{}", as every view was before there was a display to keep.
 */
export const displayText = (display: ViewDisplay): string =>
	JSON.stringify({
		...(display.hidden.length === 0 ? {} : { hidden: display.hidden }),
		...(display.subGrouping === null || display.subGrouping === "none"
			? {}
			: { subGrouping: display.subGrouping }),
		...(display.subIssues ? {} : { subIssues: false }),
		...(display.emptyGroups ? { emptyGroups: true } : {}),
	})

/** A list as someone saved it: where it is, what it filters by and how it is laid out. */
export const View = Schema.Struct({
	id: Id,
	name: Title,
	/** The list it is a view of: "all", a personal tab, or a project's id for that project's issues. */
	home: Id,
	tab: ViewTab,
	chosen: ViewChosen,
	layout: ViewLayout,
	grouping: Schema.optional(ViewGroupingRead),
	ordering: Schema.optional(ViewOrderingRead),
	/** Left out by a view from before it was kept, and by an older server: as plain. */
	display: Schema.optional(ViewDisplay),
	createdAt: Schema.Int,
	/** Who saved it. */
	owner: Schema.optional(Schema.String),
	/** Shared with the workspace: every member sees it and may change it. */
	shared: Schema.optional(Schema.Boolean),
})
export type View = typeof View.Type

export const NewView = Schema.Struct({
	...View.mapFields(({ createdAt: _, owner: _o, shared: _s, ...fields }) => fields).fields,
	// what is saved is checked: an ordering or grouping this version doesn't know is refused, not dropped
	grouping: Schema.optional(Schema.NullOr(ViewGrouping)),
	ordering: Schema.optional(Schema.NullOr(ViewOrdering)),
})
export type NewView = typeof NewView.Type

/** A view's display as stored: the text of a `ViewDisplay`. */
const readDisplay = Schema.decodeUnknownOption(Schema.fromJsonString(ViewDisplay))
const DisplayText = Schema.String.check(
	Schema.makeFilter((text: string) => readDisplay(text)._tag === "Some"),
)

/** A view's chosen filters as stored: the text of a `ViewChosen`. */
const readChosen = Schema.decodeUnknownOption(Schema.fromJsonString(ViewChosen))
const ChosenText = Schema.String.check(
	Schema.makeFilter((text: string) => readChosen(text)._tag === "Some"),
)

/** What may change on a view, and what each accepts. */
export const ViewField = Schema.Literals([
	"name",
	"tab",
	"chosen",
	"layout",
	"grouping",
	"ordering",
	"display",
])
export type ViewField = typeof ViewField.Type
const VIEW_FIELDS = {
	name: Title,
	tab: ViewTab,
	chosen: ChosenText,
	layout: ViewLayout,
	grouping: Schema.NullOr(ViewGrouping),
	ordering: Schema.NullOr(ViewOrdering),
	display: DisplayText,
} satisfies Record<ViewField, Schema.Codec<Value>>

/**
 * A shared view, as history sees it: every member may change what it shows, and each change is
 * a line anyone can undo. A view nobody shared is never changed through here.
 */
export const viewType = (sql: Sql): RecordType => ({
	name: "view",
	table: "views",
	fields: VIEW_FIELDS,
	neverPutAway: true,
	mayChange: (record, actor) => {
		personOnly("View", actor)
		if (record["shared"] !== 1 && record["owner"] !== actor.by) {
			throw refusal("NotFound")
		}
	},
	// a project's views go with it when it is purged
	belongingTo: (typeName, id) =>
		typeName === "project"
			? rows(
					sql,
					Schema.Struct({ id: Schema.String }),
					"SELECT id FROM views WHERE home = ?",
					id,
				).map((row) => row.id)
			: [],
})

const Row = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	home: Schema.String,
	tab: Schema.String,
	chosen: Schema.String,
	layout: Schema.String,
	grouping: Schema.NullOr(Schema.String),
	ordering: Schema.NullOr(Schema.String),
	display: Schema.String,
	createdAt: Schema.Int,
	owner: Schema.String,
	shared: Flag,
})
const decodeRow = Schema.decodeUnknownOption(
	Schema.Struct({
		...View.fields,
		chosen: Schema.fromJsonString(ViewChosen),
		display: Schema.fromJsonString(ViewDisplay),
	}),
)

const SELECT =
	"SELECT views.id, views.name, views.home, views.tab, views.chosen, views.layout, views.grouping, views.ordering, views.display, views.created_at AS createdAt, views.owner, views.shared FROM views"

/** The person a view is for: only people have views. */
const personOf = (actor: Actor) => {
	personOnly("View", actor)
	return actor.by
}

/**
 * Saved views: a person's own named lists. Personal state, like stars: plain rows outside
 * history, so saving, renaming or deleting one shows in nobody's activity or inbox and moves no
 * pulse. Nobody reads, renames or deletes another person's view: it answers as not there.
 *
 * Its owner may share one with the workspace. Then every member sees it and may change what it
 * shows, each change a line of history (see `viewType`); sharing, unsharing and deleting stay
 * with its owner.
 */
export const makeViews = (sql: Sql, records: Records) => {
	const mine = (id: string, person: string) =>
		any(sql, "SELECT 1 FROM views WHERE id = ? AND owner = ?", id, person)
	const Held = Schema.Struct({ shared: Flag, owner: Schema.String })
	const heldOf = (id: string) =>
		rows(sql, Held, "SELECT shared, owner FROM views WHERE id = ?", id)[0]
	return {
		/** Saves a view for the person. Sent again with the same id, it changes nothing. */
		save: (view: NewView, actor: Actor): void => {
			const person = personOf(actor)
			if (mine(view.id, person)) {
				return
			}
			if (any(sql, "SELECT 1 FROM views WHERE id = ?", view.id)) {
				throw refusal("IdTaken")
			}
			if (
				view.home !== "all" &&
				mineTab(view.home) === undefined &&
				!any(sql, "SELECT 1 FROM projects WHERE id = ?", view.home)
			) {
				throw refusal("NotFound")
			}
			if (
				any(sql, "SELECT 1 FROM views WHERE owner = ? LIMIT 1 OFFSET ?", person, VIEWS_A_PERSON - 1)
			) {
				throw refusal(
					"TooMany",
					`You have ${VIEWS_A_PERSON} saved views, which is the most one person can keep. Delete one first.`,
				)
			}
			sql.run(
				"INSERT INTO views (id, owner, name, home, tab, chosen, layout, grouping, ordering, display, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
				view.id,
				person,
				view.name,
				view.home,
				view.tab,
				// read through the schema, so a filter from before its newer fields takes their defaults
				chosenText(Schema.decodeSync(ViewChosen)(view.chosen)),
				view.layout,
				view.grouping ?? null,
				view.ordering ?? null,
				displayText(view.display ?? PLAIN_DISPLAY),
				actor.at,
				actor.at,
			)
		},
		/** Renames one of the person's views. */
		rename: (id: string, name: string, actor: Actor): void => {
			const person = personOf(actor)
			if (!mine(id, person)) {
				throw refusal("NotFound")
			}
			sql.run("UPDATE views SET name = ? WHERE id = ? AND owner = ?", name, id, person)
		},
		/** Deletes one of the person's views; a shared one's history keeps no words of it. */
		remove: (id: string, actor: Actor): void => {
			const person = personOf(actor)
			if (!mine(id, person)) {
				throw refusal("NotFound")
			}
			sql.run("DELETE FROM views WHERE id = ? AND owner = ?", id, person)
			sql.run("UPDATE changes SET was = NULL, now = NULL WHERE type = 'view' AND record = ?", id)
		},
		/** Shares one of the person's views with the workspace, or takes it back. Only its owner. */
		share: (id: string, shared: boolean, actor: Actor): void => {
			const person = personOf(actor)
			if (!mine(id, person)) {
				throw refusal("NotFound")
			}
			sql.run(
				"UPDATE views SET shared = ?, updated_at = ? WHERE id = ? AND owner = ?",
				shared ? 1 : 0,
				actor.at,
				id,
				person,
			)
		},
		/**
		 * Changes what a view shows, from `was` to `to`. A shared view's change is a line of
		 * history by whoever made it; the person's own unshared view changes as personal state.
		 * Anyone else's unshared view answers as not there.
		 */
		change: (
			id: string,
			field: ViewField,
			was: Value,
			to: Value,
			actor: Actor,
			key: string,
		): void => {
			const person = personOf(actor)
			const held = heldOf(id)
			if (held === undefined || (held.shared === 0 && held.owner !== person)) {
				throw refusal("NotFound")
			}
			if (held.shared === 1) {
				records.edit("view", id, field, was, to, actor, key)
				return
			}
			if (!Schema.is(VIEW_FIELDS[field])(to)) {
				throw refusal("BadInput", `That can't be the ${field} of a view.`)
			}
			const [now] = rows(
				sql,
				Schema.Struct({ value: Schema.NullOr(Schema.String) }),
				`SELECT "${field}" AS value FROM views WHERE id = ?`,
				id,
			)
			if (now?.value !== stored(was)) {
				throw refusal("Changed")
			}
			sql.run(
				`UPDATE views SET "${field}" = ?, updated_at = ? WHERE id = ?`,
				stored(to),
				actor.at,
				id,
			)
		},
		/**
		 * The person's views and the shared ones, oldest first. A view of an archived project's
		 * issues is left out until the project is restored, and a row that can't be read is left out.
		 */
		of: (person: string): ReadonlyArray<View> =>
			rows(
				sql,
				Row,
				`${SELECT}
				LEFT JOIN projects ON projects.id = views.home
				WHERE (views.owner = ? OR views.shared = 1) AND (projects.id IS NULL OR projects.archived = 0)
				ORDER BY views.created_at, views.rowid`,
				person,
			).flatMap((row) => {
				const view = decodeRow({ ...row, shared: row.shared === 1 })
				return view._tag === "Some" ? [view.value] : []
			}),
	}
}
