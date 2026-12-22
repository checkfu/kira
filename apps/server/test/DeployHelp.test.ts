import { spawnSync } from "node:child_process"
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { assert, it } from "vitest"

it("runs deploy help from a checkout with URL-sensitive characters and reports missing node", () => {
	const root = mkdtempSync(join(tmpdir(), "kira test % café-"))
	try {
		const source = new URL("../../../", import.meta.url)
		mkdirSync(join(root, "tools"))
		for (const name of ["apps", "node_modules"]) {
			symlinkSync(new URL(name, source), join(root, name), "dir")
		}
		for (const name of ["deploy.ts", "DeployPlan.ts"]) {
			copyFileSync(new URL("tools/" + name, source), join(root, "tools", name))
		}
		const bin = join(root, "bin")
		mkdirSync(bin)
		const bun = spawnSync("which", ["bun"], { encoding: "utf8" }).stdout.trim()
		const run = () =>
			spawnSync(bun, ["tools/deploy.ts", "--help"], {
				cwd: root,
				encoding: "utf8",
				env: {
					PATH: bin,
					HOME: root,
					CLOUDFLARE_API_TOKEN: "fixture",
					CLOUDFLARE_ACCOUNT_ID: "fixture",
				},
			})
		const missing = run()
		assert.equal(missing.status, 127, missing.stderr)
		assert.include(missing.stderr, "Cannot run node in ")
		assert.include(missing.stderr, "kira test % café")
		writeFileSync(
			join(bin, "node"),
			`#!/bin/sh
[ "$*" = "node_modules/alchemy/bin/cli.js deploy --help" ] || exit 2
exec "${process.execPath}" "$@"
`,
			{ mode: 0o755 },
		)
		const help = run()
		assert.equal(help.status, 0, help.stderr)
		assert.include(help.stdout, "alchemy deploy")
	} finally {
		rmSync(root, { recursive: true, force: true })
	}
}, 60_000)
