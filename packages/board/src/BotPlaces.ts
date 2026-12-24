import { Schema } from "effect"
import { emailOf, personOnly } from "./People.ts"
import { refusal } from "./Refused.ts"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Id } from "./Values.ts"
import type { Actor } from "./Values.ts"

// Where a person keeps their conversations in the Bots sidebar: pinned at the top, in a section of
// their own, or neither. What is placed is a bot or a conversation of several, by its id: a bot's
// place outlives any one conversation with it. Personal state: no history, and nobody else's.

/** PINS_MOST: the most a person pins. */
const PINS_MOST = 50
/** SECTIONS_MOST: the most sections a person makes. */
const SECTIONS_MOST = 20
/** SECTION_NAME_MOST: the longest a section's name is. */
export const SECTION_NAME_MOST = 60

const SectionName = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(SECTION_NAME_MOST),
)

const BotSection = Schema.Struct({ id: Id, name: SectionName, folded: Schema.Boolean })

/** Pinned where it has no section: a thing is in one place at a time. */
const BotPlace = Schema.Struct({ item: Id, section: Schema.NullOr(Id) })

export const BotPlaces = Schema.Struct({
	sections: Schema.Array(BotSection),
	places: Schema.Array(BotPlace),
})
export type BotPlaces = typeof BotPlaces.Type

/** One change of where things are kept. Each says what is to be so: sent twice it is the same. */
export const BotPlacesChange = Schema.Union([
	Schema.TaggedStruct("Pinned", { item: Id }),
	Schema.TaggedStruct("Sectioned", { item: Id, section: Id }),
	/** back in the list, by when it was last used */
	Schema.TaggedStruct("Unplaced", { item: Id }),
	/** a new section, last, with this in it */
	Schema.TaggedStruct("SectionMade", { id: Id, name: SectionName, item: Id }),
	Schema.TaggedStruct("SectionNamed", { id: Id, name: SectionName }),
	Schema.TaggedStruct("SectionFolded", { id: Id, folded: Schema.Boolean }),
	/** the sections, all of them, in the order they are to stand */
	Schema.TaggedStruct("SectionsOrdered", { ids: Schema.Array(Id) }),
	/** what was in it is back in the list */
	Schema.TaggedStruct("SectionRemoved", { id: Id }),
])
type BotPlacesChange = typeof BotPlacesChange.Type

const SectionRow = Schema.Struct({ id: Id, name: Schema.String, folded: Schema.Int })
const Count = Schema.Struct({ count: Schema.Int })

export const makeBotPlaces = (
	sql: Sql,
	/** whether this is a bot the person talks to, or a conversation of theirs with several */
	theirs: (item: string, person: string) => boolean,
) => {
	const place = (item: string, section: string | null, person: string): void => {
		if (!theirs(item, person)) {
			throw refusal("NotFound")
		}
		if (section === null) {
			const [pins] = rows(
				sql,
				Count,
				"SELECT count(*) AS count FROM bot_places WHERE person = ? AND section IS NULL AND item <> ?",
				person,
				item,
			)
			if ((pins?.count ?? 0) >= PINS_MOST) {
				throw refusal("BadInput", `At most ${PINS_MOST} are pinned at once. Unpin one first.`)
			}
		} else if (
			!any(sql, "SELECT 1 FROM bot_sections WHERE person = ? AND id = ?", person, section)
		) {
			throw refusal("NotFound", "That section is gone.")
		}
		sql.run(
			`INSERT INTO bot_places (person, item, section) VALUES (?, ?, ?)
			ON CONFLICT DO UPDATE SET section = excluded.section`,
			person,
			item,
			section,
		)
	}
	const make = (id: string, name: string, person: string): void => {
		if (any(sql, "SELECT 1 FROM bot_sections WHERE person = ? AND id = ?", person, id)) {
			return
		}
		const [made] = rows(
			sql,
			Schema.Struct({ count: Schema.Int, last: Schema.Int }),
			"SELECT count(*) AS count, COALESCE(MAX(place), 0) AS last FROM bot_sections WHERE person = ?",
			person,
		)
		if ((made?.count ?? 0) >= SECTIONS_MOST) {
			throw refusal("BadInput", `At most ${SECTIONS_MOST} sections. Remove one first.`)
		}
		sql.run(
			"INSERT INTO bot_sections (person, id, name, place, folded) VALUES (?, ?, ?, ?, 0)",
			person,
			id,
			name,
			(made?.last ?? 0) + 1,
		)
	}
	return {
		of: (person: string): BotPlaces => ({
			sections: rows(
				sql,
				SectionRow,
				"SELECT id, name, folded FROM bot_sections WHERE person = ? ORDER BY place, id",
				emailOf(person),
			).map((row) => ({ ...row, folded: row.folded === 1 })),
			places: rows(
				sql,
				BotPlace,
				"SELECT item, section FROM bot_places WHERE person = ? ORDER BY item",
				emailOf(person),
			),
		}),

		change: (change: BotPlacesChange, actor: Actor): void => {
			personOnly("ChangeBot", actor)
			const person = emailOf(actor.by)
			sql.atomically(() => {
				switch (change._tag) {
					case "Pinned": {
						return place(change.item, null, person)
					}
					case "Sectioned": {
						return place(change.item, change.section, person)
					}
					case "Unplaced": {
						return sql.run(
							"DELETE FROM bot_places WHERE person = ? AND item = ?",
							person,
							change.item,
						)
					}
					case "SectionMade": {
						make(change.id, change.name, person)
						return place(change.item, change.id, person)
					}
					case "SectionNamed": {
						return sql.run(
							"UPDATE bot_sections SET name = ? WHERE person = ? AND id = ?",
							change.name,
							person,
							change.id,
						)
					}
					case "SectionFolded": {
						return sql.run(
							"UPDATE bot_sections SET folded = ? WHERE person = ? AND id = ?",
							change.folded ? 1 : 0,
							person,
							change.id,
						)
					}
					case "SectionsOrdered": {
						return change.ids.forEach((id, index) => {
							sql.run(
								"UPDATE bot_sections SET place = ? WHERE person = ? AND id = ?",
								index + 1,
								person,
								id,
							)
						})
					}
					case "SectionRemoved": {
						sql.run("DELETE FROM bot_places WHERE person = ? AND section = ?", person, change.id)
						return sql.run(
							"DELETE FROM bot_sections WHERE person = ? AND id = ?",
							person,
							change.id,
						)
					}
				}
			})
		},

		/** A bot deleted for good has no place in anyone's list; a person who left has no list. */
		gone: (gone: { readonly bot: string } | { readonly person: string }): void => {
			if ("bot" in gone) {
				sql.run("DELETE FROM bot_places WHERE item = ?", gone.bot)
			} else {
				sql.run("DELETE FROM bot_places WHERE person = ?", emailOf(gone.person))
				sql.run("DELETE FROM bot_sections WHERE person = ?", emailOf(gone.person))
			}
		},
	}
}
