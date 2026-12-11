import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { Session } from "@kira/core/Session.middleware"
import { Workspace, WORKSPACE } from "@kira/core/Workspace"
import { Task } from "./Task.aggregate.ts"

/** The last change: when it was, and how far into its task's history. */
const PulseState = Schema.Struct({
	at: Schema.NullOr(Schema.DateTimeUtc),
	seq: Schema.Int,
})
type PulseState = typeof PulseState.Type

const beat = (
	_: PulseState,
	__: unknown,
	{ envelope, at }: { readonly envelope: { readonly seq: number }; readonly at: PulseState["at"] },
): PulseState => ({ at, seq: envelope.seq })

/**
 * Ticks whenever any task changes. A screen that lists tasks a page at a
 * time watches it, and reads its pages again when it ticks: that is how it
 * shows what someone else just did. It holds the last change's time and
 * nothing of the tasks, so it stays the same size however many there are.
 */
export class TaskPulse extends Domain.View("TaskPulse", {
	from: [Task],
	key: Workspace,
	middleware: [Session],
	keyOf: { Task: () => WORKSPACE },
	state: PulseState,
	initial: { at: null, seq: 0 },
	evolve: {
		TaskFiled: beat,
		TaskImported: beat,
		TaskRenamed: beat,
		TaskDescribed: beat,
		TaskStatusSet: beat,
		TaskPrioritySet: beat,
		TaskAssigned: beat,
		TaskProjectSet: beat,
		TaskArchived: beat,
		TaskRestored: beat,
	},
}) {}

export const TaskPulseLive = TaskPulse.toLayer(Effect.succeed(Effect.fn(function* () {})))
