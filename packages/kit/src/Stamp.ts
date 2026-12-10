import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"

export const Kind = Schema.Literals(["person", "agent", "system"])

export const Door = Schema.Literals(["screen", "kira", "mcp", "bridge", "import", "system"])

export const Stamp = Schema.Struct({
	by: Schema.String,
	kind: Kind,
	for: Schema.NullOr(Schema.String),
	session: Schema.NullOr(Schema.String),
	run: Schema.NullOr(Schema.String),
	cause: Schema.NullOr(Schema.String),
	door: Door,
	hops: Schema.Int,
	outside: Schema.Boolean,
	undoes: Schema.NullOr(Schema.String),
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
