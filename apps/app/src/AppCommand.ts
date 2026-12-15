import { Refused } from "@kira/board/Refused"
import { Effect, Schema, Stream } from "effect"
import type { Layer } from "effect"
import { Command } from "effect/ui"
import { Faults } from "./kira/Faults.ts"
import { BROKEN } from "./kira/Readable.ts"

// How the app makes its commands. A command that dies fails the component that ran it, and a failed
// component is taken off the page with all a person had written in it. One made here never dies: the
// fault goes to the log with its cause, and the component stays as it was and hears of it as it can.

/** What a command that can fail is refused with: the board's refusal, or words. */
type Why = Refused | string

/**
 * How a run ends whose command can't fail: as a stopped run does, which sends its component no
 * message. The person is told in a note (FaultNote), since nothing on the page would say it.
 */
const stopped = Effect.flatMap(Effect.service(Faults), (faults) => Effect.sync(faults.tell)).pipe(
	Effect.andThen(Effect.interrupt),
)

const refused = new Refused({ tag: "Unavailable", message: BROKEN })

/**
 * How a run ends whose command can fail with `error`: refused, in the words or the refusal its
 * component is ready for, so what it set while it waited is cleared and it says so in its own place.
 */
const endOf = (error: Schema.Top | undefined): Effect.Effect<never, Why> => {
	if (error === undefined) {
		return stopped
	}
	if (Schema.is(error)(refused)) {
		return Effect.fail(refused)
	}
	return Schema.is(error)(BROKEN) ? Effect.fail(BROKEN) : stopped
}

/** What a command is run with: any command's own args. */
type Args = Command.ArgsOf<Command.ArgsInput>

type Run = (
	args: Args,
) =>
	| Effect.Effect<unknown, Why, Command.FrameworkService>
	| Stream.Stream<unknown, Why, Command.FrameworkService>

interface Options {
	readonly stream?: boolean
	readonly error?: Schema.Top
}

/** `run`, whose every fault ends it as `endOf` says, one thrown before there is work to do too. */
const guarded = (name: string, run: Run, options: Options = {}): Run => {
	const broke = (fault: unknown) =>
		Effect.logError(`The command ${name} broke`, fault).pipe(Effect.andThen(endOf(options.error)))
	const work = (args: Args) => {
		try {
			return run(args)
		} catch (error) {
			return options.stream === true ? Stream.die(error) : Effect.die(error)
		}
	}
	return (args) => {
		const made = work(args)
		return Stream.isStream(made)
			? made.pipe(Stream.catchDefect((fault) => Stream.fromEffect(broke(fault))))
			: made.pipe(Effect.catchDefect(broke))
	}
}

/** `Command.make`, whose last argument is what it runs. */
const make = new Proxy(Command.make, {
	apply: (target, _self, [name, options, run]: [string, Options, Run]) => {
		const made: Pick<Makes, "make"> = { make: target }
		return made.make(name, options, guarded(name, run))
	},
})

// `Command`'s own functions, as far as they are used here: what each is given is checked where a
// command is written, by the types of `Command.make` and `Command.Service` themselves.
interface Makes {
	make(name: string, options: Options, run: Run): object
	define(name: string, options?: Options): Made
}

type Build = Run | Effect.Effect<Run>

interface Made {
	toLayer(this: void, build: Build): Layer.Layer<never>
}

/** `Command.Service`, whose every `toLayer` guards what it is given, a test's stand-in too. */
const Service = new Proxy(Command.Service, {
	apply:
		(target) =>
		(name: string, options?: Options): Made => {
			const { define }: Pick<Makes, "define"> = { define: target() }
			const made = define(name, options)
			const toLayer = made.toLayer
			const guard = (run: Run) => guarded(name, run, options)
			return Object.assign(made, {
				toLayer: (build: Build) =>
					toLayer(Effect.isEffect(build) ? Effect.map(build, guard) : guard(build)),
			})
		},
})

export const AppCommand = { make, Service }
