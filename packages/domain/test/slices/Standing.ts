import * as Verify from "@alchemy.run/domain/Verify"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"

/**
 * How far a rule is known to hold. `proved`: for every state and every input.
 * `checked`: in every sequence the explorer ran. `reached`: what the model
 * says can happen, shown by a sequence. `tested`: by a test of its own name,
 * not by the verifier.
 */
export const Level = Schema.Literals(["proved", "checked", "reached", "tested"])
export type Level = typeof Level.Type

/** A standing file: every rule of a slice (or, in Kira.standing.json, of the whole model), and the level it stands at. */
export const StandingFile = Schema.fromJsonString(Schema.Record(Schema.String, Level))

const RANK: Readonly<Record<Verify.Rule["standing"] | Level, number>> = {
	tested: 0,
	proved: 2,
	checked: 1,
	reached: 1,
	broken: 0,
	unseen: 0,
	unreached: 0,
}

/**
 * Each way a report falls short of the standing file: a rule that stands
 * lower than the file says, one the file does not list, and one it lists
 * that the slice no longer has. A rule that stands higher fails too, so the
 * file is raised with it and never says less than is known.
 */
export const shortfalls = (
	standing: Readonly<Record<string, Level>>,
	report: Pick<Verify.Report, "rules">,
): ReadonlyArray<string> => {
	const found = new Map(report.rules.map((rule) => [rule.name, rule.standing]))
	const listed = Object.entries(standing).filter(([, level]) => level !== "tested")
	return [
		...listed.flatMap(([name, level]) => {
			const now = found.get(name)
			if (now === undefined) {
				return [`${name} is in the standing file and not in the slice`]
			}
			if (RANK[now] < RANK[level]) {
				return [`${name} fell from ${level} to ${now}`]
			}
			return now === level ? [] : [`${name} is ${now}: raise it in the standing file`]
		}),
		...[...found].flatMap(([name, now]) =>
			name in standing ? [] : [`${name} is not in the standing file: add it as ${now}`],
		),
	]
}

export interface SliceOptions {
	readonly api: Verify.Options["apis"][number]
	readonly story: NonNullable<Verify.Options["story"]>
	/** The file that declares the slice's model. */
	readonly source: URL
	/** The slice's lock, which keeps each rule as it is written. */
	readonly lock: URL
	/** The slice's standing file. */
	readonly standing: URL
	readonly budget?: number
	readonly walks?: Verify.Options["walks"]
}

/**
 * Verify a slice: every rule its standing file names proved is required to
 * be, and the rules are held to the slice's lock. Gives the report and where
 * it falls short of the standing file.
 */
export const proveSlice = (model: Parameters<typeof Verify.model>[0], options: SliceOptions) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem
		const path = yield* Path.Path
		const file = yield* path.fromFileUrl(options.standing)
		const standing = yield* fs
			.readFileString(file)
			.pipe(Effect.flatMap(Schema.decodeEffect(StandingFile)))
		const proved = Object.entries(standing).flatMap(([name, level]) =>
			level === "proved" ? [name] : [],
		)
		const report = yield* Verify.model(model, {
			apis: [options.api],
			story: options.story,
			source: options.source,
			lock: options.lock,
			require: { proved },
			...(options.budget === undefined ? {} : { budget: options.budget }),
			...(options.walks === undefined ? {} : { walks: options.walks }),
		})
		return { report, shortfalls: shortfalls(standing, report) }
	})
