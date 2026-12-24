import { spawnSync } from "node:child_process"
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, assert, describe, it } from "vitest"
import { cfBucket } from "../tools/CfWorld.ts"

const folder = mkdtempSync(join(tmpdir(), "tools-say-"))
afterAll(() => {
	rmSync(folder, { recursive: true, force: true })
})
const cf = (name: string, script: string): string => {
	const path = join(folder, name)
	writeFileSync(path, `#!/bin/sh\n${script}\n`)
	chmodSync(path, 0o755)
	return path
}
/** Nothing listens on port 1. */
const DOOR = "http://127.0.0.1:1"
const TOOLS = {
	restore: ["--files", "f", "--copies", "c"],
	rewind: ["--bucket", "f", "--bookmark", "00000001-00000002-00000003-abcdef"],
}
const run = (tool: keyof typeof TOOLS, at: string) => {
	const ran = spawnSync(
		"bun",
		[join(import.meta.dirname, `../tools/${tool}.ts`), ...TOOLS[tool], "--door", DOOR, "--cf", at],
		{ encoding: "utf8" },
	)
	return { status: ran.status, said: ran.stderr }
}

describe.each(["restore", "rewind"] as const)("%s says what stopped it", (tool) => {
	it("a cf that is not there", () => {
		const { status, said } = run(tool, "/nowhere/cf")
		assert.strictEqual(
			said,
			"There is no cf command at /nowhere/cf. Install it, or say where it is with --cf.\n",
		)
		assert.strictEqual(status, 1)
	})

	it("a cf that refuses, after its own words", () => {
		const { status, said } = run(tool, cf("refuses", 'echo "Not signed in." >&2; exit 1'))
		assert.match(
			said,
			/^Not signed in\.\ncf stopped at "r2 objects \w+"\. Nothing after that was done\.\n$/u,
		)
		assert.strictEqual(status, 1)
	})
})

it("rewind says that the door did not answer", () => {
	const { status, said } = run("rewind", cf("agrees", "exit 0"))
	assert.strictEqual(
		said,
		`Nothing answered at ${DOOR}. Look at the address, then run this again.\n`,
	)
	assert.strictEqual(status, 1)
})

it("a bucket's keys are all read, however long the list is", async () => {
	const many = cf(
		"many",
		`awk 'BEGIN { for (i = 0; i < 40000; i++) printf "{\\"key\\":\\"files/%030d\\"}\\n", i }'`,
	)
	assert.lengthOf(await cfBucket(many, "f").keys("files/"), 40_000)
})
