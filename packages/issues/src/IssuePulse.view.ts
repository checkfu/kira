import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { Session } from "@kira/core/Session.middleware"
import { Workspace, WORKSPACE } from "@kira/core/Workspace"
import { Issue } from "./Issue.aggregate.ts"

/** The last change: when it was, and how far into its issue's history. */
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
 * Ticks whenever any issue changes. A screen that lists issues a page at a
 * time watches it, and reads its pages again when it ticks: that is how it
 * shows what someone else just did. It holds the last change's time and
 * nothing of the issues, so it stays the same size however many there are.
 */
export class IssuePulse extends Domain.View("IssuePulse", {
	from: [Issue],
	key: Workspace,
	middleware: [Session],
	keyOf: { Issue: () => WORKSPACE },
	state: PulseState,
	initial: { at: null, seq: 0 },
	evolve: {
		IssueFiled: beat,
		IssueRenamed: beat,
		IssueDescribed: beat,
		IssueStatusSet: beat,
		IssuePrioritySet: beat,
		IssueAssigned: beat,
		IssueProjectSet: beat,
		IssueArchived: beat,
		IssueRestored: beat,
	},
}) {}

export const IssuePulseLive = IssuePulse.toLayer(Effect.succeed(Effect.fn(function* () {})))
