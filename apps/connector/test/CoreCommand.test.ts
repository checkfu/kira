import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import { connectCore } from "../src/Core.ts"

describe("how herdr-core is reached", () => {
	it.live("is by its own name, which nothing else on a machine is called", () =>
		Effect.gen(function* () {
			// a stand-in found before any real one: it writes down how it was called, and goes
			const folder = mkdtempSync(join(tmpdir(), "kira-command-"))
			const program = join(folder, "herdr-core")
			writeFileSync(program, `#!/bin/sh\nprintf '%s' "$*" > "${folder}/called"\n`)
			chmodSync(program, 0o755)
			const path = yield* Config.String("PATH")
			vi.stubEnv("PATH", `${folder}${delimiter}${path}`)
			yield* Effect.addFinalizer(() =>
				Effect.sync(() => {
					vi.unstubAllEnvs()
					rmSync(folder, { recursive: true, force: true })
				}),
			)
			const refused = yield* Effect.flip(connectCore())
			assert.strictEqual(refused.kind, "lost")
			assert.strictEqual(readFileSync(join(folder, "called"), "utf8"), "connect")
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)
})
