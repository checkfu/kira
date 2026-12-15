import { Refused } from "@kira/board/Refused"
import { Effect, Schema, Stream } from "effect"
import type { Layer, Scope } from "effect"
import { Command } from "effect/ui"
import { Faults } from "./kira/Faults.ts"
import { BROKEN } from "./kira/Readable.ts"

// How the app makes its commands. A command that dies fails the component that ran it, and a failed
// component is taken off the page with all a person had written in it. One made here never dies: the
// fault goes to the log with its cause, and the component stays as it was and hears of it as it can.

/** What a command that can fail is refused with: the board's refusal, or words. */
type Why = Refused | string

type Work = Effect.Effect<unknown, Why, Scope.Scope> | Stream.Stream<unknown, Why, Scope.Scope>
type Run = (...args: ReadonlyArray<never>) => Work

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

interface Made {
	readonly name: string
	readonly stream: boolean
	readonly error?: Schema.Top | undefined
}

/** `run`, whose every fault ends it as `endOf` says, one thrown before there is work to run too. */
const guarded = (made: Made, run: Run): Run => {
	const end = endOf(made.error)
	const broke = (fault: unknown) =>
		Effect.logError(`The command ${made.name} broke`, fault).pipe(Effect.andThen(end))
	return (...args) => {
		try {
			const work = run(...args)
			return Stream.isStream(work)
				? work.pipe(Stream.catchDefect((fault) => Stream.fromEffect(broke(fault))))
				: work.pipe(Effect.catchDefect(broke))
		} catch (error) {
			return made.stream ? Stream.fromEffect(broke(error)) : broke(error)
		}
	}
}

type Options = Parameters<typeof Command.make>[1]

/** `Command.make`, whose last argument is what it runs. */
const make = new Proxy(Command.make, {
	apply: (target, _self, [name, options, run]: readonly [string, Options, Run]) =>
		target(name, options, guarded({ name, stream: false }, run)),
})

interface ServiceOptions {
	readonly stream?: boolean
	readonly error?: Schema.Top
}

type Build = Run | Effect.Effect<Run, never, Scope.Scope>

/** `Command.Service`, whose every `toLayer` guards what it is given, a test's stand-in too. */
const Service = new Proxy(Command.Service, {
	apply:
		(target) =>
		(name: string, options: ServiceOptions = {}) => {
			const made = target()(name, options)
			const toLayer: (build: Build) => Layer.Layer<never> = made.toLayer
			const guard = (run: Run) =>
				guarded({ name, stream: options.stream === true, error: options.error }, run)
			return Object.assign(made, {
				toLayer: (build: Build) =>
					toLayer(Effect.isEffect(build) ? Effect.map(build, guard) : guard(build)),
			})
		},
})

export const AppCommand = { make, Service }
