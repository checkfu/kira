import { Schema } from "effect"
import { personOnly } from "./People.ts"
import { refusal } from "./Refused.ts"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Id, Title } from "./Values.ts"
import type { Actor } from "./Values.ts"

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
})
export type ViewChosen = typeof ViewChosen.Type

export const ViewTab = Schema.Literals(["all", "active", "backlog"])
export const ViewLayout = Schema.Literals(["list", "board"])

/** A list as someone saved it: where it is, what it filters by and how it is laid out. */
export const View = Schema.Struct({
	id: Id,
	name: Title,
	/** The list it is a view of: "all", "mine", or a project's id for that project's issues. */
	home: Id,
	tab: ViewTab,
	chosen: ViewChosen,
	layout: ViewLayout,
	createdAt: Schema.Int,
})
export type View = typeof View.Type

export const NewView = Schema.Struct(View.mapFields(({ createdAt: _, ...fields }) => fields).fields)
export type NewView = typeof NewView.Type

const Row = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	home: Schema.String,
	tab: Schema.String,
	chosen: Schema.String,
	layout: Schema.String,
	createdAt: Schema.Int,
})
const decodeRow = Schema.decodeUnknownOption(
	Schema.Struct({ ...View.fields, chosen: Schema.fromJsonString(ViewChosen) }),
)

const SELECT =
	"SELECT views.id, views.name, views.home, views.tab, views.chosen, views.layout, views.created_at AS createdAt FROM views"

/** The person a view is for: only people have views. */
const personOf = (actor: Actor) => {
	personOnly("View", actor)
	return actor.by
}

/**
 * Saved views: a person's own named lists. Personal state, like stars: plain rows outside
 * history, so saving, renaming or deleting one shows in nobody's activity or inbox and moves no
 * pulse. Nobody reads, renames or deletes another person's view: it answers as not there.
 */
export const makeViews = (sql: Sql) => {
	const mine = (id: string, person: string) =>
		any(sql, "SELECT 1 FROM views WHERE id = ? AND owner = ?", id, person)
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
				view.home !== "mine" &&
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
				"INSERT INTO views (id, owner, name, home, tab, chosen, layout, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
				view.id,
				person,
				view.name,
				view.home,
				view.tab,
				JSON.stringify(view.chosen),
				view.layout,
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
		/** Deletes one of the person's views. */
		remove: (id: string, actor: Actor): void => {
			const person = personOf(actor)
			if (!mine(id, person)) {
				throw refusal("NotFound")
			}
			sql.run("DELETE FROM views WHERE id = ? AND owner = ?", id, person)
		},
		/**
		 * The person's views, oldest first; nobody else's. A view of an archived project's issues
		 * is left out until the project is restored, and a row that can't be read is left out.
		 */
		of: (person: string): ReadonlyArray<View> =>
			rows(
				sql,
				Row,
				`${SELECT}
				LEFT JOIN projects ON projects.id = views.home
				WHERE views.owner = ? AND (projects.id IS NULL OR projects.archived = 0)
				ORDER BY views.created_at, views.rowid`,
				person,
			).flatMap((row) => {
				const view = decodeRow(row)
				return view._tag === "Some" ? [view.value] : []
			}),
	}
}
