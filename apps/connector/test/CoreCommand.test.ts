import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { vi } from "vitest"
import * as Effect from "effect/Effect"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import { connectCore } from "../src/Core.ts"

const PATH = process.env["PATH"] ?? ""

describe("how herdr-core is reached", () => {
	it.live("is by its own name, which nothing else on a machine is called", () =>
		Effect.gen(function* () {
			// a stand-in found before any real one: it writes down how it was called, and goes
			const folder = mkdtempSync(join(tmpdir(), "kira-command-"))
			const program = join(folder, "herdr-core")
			writeFileSync(program, `#!/bin/sh\nprintf '%s' "$*" > "${folder}/called"\n`)
			chmodSync(program, 0o755)
			vi.stubEnv("PATH", `${folder}${delimiter}${PATH}`)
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

	it.live("is where its installer puts it, when this terminal does not look there", () =>
		Effect.gen(function* () {
			const home = mkdtempSync(join(tmpdir(), "kira-command-"))
			const folder = join(home, ".local", "bin")
			mkdirSync(folder, { recursive: true })
			const program = join(folder, "herdr-core")
			writeFileSync(program, `#!/bin/sh\nprintf '%s' "$*" > "${home}/called"\n`)
			chmodSync(program, 0o755)
			vi.stubEnv("PATH", ["/usr/bin", "/bin"].join(delimiter))
			vi.stubEnv("HOME", home)
			yield* Effect.addFinalizer(() =>
				Effect.sync(() => {
					vi.unstubAllEnvs()
					rmSync(home, { recursive: true, force: true })
				}),
			)
			yield* Effect.flip(connectCore())
			assert.strictEqual(readFileSync(join(home, "called"), "utf8"), "connect")
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)
})
