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

/** A Code session's terminal, by the session's id. */
export const TerminalView = Html.customElement({
	tag: TERMINAL_TAG,
	properties: { session: Schema.String },
	events: { line: LineState },
})
