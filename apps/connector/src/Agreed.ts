import type { SetupPlan } from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { createHash } from "node:crypto"
import { dirname, join } from "node:path"
import { FoldersError } from "./Folders.ts"
import { keptPath } from "./SignIn.ts"

// What this machine's owner agreed may make a project's worktrees ready here: for each project, a
// hash of the last text they said yes to, and of the last script for putting them away. Kept on this machine, beside the folders, so Kira can't
// say that something was agreed to. Written by `kira-connector setup` alone (Allowing.ts). Another
// text has another hash, and is asked about again.

const Agreed = Schema.Record(Schema.String, Schema.String)

export const agreedPath = () => join(dirname(keptPath()), "setups.json")

export const hashOf = (project: string, plan: SetupPlan): string =>
	createHash("sha256")
		.update(JSON.stringify([project, plan.script, plan.copy]))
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

export const isAgreed = (project: string, plan: SetupPlan) =>
	Effect.map(readAgreed, (agreed) => agreed[project] === hashOf(project, plan))

/** The name an archive script's yes is kept under: a yes to a text as a setup is none to it here. */
const archiveKey = (project: string) => `archive:${project}`
const archiveHashOf = (project: string, script: string): string =>
	createHash("sha256")
		.update(JSON.stringify(["archive", project, script]))
		.digest("hex")

export const isArchiveAgreed = (project: string, script: string) =>
	Effect.map(readAgreed, (agreed) => agreed[archiveKey(project)] === archiveHashOf(project, script))

/** Keeps a yes, in place of the one before it. */
export const keepAgreed = (project: string, plan: SetupPlan) => keep(project, hashOf(project, plan))
export const keepArchiveAgreed = (project: string, script: string) =>
	keep(archiveKey(project), archiveHashOf(project, script))

const keep = (key: string, hash: string) =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		const agreed = yield* readAgreed
		const to = agreedPath()
		yield* files.makeDirectory(dirname(to), { recursive: true })
		yield* files.writeFileString(
			to,
			`${JSON.stringify({ ...agreed, [key]: hash }, null, "\t")}\n`,
			{ mode: 0o600 },
		)
	}).pipe(Effect.mapError(() => new FoldersError({ message: `Could not write ${agreedPath()}` })))
