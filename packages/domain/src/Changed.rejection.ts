import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"

export class Changed extends Domain.Rejection(
	"Changed",
	{ found: Schema.NullOr(Schema.String) },
	{ httpApiStatus: 409 },
) {}
