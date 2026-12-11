import { identifier } from "@kira/kit/Identifier"
import * as Schema from "effect/Schema"

/** A coding session in Code. Kira holds what it is for; Checkfu runs it. */
export const CodeSessionId = Schema.String.pipe(Schema.brand("CodeSessionId")).annotate(identifier)
export type CodeSessionId = typeof CodeSessionId.Type
