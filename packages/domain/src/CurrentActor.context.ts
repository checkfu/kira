import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Email } from "./Email.ts"

export class CurrentActor extends Domain.RequestContext<CurrentActor>()(
	"Kira/CurrentActor",
	Schema.Struct({ email: Email }),
) {}
