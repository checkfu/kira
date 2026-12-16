import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import type * as FileSystem from "effect/FileSystem"
import { mkdtempSync, realpathSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { vi } from "vitest"
import { keepAgreed } from "../src/Agreed.ts"
import { keepCommand } from "../src/Command.ts"
import { keepFolder } from "../src/Folders.ts"
import { keepModel } from "../src/Models.ts"

// What the connector keeps beside its sign-in: on a machine others may use, what a writer
// keeps is its owner's alone, and so is the folder it makes to keep it in.

/** Keeps one thing in a config folder the writer made itself, and says what the modes came out as. */
const keptBy = (
	write: Effect.Effect<unknown, unknown, FileSystem.FileSystem>,
	file: string,
): Effect.Effect<void, unknown> =>
	Effect.gen(function* () {
		const root = realpathSync(mkdtempSync(join(tmpdir(), "kira-kept-")))
		vi.stubEnv("KIRA_CONFIG_DIR", join(root, "config"))
		yield* Effect.provide(write, NodeServices.layer)
		const made = join(root, "config")
		assert.strictEqual(statSync(made).mode & 0o777, 0o700, `the folder keeping ${file}`)
		assert.strictEqual(statSync(join(made, file)).mode & 0o777, 0o600, file)
		vi.unstubAllEnvs()
	})

describe("what the connector keeps", () => {
	it.effect("keeps a project's folder only for its owner", () =>
		keptBy(keepFolder({ id: "p1", title: "Web" }, "/home/ada/web"), "folders.json"),
	)

	it.effect("keeps the owner's tool command only for its owner", () =>
		keptBy(keepCommand("bun run dev"), "command.json"),
	)

	it.effect("keeps the owner's models only for their owner", () =>
		keptBy(keepModel("claude-code", "sonnet"), "models.json"),
	)

	it.effect("keeps a yes to a project's script only for its owner", () =>
		keptBy(keepAgreed("p1", { _tag: "Run", script: "bun test" }), "setups.json"),
	)
})
