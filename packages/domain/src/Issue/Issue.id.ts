import * as Schema from "effect/Schema"

export const IssueId = Schema.String.check(Schema.isMinLength(1)).pipe(Schema.brand("IssueId"))
export type IssueId = typeof IssueId.Type
