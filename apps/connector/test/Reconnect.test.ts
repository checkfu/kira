import { execFile, execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"
import { it, assert } from "vitest"

it("prints one safe reconnect command for a signed-out machine", async () => {
	const root = mkdtempSync(join(tmpdir(), "kira-reconnect-"))
	const calls: Array<string> = []
	const server = createServer((request, response) => {
		calls.push(request.url ?? "")
		response.writeHead(401).end()
	})
	try {
		await new Promise<void>((resolve) => {
			server.listen(0, "127.0.0.1", resolve)
		})
		const address = server.address()
		if (address === null || typeof address === "string") {
			throw new Error("Missing port")
		}
		const door = `http://127.0.0.1:${address.port}`
		const command = `bun connector connect '${door}'`
		writeFileSync(
			join(root, "machine.json"),
			JSON.stringify({
				door,
				client: "test",
				access: "access-secret",
				refresh: "refresh-secret",
				expires: Date.now() + 3_600_000,
			}),
		)
		for (const args of [["run"], ["folder", "demo", root]]) {
			const result = await promisify(execFile)("bun", ["src/main.ts", ...args], {
				env: { ...process.env, KIRA_CONFIG_DIR: root },
				timeout: 15_000,
			}).catch((error: unknown) => error)
			if (
				!(result instanceof Error) ||
				!("code" in result) ||
				!("stderr" in result) ||
				!("stdout" in result)
			) {
				throw new Error("Expected CLI refusal")
			}
			assert.strictEqual(result.code, 1)
			const output = String(result.stdout) + String(result.stderr)
			assert.notInclude(output, "-secret")
			assert.include(output, command)
		}
		assert.deepStrictEqual(calls, ["/machine/sessions", "/machine/projects?name=demo"])
		assert.isFalse(existsSync(join(root, "folders.json")))
		assert.strictEqual(
			execFileSync("/bin/sh", ["-c", `bun(){ printf '%s\\n' "$@"; }; ${command}`], {
				encoding: "utf8",
			}),
			`connector\nconnect\n${door}\n`,
		)
	} finally {
		server.close()
		rmSync(root, { recursive: true, force: true })
	}
}, 40_000)
