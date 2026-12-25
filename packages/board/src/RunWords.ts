import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { OUTPUT_MOST } from "./SetupWords.ts"

/**
 * A project's run script on a session's machine, in the words kira and the machine share: it starts
 * the project's app from where the session works, on ports of its own. The script is the project's,
 * which anyone in the workspace may change, so a machine runs it only after its owner said yes to that
 * exact text there, as with a setup script (SetupWords.ts).
 *
 * Schemas only, like MachineWords.ts.
 */

/**
 * Why a run is over: its script ended by itself; its owner, or the session's end, stopped it; another
 * run of a project that has one at a time took its place; or it never began, for want of the script,
 * of ports or because it could not be started.
 */
const RunOver = Schema.Literals([
	"exited",
	"stopped",
	"replaced",
	"no_script",
	"no_ports",
	"not_started",
])
type RunOver = typeof RunOver.Type

const Over = Schema.TaggedStruct("Over", {
	why: RunOver,
	code: Schema.NullOr(Schema.Int),
	/** the end of what it wrote, with what looks like a secret taken out on the machine */
	output: Schema.String.check(Schema.isMaxLength(OUTPUT_MOST)),
})

/** How a run stands, as its machine says. */
export const RunState = Schema.Union([
	/** The machine waits for its owner's yes to the script, said there. */
	Schema.TaggedStruct("Asks", {}),
	/** `port` is the first of the ten kept for it, told to the script as KIRA_PORT. */
	Schema.TaggedStruct("Going", { port: Schema.Int }),
	Over,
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
	state: Schema.Union([
		Schema.TaggedStruct("Sent", {}),
		Schema.TaggedStruct("Asks", {}),
		/**
		 * A connector of v0.0.2 can read none of its sessions where a run goes without the other two. They
		 * say nothing now: no run goes in a terminal.
		 */
		Schema.TaggedStruct("Going", {
			port: Schema.Int,
			terminal: Schema.optionalKey(Schema.String),
			address: Schema.optionalKey(Schema.NullOr(Schema.String)),
		}),
		Over,
	]),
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
			/** its owner lets members open the app it started; never said to a viewer */
			shared: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
			/**
			 * for a member it is shared with: the ports kept for it that answer now. Left out where its
			 * machine didn't say, and to its owner, who reads every port with its log
			 */
			answers: Schema.optionalKey(Schema.Array(Schema.Int)),
		}),
	),
	/** the session whose run goes on that machine, where the project has one at a time: running here stops it */
	instead: Schema.NullOr(Schema.Struct({ id: Schema.String, title: Schema.String })),
	/** whether the reader is who may run and stop it: the owner of the machine */
	yours: Schema.Boolean,
	/** whether kira can show the app on another device than the one it runs on */
	away: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
})
export type RunShown = typeof RunShown.Type

/** The owner of a run lets members open its app, or no more. */
export const RunShared = Schema.Struct({ shared: Schema.Boolean })

/** How many ports are kept for a run, one after another. */
export const RUN_PORTS = 10
/** Whether a port is one of those kept for the run whose first is `first`: all that members may open. */
export const isKeptPort = (first: number, port: number): boolean =>
	port >= first && port < first + RUN_PORTS
/** The most lines of a run's output its machine keeps; the first go as more come. */
export const RUN_LINES_KEPT = 2000
/** The most of one line that is kept. */
export const RUN_LINE_MOST = 2000
/** The most lines answered at once. */
export const RUN_LINES_AT_ONCE = 500

/** The place of a line in what a run wrote, counted from its start. */
const LineAt = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))

/** What is asked of a run's output: the lines from this place on. */
export const RunLogWant = Schema.Struct({
	run: Schema.String.check(Schema.isMaxLength(200)),
	after: LineAt,
	/** no more than this many, the last ones: a reader who wants only the end */
	last: Schema.optionalKey(
		Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: RUN_LINES_AT_ONCE })),
	),
})
export type RunLogWant = typeof RunLogWant.Type

/**
 * What a run wrote, from its machine, which alone keeps it. Each line is from outside: the script and
 * whatever it runs may write anything. What looks like a secret was taken out on the machine.
 */
export const RunLog = Schema.Struct({
	/** the place of the first of `lines`: past what was asked for where the ones between were let go */
	from: LineAt,
	lines: Schema.Array(Schema.String.check(Schema.isMaxLength(RUN_LINE_MOST))).check(
		Schema.isMaxLength(RUN_LINES_AT_ONCE),
	),
	/** there are more after these already */
	more: Schema.Boolean,
	/** it still goes, so more may come */
	going: Schema.Boolean,
	/** where it answers now: a port kept for the session, or another its processes opened */
	ports: Schema.Array(Schema.Struct({ port: Schema.Int, kept: Schema.Boolean })).check(
		Schema.isMaxLength(50),
	),
})
export type RunLog = typeof RunLog.Type

/** What its machine answers: the lines, or that it holds nothing of that run. */
export const RunLogTold = Schema.Union([
	Schema.TaggedStruct("Log", { log: RunLog }),
	Schema.TaggedStruct("Gone", {}),
])
export type RunLogTold = typeof RunLogTold.Type
