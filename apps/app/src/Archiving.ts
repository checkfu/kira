import { Effect, Schema } from "effect"

// A record's archive on its own page (a channel's, a doc's, a table's): shown at once, sent once.

/**
 * Where a record's archive stands on its page.
 *
 * `AsRead`: the page shows the record archived or not as the board was last read.
 *
 * `OnItsWay`: the page's own archive (or restore) of record `id` is sent, `archived` what was asked. From the
 * press until the board has answered and the page has read the record again, the page shows it
 * as asked, so the words that say it is archived are there at once; another press meanwhile sends
 * nothing. A refusal puts the page back as read, and the page says why.
 */
export const Archiving = Schema.Union([
	Schema.TaggedStruct("AsRead", {}),
	Schema.TaggedStruct("OnItsWay", { id: Schema.String, archived: Schema.Boolean }),
])
export type Archiving = typeof Archiving.Type

/**
 * As read: where a page starts, where the board's answer puts it, and where Back, forward and a
 * reload put it (its component's `restore`), since they start no call again. One value for one
 * record's `Archiving` and several records' `ArchivingMany`: each has this same `AsRead`.
 */
export const AS_READ = { _tag: "AsRead" } as const satisfies Archiving & ArchivingMany

/** A page's model field: a page kept in the browser's history by an earlier build has none. */
export const ArchivingField = Archiving.pipe(
	Schema.withDecodingDefaultKey(Effect.succeed<Archiving>(AS_READ)),
)

/** The archive or restore that goes out now; none while one is on its way already. */
export const archivingTo = (
	archiving: Archiving,
	id: string,
	archived: boolean,
): Archiving | null => (archiving._tag === "OnItsWay" ? null : { _tag: "OnItsWay", id, archived })

/** Whether the page shows record `id` archived: as asked while that is on its way, else as read. */
export const archivedShown = (archiving: Archiving, id: string, read: boolean): boolean =>
	archiving._tag === "OnItsWay" && archiving.id === id ? archiving.archived : read

/**
 * Where a page's archive of several of its records stands, as `Archiving` for one: `AsRead`, or
 * `OnItsWay` with the records sent, which the page leaves out from the press until it has read
 * them again. Another archive meanwhile sends nothing.
 */
export const ArchivingMany = Schema.Union([
	Schema.TaggedStruct("AsRead", {}),
	Schema.TaggedStruct("OnItsWay", { ids: Schema.Array(Schema.String) }),
])
export type ArchivingMany = typeof ArchivingMany.Type

/** A page's model field for `ArchivingMany`: a page kept by an earlier build has none. */
export const ArchivingManyField = ArchivingMany.pipe(
	Schema.withDecodingDefaultKey(Effect.succeed<ArchivingMany>(AS_READ)),
)

/** Whether record `id` is on its way out, so the page leaves it out. */
export const leaving = (archiving: ArchivingMany, id: string): boolean =>
	archiving._tag === "OnItsWay" && archiving.ids.includes(id)

/**
 * How long the board's answer waits for the page to read the record again (`Command.afterRefetch`),
 * so the page goes from as asked to as read in one step, never back to how it was in between.
 */
export const READ_BACK = "5 seconds"
