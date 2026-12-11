import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Stamp } from "@kira/kit/Stamp"

/** What a counter numbers. Today one key: the workspace's tasks. Private teams add their own later. */
export const CounterKey = Schema.Literal("task")
export type CounterKey = typeof CounterKey.Type
export const TASKS: CounterKey = "task"

/**
 * Every counter id that is stored. "issue" is the workspace's counter from before tasks were
 * renamed: its events are kept, so whatever reads every record (History) must read its id.
 * Nothing new is numbered under it.
 */
export const CounterId = Schema.Literals(["task", "issue"])

export class NumberTaken extends Domain.Event("NumberTaken", {
	from: Schema.Int,
	to: Schema.Int,
	stamp: Stamp,
}) {}

export class Counter extends Domain.Aggregate("Counter", {
	id: CounterId,
	state: Schema.Struct({ last: Schema.Int }),
	initial: { last: 0 },
	invariants: {
		TheCounterNeverGoesBelowZero: (counter) => counter.last >= 0,
	},
	transitions: {
		TheCounterOnlyGoesUp: ({ before, after }) => after.last >= before.last,
	},
	events: [NumberTaken],
	evolve: {
		NumberTaken: (_, event) => ({ last: event.to }),
	},
}) {}
