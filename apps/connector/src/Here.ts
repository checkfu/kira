import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { paths } from "./Paths.ts"
import { keepOwn, keptPath } from "./SignIn.ts"

/**
 * Which of a person's machines in kira this one is, kept by the program that holds its line for the
 * commands that start sessions. Those never use the machine's own sign-in: a token renewed by a second
 * program is taken from the first, and the line would end.
 */
const HereFile = Schema.fromJsonString(
	Schema.Struct({ door: Schema.String, machine: Schema.String }),
)

const herePath = () => paths.join(paths.dirname(keptPath()), "here.json")

export const keepHere = (door: string, machine: string) => keepOwn(herePath(), { door, machine })

/** This machine's id in the kira at `door`; undefined where it was never connected there. */
export const machineHere = (door: string) =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		const stored = yield* Effect.option(files.readFileString(herePath()))
		const kept = Option.getOrUndefined(Option.flatMap(stored, Schema.decodeOption(HereFile)))
		return kept?.door === door ? kept.machine : undefined
	})
