import * as Effect from "effect/Effect"

// Ids (spec §4 Ids, ground rule 3). Every id is its type, an underscore, and the rest:
// `task_…`, `project_…`, `person_…`. The type can always be read back with `typeOf`.
//
// Two kinds:
// - picked: a record a person or agent creates gets a random id from the caller, so a retried
//   create names the same record and runs once;
// - worked out: anything mirrored, imported or made by a reaction gets an id from its cause, so a
//   delivery seen twice makes one record. The same inputs always give the same id.

/** The type at the front of an id, such as `task` for `task_3f2a…`. */
export const typeOf = (id: string): string => {
	const at = id.indexOf("_")
	return at <= 0 ? "" : id.slice(0, at)
}

/** A new random id for a record the caller creates. */
export const picked = (type: string): string => {
	const bytes = new Uint8Array(16)
	crypto.getRandomValues(bytes)
	return `${type}_${hex(bytes)}`
}

/** An id worked out from its parts: the same parts give the same id, and nothing else does. */
export const workedOut = (type: string, ...parts: ReadonlyArray<string>): Effect.Effect<string> =>
	Effect.map(
		Effect.promise(() =>
			crypto.subtle.digest("SHA-256", new TextEncoder().encode(parts.map(escape).join("|"))),
		),
		(digest) => `${type}_${hex(new Uint8Array(digest).slice(0, 16))}`,
	)

// One function per row of the spec's table. Rows for repos, bridged channels, runs and
// reaction-filed tasks come with their apps.

/** A person: their sign-in address, lowercased, so signing in twice is one person. */
export const person = (email: string) => workedOut("person", email.trim().toLowerCase())

/** A contact: someone outside the workspace, by their address. */
export const contact = (email: string) => workedOut("contact", email.trim().toLowerCase())

/**
 * Something mirrored or imported, from where it came and its id there. Readable, so an imported
 * record can be traced back: `task_kira_12` is task 12 of another Kira.
 */
export const imported = (type: string, source: string, sourceId: string) =>
	`${type}_${safe(source)}_${safe(sourceId)}`

/** A session an agent starts for an event: one per causing event and agent. */
export const session = (cause: string, agent: string) => workedOut("session", cause, agent)

/** An external agent's session: one per agent and day, the day as `2026-12-11`. */
export const externalSession = (agent: string, day: string) =>
	workedOut("session", "external", agent, day)

/** An approval asked for a command: one per command. */
export const approval = (command: string) => workedOut("approval", command)

/** A link between two records, of one kind: the same link made twice is one link. */
export const link = (from: string, kind: string, to: string) => workedOut("link", from, kind, to)

/** A notice of an event to one person. */
export const notice = (event: string, person: string) => workedOut("notice", event, person)

/** The undo line of an event. */
export const undoLine = (event: string) => workedOut("undo", event)

/** A text a record holds, by the record and the field. */
export const textReference = (record: string, field: string) => workedOut("text", record, field)

/** What an agent creates through the door with its own retry key: the same key, the same record. */
export const fromAgentKey = (type: string, agent: string, key: string) =>
	workedOut(type, "agent", agent, key)

const hex = (bytes: Uint8Array) =>
	Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")

// parts are joined with "|", so a "|" inside a part is escaped and two lists never meet
const escape = (part: string) =>
	part.replaceAll("\\", String.raw`\\`).replaceAll("|", String.raw`\|`)

const safe = (part: string) => part.replaceAll(/[^A-Za-z0-9-]/gu, "-")
