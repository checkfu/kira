import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Stamp } from "@kira/kit/Stamp"

/** What a counter numbers. Today one key: the workspace's tasks. Private teams add their own later. */
export const CounterKey = Schema.Literal("task")
export type CounterKey = typeof CounterKey.Type
export const TASKS: CounterKey = "task"

export class NumberTaken extends Domain.Event("NumberTaken", {
	from: Schema.Int,
	to: Schema.Int,
	stamp: Stamp,
}) {}

export class Counter extends Domain.Aggregate("Counter", {
	id: CounterKey,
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
