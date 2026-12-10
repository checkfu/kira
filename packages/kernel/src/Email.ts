import * as Schema from "effect/Schema"

export const Email = Schema.String.pipe(Schema.brand("Email"))
export type Email = typeof Email.Type
