import type { Seen } from "@kira/board/Errors"
import { SEEN_AT_ONCE } from "@kira/board/Errors"
import { Schema } from "effect"

// What the collector keeps of a Worker's traces: only calls that threw or did not end well, each
// as an error the board groups. A trace is read through a schema of only the parts used, so a
// trace of a newer or older shape is read as far as it goes, never trusted further.

const Exception = Schema.Struct({
	name: Schema.optional(Schema.String),
	message: Schema.optional(Schema.String),
	stack: Schema.optional(Schema.String),
	timestamp: Schema.optional(Schema.Finite),
})
const Log = Schema.Struct({
	level: Schema.optional(Schema.String),
	message: Schema.optional(Schema.Unknown),
})
const Trace = Schema.Struct({
	scriptName: Schema.optional(Schema.NullOr(Schema.String)),
	scriptVersion: Schema.optional(
		Schema.NullOr(Schema.Struct({ id: Schema.optional(Schema.String) })),
	),
	outcome: Schema.optional(Schema.String),
	eventTimestamp: Schema.optional(Schema.NullOr(Schema.Finite)),
	exceptions: Schema.optional(Schema.Array(Exception)),
	logs: Schema.optional(Schema.Array(Log)),
	event: Schema.optional(
		Schema.NullOr(
			Schema.Struct({
				request: Schema.optional(
					Schema.Struct({
						method: Schema.optional(Schema.String),
						url: Schema.optional(Schema.String),
					}),
				),
			}),
		),
	),
})
const readTrace = Schema.decodeUnknownOption(Trace)

/** How calls end well; anything else is kept. */
const WELL = new Set(["ok", "canceled"])
/** How much of a log line, and of all its lines, a sample's text keeps before it is scrubbed. */
const LOG_LINE = 500
const LOG_LINES = 10

const cut = (text: string, most: number) => (text.length <= most ? text : text.slice(0, most))
const words = (value: unknown) =>
	typeof value === "string" ? value : (JSON.stringify(value) ?? "")

/** The errors in a batch of traces, at most as many as the board takes at once. */
export const seenOf = (traces: unknown, now: number): ReadonlyArray<Seen> =>
	(Array.isArray(traces) ? traces : [])
		.flatMap((raw: unknown): ReadonlyArray<Seen> => {
			const read = readTrace(raw)
			if (read._tag === "None") {
				return []
			}
			const trace = read.value
			const exceptions = trace.exceptions ?? []
			const outcome = trace.outcome ?? "unknown"
			if (WELL.has(outcome) && exceptions.length === 0) {
				return []
			}
			const request = trace.event?.request
			const logs = (trace.logs ?? [])
				.filter((log) => log.level === "error" || log.level === "warn")
				.slice(0, LOG_LINES)
				.map((log) => cut(words(log.message), LOG_LINE))
			const text = [
				request === undefined ? "" : `${request.method ?? ""} ${request.url ?? ""}`.trim(),
				...logs,
			]
				.filter((line) => line !== "")
				.join("\n")
			const base = {
				source: cut(trace.scriptName ?? "unknown", 200) || "unknown",
				release: cut(trace.scriptVersion?.id ?? "", 200),
				text: cut(text, 50_000),
			}
			const at = Math.round(trace.eventTimestamp ?? now)
			return exceptions.length === 0
				? // it ended badly with nothing thrown: the outcome is its kind
					[{ ...base, name: cut(outcome, 500), message: outcome, stack: "", at }]
				: exceptions.map((exception) => ({
						...base,
						name: cut(exception.name ?? "Error", 500),
						message: cut(exception.message ?? "", 20_000),
						stack: cut(exception.stack ?? "", 50_000),
						at: Math.round(exception.timestamp ?? at),
					}))
		})
		.slice(0, SEEN_AT_ONCE)
