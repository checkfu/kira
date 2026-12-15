import * as Schema from "effect/Schema"
import { TerminalAddress } from "./MachineWords.ts"
import { OUTPUT_MOST } from "./SetupWords.ts"

/**
 * A project's run script on a session's machine, in the words Kira and the machine share: it starts
 * the project's app from where the session works, on ports of its own. The script is the project's,
 * which anyone in the workspace may change, so a machine runs it only after its owner said yes to that
 * exact text there, as with a setup script (SetupWords.ts).
 *
 * Schemas only, like MachineWords.ts.
 */

/** How many ports in a row a session is given, the first of them as KIRA_PORT. */
export const PORTS_EACH = 10

/**
 * Where the app says it answers: this computer and a port, and nothing after them. The rest of such an
 * address may hold a way in, so it stays on the machine.
 */
export const LocalAddress = Schema.String.check(
	Schema.isPattern(/^https?:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/u),
)

/**
 * Why a run is over: its script ended by itself; its owner, or the session's end, stopped it; another
 * run of a project that has one at a time took its place; or it never began, for want of the script,
 * of ports or of a terminal.
 */
export const RunOver = Schema.Literals([
	"exited",
	"stopped",
	"replaced",
	"no_script",
	"no_ports",
	"not_started",
])
export type RunOver = typeof RunOver.Type

/** How a run stands, as its machine says. */
export const RunState = Schema.Union([
	/** The machine waits for its owner's yes to the script, said there. */
	Schema.TaggedStruct("Asks", {}),
	Schema.TaggedStruct("Going", {
		terminal: TerminalAddress,
		port: Schema.Int,
		/** what its output said last of where it answers; null until it has */
		address: Schema.NullOr(LocalAddress),
	}),
	Schema.TaggedStruct("Over", {
		why: RunOver,
		code: Schema.NullOr(Schema.Int),
		/** the end of what it wrote, with what looks like a secret taken out on the machine */
		output: Schema.String.check(Schema.isMaxLength(OUTPUT_MOST)),
	}),
])
export type RunState = typeof RunState.Type

/** How a run stands, as it is kept: its machine was sent it and has said nothing of it yet, or what it said last. */
export const RunStands = Schema.Union([Schema.TaggedStruct("Sent", {}), ...RunState.members])
export type RunStands = typeof RunStands.Type

/** A run as its machine is told of it. */
export const RunWanted = Schema.Struct({
	id: Schema.String,
	/** the project's script as it is now; what has started goes on as it began */
	script: Schema.NullOr(Schema.String),
	/** the project has one run at a time on a machine: starting this one stops its others there */
	alone: Schema.Boolean,
	/** its owner asked for it to stop */
	stopping: Schema.Boolean,
	state: RunStands,
})
export type RunWanted = typeof RunWanted.Type

/** How it stands, as a page is answered. */
export const RunShown = Schema.Struct({
	/** the project's script; null when it has none */
	script: Schema.NullOr(Schema.String),
	run: Schema.NullOr(
		Schema.Struct({
			id: Schema.String,
			stopping: Schema.Boolean,
			state: RunStands,
		}),
	),
	/** the session whose run goes on that machine, where the project has one at a time: running here stops it */
	instead: Schema.NullOr(Schema.Struct({ id: Schema.String, title: Schema.String })),
	/** whether the reader is who may run and stop it: the owner of the machine */
	yours: Schema.Boolean,
})
export type RunShown = typeof RunShown.Type
