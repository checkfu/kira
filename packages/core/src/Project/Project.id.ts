import * as Schema from "effect/Schema"

export const ProjectId = Schema.String.check(Schema.isMinLength(1)).pipe(Schema.brand("ProjectId"))
export type ProjectId = typeof ProjectId.Type
