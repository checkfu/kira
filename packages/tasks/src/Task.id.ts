import * as Schema from "effect/Schema"

export const TaskId = Schema.String.check(Schema.isMinLength(1)).pipe(Schema.brand("TaskId"))
export type TaskId = typeof TaskId.Type
