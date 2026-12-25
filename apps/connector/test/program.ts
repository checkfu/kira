import { spawn } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { createServer } from "node:http"
import type { IncomingHttpHeaders } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach } from "vitest"

// The connector as it is really started, a program with its own folder for what it keeps, against a
// door that is a real server.

export interface Asked {
	readonly path: string
	readonly headers: IncomingHttpHeaders
	readonly body: string
}

/** The folder the program keeps things in, a new one for each test. */
export let root = ""
let ends: Array<() => void> = []
beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "kira-connector-"))
})
afterEach(() => {
	for (const end of ends) {
		end()
	}
	ends = []
	rmSync(root, { recursive: true, force: true })
})

/** A door that answers as `says` does, and what it was asked. */
export const doorSaying = async (says: (asked: Asked) => { status: number; body: string }) => {
	const asked: Array<Asked> = []
	const server = createServer((request, response) => {
		let body = ""
		request.on("data", (chunk: Buffer) => {
			body += chunk.toString()
		})
		request.on("end", () => {
			const one = { path: request.url ?? "", headers: request.headers, body }
			asked.push(one)
			const answer = says(one)
			response.writeHead(answer.status, { "content-type": "application/json" }).end(answer.body)
		})
	})
	await new Promise<void>((resolve) => {
		server.listen(0, "127.0.0.1", resolve)
	})
	ends.push(() => server.close())
	const at = server.address()
	if (at === null || typeof at === "string") {
		throw new Error("Missing port")
	}
	return { asked, door: `http://127.0.0.1:${at.port}` }
}

/** Runs the connector with these words, writes it `lines`, closes its input, and waits for its end. */
export const run = (
	words: ReadonlyArray<string>,
	lines: ReadonlyArray<string> = [],
	env: Readonly<Record<string, string>> = {},
) =>
	new Promise<{ code: number | null; out: Array<string>; errors: string }>((resolve) => {
		const child = spawn("bun", ["src/main.ts", ...words], {
			env: { ...process.env, KIRA_CONFIG_DIR: root, ...env },
		})
		ends.push(() => child.kill())
		let out = ""
		let errors = ""
		child.stdout.on("data", (chunk: Buffer) => {
			out += chunk.toString()
		})
		child.stderr.on("data", (chunk: Buffer) => {
			errors += chunk.toString()
		})
		child.on("close", (code) => {
			resolve({ code, out: out.split("\n").filter((line) => line !== ""), errors })
		})
		child.stdin.end(lines.map((line) => `${line}\n`).join(""))
	})
