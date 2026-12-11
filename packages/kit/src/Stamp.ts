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
