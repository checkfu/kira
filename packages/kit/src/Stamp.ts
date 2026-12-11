import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Identifier } from "./Identifier.ts"

export const Kind = Schema.Literals(["person", "agent", "system"])

export const Door = Schema.Literals(["screen", "kira", "mcp", "bridge", "import", "system"])

export const Stamp = Schema.Struct({
	by: Identifier,
	kind: Kind,
	for: Schema.NullOr(Identifier),
	session: Schema.NullOr(Identifier),
	run: Schema.NullOr(Identifier),
	cause: Schema.NullOr(Identifier),
	door: Door,
	hops: Schema.Int,
	outside: Schema.Boolean,
	undoes: Schema.NullOr(Identifier),
})
export type Stamp = typeof Stamp.Type

export class CurrentStamp extends Domain.RequestContext<CurrentStamp>()(
	"Kit/CurrentStamp",
	Stamp,
) {}

/** Who signs what Kira's own code does: reactions and the clock. */
export const SYSTEM = "system"

export const personOnScreen = (by: string): Stamp => ({
	by,
	kind: "person",
	for: by,
	session: null,
	run: null,
	cause: null,
	door: "screen",
	hops: 0,
	outside: false,
	undoes: null,
})

/**
 * An external agent's call through the MCP door: by the agent, for the person who
 * connected it, in that agent's session for the day (UTC).
 */
export const externalAtDoor = (agent: string, person: string, day: string): Stamp => ({
	by: agent,
	kind: "agent",
	for: person,
	session: `${agent}/${day}`,
	run: null,
	cause: null,
	door: "mcp",
	hops: 0,
	outside: false,
	undoes: null,
})

/**
 * Kira's own importer, started by a person: stamped with that person and the import door, so
 * the reactions that skip imports can tell (ground rule 10).
 */
export const importedBy = (person: string): Stamp => ({
	by: person,
	kind: "person",
	for: person,
	session: null,
	run: null,
	cause: null,
	door: "import",
	hops: 0,
	outside: false,
	undoes: null,
})

/** A command the clock sends when something falls due: by the system, caused by no event. */
export const onTheClock: Stamp = {
	by: SYSTEM,
	kind: "system",
	for: null,
	session: null,
	run: null,
	cause: null,
	door: "system",
	hops: 0,
	outside: false,
	undoes: null,
}

/**
 * The stamp of a command a reaction sends (StampFollowsTheCause): by the system, caused by the
 * given event, and for whoever, in whatever session or run, with whatever hops and outside mark
 * that event had. The cause is the event's id, passed in: never worked out from Alchemy's
 * command ids. A reaction that hands the work on to an agent counts one more hop.
 */
export const reactionStamp = (
	caused: Stamp,
	cause: string,
	options: { readonly handsToAnAgent?: boolean } = {},
): Stamp => ({
	by: SYSTEM,
	kind: "system",
	for: caused.for,
	session: caused.session,
	run: caused.run,
	cause,
	door: "system",
	hops: caused.hops + (options.handsToAnAgent === true ? 1 : 0),
	outside: caused.outside,
	undoes: null,
})
