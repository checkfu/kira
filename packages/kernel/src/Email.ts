import { identifier } from "@kira/kit/Identifier"
import * as Schema from "effect/Schema"

export const Email = Schema.String.pipe(Schema.brand("Email")).annotate(identifier)
export type Email = typeof Email.Type
