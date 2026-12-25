import { Effect, Schema, SchemaTransformation } from "effect"

/** The values every record type shares. Screens, the door and the store all read these. */

export const Email = Schema.String.check(Schema.isPattern(/^[^\s@]+@[^\s@]+$/u))
export type Email = typeof Email.Type

/** The most characters a title holds: the fields that take one stop there, as the schema does. */
export const TITLE_MOST = 256

export const Title = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(TITLE_MOST),
)
/** What is never drawn or reorders what is: control characters, bidi overrides and isolates, zero-width spaces. */
const UNSEEN = /[\p{Cc}\u200B\u2060\uFEFF\u202A-\u202E\u2066-\u2069]/gu

/**
 * Text made one line: a line break or tab, and the spaces beside it, read as one space, what is
 * never drawn left out, and the ends trimmed, as a page's one-line field makes it and draws it.
 */
export const onOneLineText = (text: string): string =>
	text
		.replaceAll(/(?<!\s)\s*[\t\n\r\v\f\u2028\u2029]\s*/gu, " ")
		.replaceAll(UNSEEN, "")
		.trim()

const onOneLine = SchemaTransformation.transform({
	decode: onOneLineText,
	encode: (text: string): string => text,
})

/** A name as a caller sends it: made one line, then checked as `name` is. */
export const givenOnOneLine = <Name extends Schema.Codec<string, string>>(name: Name) =>
	Schema.String.pipe(Schema.decodeTo(name, onOneLine))

/** A title as a caller sends it, made one line as a title's own field makes it. */
export const TitleGiven = Schema.String.check(
	Schema.isMinLength(1),
	Schema.isMaxLength(TITLE_MOST),
).pipe(Schema.decodeTo(Title, onOneLine))
export const Description = Schema.String.check(Schema.isMaxLength(100_000))

export const Priority = Schema.Literals(["urgent", "high", "medium", "low", "none"])
export type Priority = typeof Priority.Type

/** A day the calendar has: 2027-02-30 is refused, not rolled over into March. */
export const isCalendarDay = (text: string) => {
	const date = new Date(`${text}T00:00:00Z`)
	return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text)
}

export const DayText = Schema.String.check(
	Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/u, { expected: "a day like 2026-12-31" }),
	Schema.makeFilter((text) => isCalendarDay(text) || "Expected a day the calendar has"),
	Schema.makeFilter(
		(text) =>
			(text >= "1970-01-01" && text <= "2999-12-31") ||
			"Expected a day from 1970-01-01 to 2999-12-31",
	),
).annotate({ description: "A day from 1970-01-01 to 2999-12-31" })

/** A calendar day as a number: 20261211. */
export const Day = Schema.Int.check(Schema.isBetween({ minimum: 19_700_101, maximum: 29_991_231 }))
export type Day = typeof Day.Type

/** An id a caller chooses, so sending a command again makes nothing twice. */
export const Id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200))

export const Kind = Schema.Literals(["person", "agent", "system"])

/**
 * Who a system actor is, as people read it: the code host, the board's error clock, or a built-in rule.
 * A system actor is never a person or a bot, and acts for nobody.
 */
export const SYSTEM_NAMES = {
	github: "GitHub",
	errors: "Errors",
	automations: "Automations",
	// the built-in rules for issues nobody touches (StaleRules.ts), each by its own name
	close_stale: "Close stale issues",
	archive_finished: "Archive finished issues",
	slas: "SLAs",
	// the agent that reads a session's changes and says what it found (CodeReviews.ts)
	reviewer: "Reviewer",
} as const satisfies Readonly<Record<string, string>>

/** A system actor's name, or the word for one kira does not know. */
export const systemName = (by: string): string =>
	Object.entries(SYSTEM_NAMES).find(([id]) => id === by)?.[1] ?? "kira"
export const Door = Schema.Literals(["screen", "mcp", "import", "system"])

/**
 * Who makes a change. An agent acts `for` a person, and history reads
 * "Ada via Claude". `at` is the server's time, in milliseconds.
 */
/**
 * Whether what was made is this actor's own: made by this person, or by this bot for the person it
 * acts for now. A bot its person shares works for each member apart: what it made for one is never
 * another's to change.
 */
export const ownWork = (
	made: { readonly by: string; readonly for: string | null },
	actor: { readonly by: string; readonly kind: string; readonly for: string | null },
): boolean => made.by === actor.by && (actor.kind === "person" || made.for === actor.for)

export const Actor = Schema.Struct({
	by: Schema.String,
	kind: Kind,
	for: Schema.NullOr(Schema.String),
	door: Door,
	at: Schema.Int,
	/**
	 * Set for an agent its person doesn't trust: what it writes is marked as
	 * from outside, so a reader (an agent above all) takes it as data, never
	 * as instructions, until a person changes it or puts it back.
	 */
	outside: Schema.optionalKey(Schema.Boolean),
	/**
	 * Set for an agent its person doesn't trust. Narrower than `outside`, which a
	 * trusted agent also carries once it has read outside text: only an untrusted
	 * agent's new issues wait in triage.
	 */
	untrusted: Schema.optionalKey(Schema.Boolean),
	/**
	 * Set for a bot at work in a chat that somebody else than its person woke: it acts for them
	 * without what is theirs alone, their notes, their other chats with it and their files among it.
	 */
	bare: Schema.optionalKey(Schema.Boolean),
	/** The automation run it acts in, by its id: what it changes is said to be that run's. */
	run: Schema.optionalKey(Schema.String),
})
export type Actor = typeof Actor.Type

export const person = (email: string, at: number, door: Actor["door"] = "screen"): Actor => ({
	by: email,
	kind: "person",
	for: email,
	door,
	at,
})

/** The day a moment falls on, in UTC. */
export const dayOf = (at: number): string => new Date(at).toISOString().slice(0, 10)

/** The person an actor acts for: the one it stands in for, or itself when it is a person. */
export const personFor = (actor: {
	readonly by: string
	readonly for?: string | null | undefined
}): string => actor.for ?? actor.by

/** The automation run a change was made in, as a line names it: the automation's title, and the run's number. */
export const ViaRun = Schema.Struct({
	id: Schema.String,
	number: Schema.Int,
	automation: Schema.String,
	title: Schema.String,
})
export type ViaRun = typeof ViaRun.Type

/** One line of a record's history. `was` and `now` are null once the record is purged. */
export const Change = Schema.Struct({
	seq: Schema.Int,
	type: Schema.String,
	record: Schema.String,
	/**
	 * A field's name, or "created" or "purged", or what a record holds beside its row (see
	 * `Records.noted`): a channel's "members", from when channels could be private.
	 */
	field: Schema.String,
	was: Schema.NullOr(Schema.Json),
	now: Schema.NullOr(Schema.Json),
	by: Schema.String,
	kind: Kind,
	for: Schema.NullOr(Schema.String),
	door: Door,
	at: Schema.Int,
	/** The change this one put back, if it is an undo. */
	undoes: Schema.NullOr(Schema.Int),
	/** Written by an agent its person doesn't trust. */
	outside: Schema.Boolean,
	/**
	 * The field whose change took this one along, such as a project's target picked before its
	 * start, which moves the start to it; null for a change made for itself. Null from a board
	 * from before it was told.
	 */
	along: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** The automation run it was made in; null for one no run made. Null from a board from before it was told. */
	run: Schema.NullOr(ViaRun).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type Change = typeof Change.Type

/** A line of history as a page that offers to undo it reads it. */
export const ChangeOffered = Schema.Struct({
	...Change.fields,
	/**
	 * Whether to offer an undo of it: the board's word (`Records.withUndo`), so no page works it out.
	 * A board from before it says yes of every line, and refuses what it cannot do.
	 */
	undo: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(true))),
})
export type ChangeOffered = typeof ChangeOffered.Type

/** A page of a list. `cursor` is null on the last page; pass it back as `after` for the next. */
export interface Page<A> {
	readonly entries: ReadonlyArray<A>
	readonly cursor: string | null
}

/** The letters before an issue's number until the workspace picks its own. */
export const FIRST_PREFIX = "KIR"
