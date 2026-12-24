import { Effect, Option, Schema } from "effect"
import { FONTS, SHOWN_PICTURES } from "./Files.ts"
import { refusal } from "./Refused.ts"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Id } from "./Values.ts"
import type { Actor } from "./Values.ts"

/**
 * View-only links that open without a sign-in. A link opens one thing, and shows what that thing's
 * kind says a guest may see and nothing else: there is no way from here to a record, only to a view.
 * The link's secret is never kept, only its digest, so neither the database nor a backup opens one.
 */

/** What a link can open. Each kind says below what a guest sees of it. */
export const LinkItem = Schema.Struct({ kind: Schema.Literals(["design", "doc"]), id: Id })
export type LinkItem = typeof LinkItem.Type
type Kind = LinkItem["kind"]

/** Everything a guest is given of an item. What is not here cannot be reached through the link. */
interface GuestView {
	readonly title: string
	/** HTML the kind wrote, with whatever a member wrote in it escaped */
	readonly body: string
	readonly style: string
	/** kira's own code for the page, never a member's; it runs with no sign-in and can reach only this link */
	readonly script: string | null
}

/** What a link shows: an item, as it is now or at one version of it, or what was kept as it was shared. */
interface SharedItem {
	readonly id: string
	readonly version: string | null
	readonly kept: string | null
}

/** How an item is copied for its guests. */
export interface Keeping {
	readonly at: number
	/** the workspace's own address, as the member who shares it has it open */
	readonly site: string | null
	/** the digest of the text whose doubtful parts the member looked at and lets a guest see; null for none */
	readonly confirmed: string | null
}

/** How one kind is shown to a guest. A kind with none cannot be shared. */
interface GuestKind {
	/** What it is called, or undefined when there is no such item to share. */
	readonly title: (id: string) => string | undefined
	/** What a guest sees now; undefined once it is put away. `at` is a file's address in the page. */
	readonly view: (shared: SharedItem, at: (file: string) => string) => GuestView | undefined
	/** The files that view shows, by id: the link reads these, and no other. */
	readonly files: (shared: SharedItem) => ReadonlyArray<string>
	/** Whether a link can show this version alone. A kind without it is shared only as it is now. */
	readonly pins?: (id: string, version: string) => boolean
	/**
	 * What is kept at the moment of sharing, for a kind whose guests see that and not what it is now.
	 * It refuses (Changed) when `confirmed` is not what the item says now.
	 */
	readonly keep?: (id: string, how: Keeping) => string
}
export type GuestKinds = Partial<Record<Kind, GuestKind>>

/** A link as members see it in a list: never what opens it. */
export const PublicLink = Schema.Struct({
	id: Id,
	item: LinkItem,
	/** the item's name now; null once it is gone */
	title: Schema.NullOr(Schema.String),
	/** the one version it shows; null for whatever is there now */
	version: Schema.NullOr(Schema.String),
	madeBy: Schema.String,
	madeAt: Schema.Int,
	expiresAt: Schema.NullOr(Schema.Int),
	openedAt: Schema.NullOr(Schema.Int),
	/** when the copy its guests see was made; null for a kind they see as it is now */
	keptAt: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type PublicLink = typeof PublicLink.Type

/** A link as it is made: the digest of its secret, which the maker alone is given. */
export interface NewPublicLink {
	readonly id: string
	readonly digest: string
	readonly item: LinkItem
	readonly version: string | null
	readonly expiresAt: number | null
	readonly site: string | null
	readonly confirmed: string | null
}

/** The most links that are open at once: past it, some are to be turned off. */
const LINKS_AT_MOST = 500
/** How often a link that is being looked at writes that it was opened. */
const OPENED_EVERY = 60_000
const SWITCH = "public_links"

const Row = Schema.Struct({
	id: Id,
	kind: LinkItem.fields.kind,
	item: Id,
	version: Schema.NullOr(Schema.String),
	kept: Schema.NullOr(Schema.String),
	madeBy: Schema.String,
	madeAt: Schema.Int,
	expiresAt: Schema.NullOr(Schema.Int),
	openedAt: Schema.NullOr(Schema.Int),
	keptAt: Schema.NullOr(Schema.Int),
})
const COLUMNS =
	"id, kind, item, version, kept, made_by AS madeBy, made_at AS madeAt, expires_at AS expiresAt, opened_at AS openedAt, kept_at AS keptAt"
/** A link that opens: not turned off, and not past its end. */
const OPEN = "revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)"

const FileBytes = Schema.Struct({
	blob: Schema.String,
	kind: Schema.String,
	size: Schema.Int,
})
type GuestFile = typeof FileBytes.Type

const turnTo = (sql: Sql, to: "on" | "off"): void =>
	sql.run(
		"INSERT INTO settings (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value",
		SWITCH,
		to,
	)

/**
 * After a restore no link opens until a person turns them on again: a backup brings back links that
 * were turned off since it was taken, and a copy of a workspace would open them all as well.
 */
export const holdRestoredLinks = (sql: Sql): void => {
	if (any(sql, "SELECT 1 FROM public_links WHERE revoked_at IS NULL")) {
		turnTo(sql, "off")
	}
}

export const makePublicLinks = (sql: Sql, kinds: GuestKinds) => {
	/** Whether the workspace lets anything be shared so: it does until a person turns it off. */
	const on = (): boolean =>
		!any(sql, "SELECT 1 FROM settings WHERE name = ? AND value = 'off'", SWITCH)

	/** The link a secret opens now, and how its kind is shown; undefined alike for every one that opens nothing. */
	const opened = (digest: string, now: number) => {
		if (!on()) {
			return undefined
		}
		const row = rows(
			sql,
			Row,
			`SELECT ${COLUMNS} FROM public_links WHERE digest = ? AND ${OPEN}`,
			digest,
			now,
		)[0]
		if (row === undefined) {
			return undefined
		}
		const kind = kinds[row.kind]
		return kind === undefined
			? undefined
			: { row, kind, shared: { id: row.item, version: row.version, kept: row.kept } }
	}

	return {
		on,
		/** Turned off, every link stops opening at once; turned on again, those not ended open again. */
		turn: (to: boolean): void => turnTo(sql, to ? "on" : "off"),

		/** The kinds that can be shared here. */
		offers: (): ReadonlyArray<Kind> =>
			LinkItem.fields.kind.literals.filter((kind) => kinds[kind] !== undefined),

		/** The links that open now, the newest first. */
		list: (now: number): ReadonlyArray<PublicLink> =>
			rows(
				sql,
				Row,
				`SELECT ${COLUMNS} FROM public_links WHERE ${OPEN} ORDER BY made_at DESC, id LIMIT ?`,
				now,
				LINKS_AT_MOST,
			).map(({ kind, item, kept: _kept, ...link }) => ({
				...link,
				item: { kind, id: item },
				title: kinds[kind]?.title(item) ?? null,
			})),

		make: (link: NewPublicLink, actor: Actor): void => {
			if (!on()) {
				throw refusal("NotAllowedHere", "Public links are turned off in this workspace's settings.")
			}
			const kind = kinds[link.item.kind]
			if (kind === undefined || kind.title(link.item.id) === undefined) {
				throw refusal("NotFound")
			}
			if (link.version !== null && kind.pins?.(link.item.id, link.version) !== true) {
				throw refusal("NotFound", "There is no version like that to share: label it first.")
			}
			if (link.expiresAt !== null && link.expiresAt <= actor.at) {
				throw refusal("BadInput", "A link's end has to be in the future.")
			}
			const kept = kind.keep?.(link.item.id, { ...link, at: actor.at }) ?? null
			sql.atomically(() => {
				const open = rows(
					sql,
					Schema.Struct({ count: Schema.Int }),
					`SELECT count(*) AS count FROM public_links WHERE ${OPEN}`,
					actor.at,
				)[0]
				if ((open?.count ?? 0) >= LINKS_AT_MOST) {
					throw refusal("TooMany", "This workspace has 500 public links open. Turn some off first.")
				}
				sql.run(
					`INSERT INTO public_links (id, digest, kind, item, version, kept, kept_at, made_by, made_at, expires_at)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
					link.id,
					link.digest,
					link.item.kind,
					link.item.id,
					link.version,
					kept,
					kept === null ? null : actor.at,
					actor.by,
					actor.at,
					link.expiresAt,
				)
			})
		},

		/** Brings what a link's guests see up to date, for a kind that keeps a copy. */
		refresh: (id: string, how: Pick<Keeping, "site" | "confirmed">, actor: Actor): void => {
			const row = rows(
				sql,
				Row,
				`SELECT ${COLUMNS} FROM public_links WHERE id = ? AND ${OPEN}`,
				id,
				actor.at,
			)[0]
			const kind = row === undefined ? undefined : kinds[row.kind]
			if (row === undefined || kind?.keep === undefined || kind.title(row.item) === undefined) {
				throw refusal("NotFound")
			}
			sql.run(
				"UPDATE public_links SET kept = ?, kept_at = ? WHERE id = ?",
				kind.keep(row.item, { ...how, at: actor.at }),
				actor.at,
				id,
			)
		},

		/** Stops a link at once, for good. One that is off already stays as it was. */
		revoke: (id: string, actor: Actor): void => {
			if (!any(sql, "SELECT 1 FROM public_links WHERE id = ?", id)) {
				throw refusal("NotFound")
			}
			sql.run(
				"UPDATE public_links SET revoked_at = ?, revoked_by = ?, kept = NULL WHERE id = ? AND revoked_at IS NULL",
				actor.at,
				actor.by,
				id,
			)
		},

		/** What a guest who opens the link sees. */
		view: (digest: string, now: number, at: (file: string) => string): Option.Option<GuestView> => {
			const found = opened(digest, now)
			const view = found?.kind.view(found.shared, at)
			if (found === undefined || view === undefined) {
				return Option.none()
			}
			if (found.row.openedAt === null || now - found.row.openedAt >= OPENED_EVERY) {
				sql.run("UPDATE public_links SET opened_at = ? WHERE id = ?", now, found.row.id)
			}
			return Option.some(view)
		},

		/**
		 * The bytes of a file the link's guest sees now, and of no other. Whatever a view names, only a
		 * picture or a font of a doc or a design is sent: never what was said in a conversation.
		 */
		file: (digest: string, id: string, now: number): Option.Option<GuestFile> => {
			const found = opened(digest, now)
			return found?.kind.files(found.shared).includes(id) === true
				? Option.filter(
						Option.fromUndefinedOr(
							rows(
								sql,
								FileBytes,
								"SELECT blob, kind, size FROM files WHERE id = ? AND archived = 0 AND home_type = 'doc'",
								id,
							)[0],
						),
						({ kind }) => SHOWN_PICTURES.has(kind) || FONTS.has(kind),
					)
				: Option.none()
		},
	}
}
export type PublicLinks = ReturnType<typeof makePublicLinks>
