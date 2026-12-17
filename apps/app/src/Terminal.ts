import { Schema } from "effect"
import { Html } from "effect/ui/html"
import { defineTerminal, TERMINAL_TAG } from "./TerminalElement.ts"

defineTerminal()

/** How a session's line stands, as its terminal tells the page. */
export const LineState = Schema.Struct({
	online: Schema.Boolean,
	steer: Schema.Boolean,
	ended: Schema.NullOr(Schema.String),
})
export type LineState = typeof LineState.Type

/** Whether what was kept of a terminal could be read, as the element tells the page. */
export const KeptState = Schema.Struct({ read: Schema.Literals(["shown", "gone", "failed"]) })
export type KeptState = typeof KeptState.Type

/**
 * A Code session's terminal, by the session's id: its line while it runs (`session`, with
 * `terminal` for one it has besides its agent's), or,
 * once it is over, what kira kept of what it showed (`kept`), which nobody types into.
 */
export const TerminalView = Html.customElement({
	tag: TERMINAL_TAG,
	properties: { session: Schema.String, terminal: Schema.String, kept: Schema.String },
	events: { line: LineState, kept: KeptState },
})
