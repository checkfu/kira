import type { SetupPlan } from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { createHash } from "node:crypto"
import { paths } from "./Paths.ts"
import { FoldersError } from "./Folders.ts"
import { keptPath } from "./SignIn.ts"

const { dirname, join } = paths

// What this machine's owner agreed may run or be copied here for a project: for each project, a hash of
// the last text of each kind they said yes to. Kept on this machine, beside
// the folders, so Kira can't say that something was agreed to. Written by `bun connector setup` alone
// (Allowing.ts). Another text has another hash, and is asked about again.

/** A text of a project that acts on this machine: each is allowed for itself. */
export type ProjectText =
	| { readonly _tag: "Setup"; readonly plan: SetupPlan }
	| { readonly _tag: "Run" | "Archive"; readonly script: string }

const Agreed = Schema.Record(Schema.String, Schema.String)

export const agreedPath = () => join(dirname(keptPath()), "setups.json")

/** What each kind's yes is kept under. A setup's is its project alone, as when it was the only one. */
const KINDS = { Run: "run", Archive: "archive" } as const
const keyOf = (project: string, text: ProjectText): string =>
	text._tag === "Setup" ? project : `${KINDS[text._tag]}:${project}`

const hashOf = (project: string, text: ProjectText): string =>
	createHash("sha256")
		.update(
			JSON.stringify(
				text._tag === "Setup"
					? [project, text.plan.script, text.plan.copy]
					: [KINDS[text._tag], project, text.script],
			),
		)
		.digest("hex")

/** What is kept. A file that can't be read agrees to nothing. */
const readAgreed = Effect.gen(function* () {
	const files = yield* FileSystem.FileSystem
	const stored = yield* Effect.option(files.readFileString(agreedPath()))
	return Option.getOrElse(
		Option.flatMap(stored, Schema.decodeOption(Schema.fromJsonString(Agreed))),
		(): typeof Agreed.Type => ({}),
	)
})

export const isAgreed = (project: string, text: ProjectText) =>
	Effect.map(readAgreed, (agreed) => agreed[keyOf(project, text)] === hashOf(project, text))

/** Keeps a yes, in place of the one before it. */
export const keepAgreed = (project: string, text: ProjectText) =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		const agreed = yield* readAgreed
		const to = agreedPath()
		yield* files.makeDirectory(dirname(to), { recursive: true, mode: 0o700 })
		yield* files.writeFileString(
			to,
			`${JSON.stringify({ ...agreed, [keyOf(project, text)]: hashOf(project, text) }, null, "\t")}\n`,
			{ mode: 0o600 },
		)
		// in place, so a file kept by an older connector is taken to the owner's alone here
		yield* files.chmod(to, 0o600)
	}).pipe(Effect.mapError(() => new FoldersError({ message: `Could not write ${agreedPath()}` })))

export const isArchiveAgreed = (project: string, script: string) =>
	isAgreed(project, { _tag: "Archive", script })
export const keepArchiveAgreed = (project: string, script: string) =>
	keepAgreed(project, { _tag: "Archive", script })
