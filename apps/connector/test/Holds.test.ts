import { spawn } from "node:child_process"
import type { ChildProcess } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import type { Duplex } from "node:stream"
import { LINE_REPLACED, MACHINE_PROTOCOL } from "@kira/wire/Machine"
import { assert, it, vi } from "vitest"

const read = (path: string) => (existsSync(path) ? readFileSync(path, "utf8") : "")
const soon = { timeout: 30_000, interval: 50 }

/**
 * The program itself, run against a door of its own that has one session for it, whose agent takes
 * six seconds over its first words. `work` begins once the agent has them.
 */
const holding = async (
	work: (held: {
		readonly lines: ReadonlyArray<Duplex>
		/** what the connector said the agent did */
		readonly said: () => string
		/** how often the agent was started, a line for each */
		readonly starts: () => string
		readonly agent: () => number
		readonly signOut: () => void
		readonly connector: ChildProcess
	}) => Promise<void>,
) => {
	let signedOut = false
	const root = mkdtempSync(join(tmpdir(), "kira-holds-"))
	const starts = join(root, "starts")
	const prompts = join(root, "prompts")
	const pid = join(root, "pid")
	const session = {
		id: `code_${"a".repeat(32)}`,
		title: "Long work",
		harness: "acp",
		agent: "fake",
		terminal: null,
		state: null,
		prompt: "work on it",
		project: null,
	}
	const said: Array<string> = []
	const lines: Array<Duplex> = []
	const door = createServer((request, response) => {
		let body = ""
		request.on("data", (chunk) => {
			body += String(chunk)
		})
		request.on("end", () => {
			if (request.url === "/machine/said") {
				said.push(body)
			}
			if (signedOut) {
				response
					.writeHead(401, { "content-type": "application/json" })
					.end(JSON.stringify({ _tag: "MachineSignedOut", error: "Disconnected" }))
				return
			}
			response.writeHead(200, { "content-type": "application/json" }).end(
				JSON.stringify(
					request.url === "/machine/sessions"
						? // its first words are given only until it started
							{ sessions: [read(starts) === "" ? session : { ...session, prompt: null }] }
						: { state: null, session: session.id, place: null, files: 0 },
				),
			)
		})
	})
	door.on("upgrade", (request, socket) => {
		const accept = createHash("sha1")
			.update(`${request.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
			.digest("base64")
		socket.on("error", () => undefined)
		socket.write(
			`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\nSec-WebSocket-Protocol: ${MACHINE_PROTOCOL}\r\n\r\n`,
		)
		lines.push(socket)
	})
	await new Promise<void>((up) => {
		door.listen(0, "127.0.0.1", up)
	})
	const address = door.address()
	assert(address !== null && typeof address === "object")
	writeFileSync(
		join(root, "machine.json"),
		JSON.stringify({
			door: `http://127.0.0.1:${address.port}`,
			client: "test",
			access: "access-secret",
			refresh: "refresh-secret",
			expires: Date.now() + 3_600_000,
		}),
	)
	const fake = `FAKE_ACP_MODE=slow FAKE_ACP_DELAY=6000 FAKE_ACP_PID='${pid}' FAKE_ACP_PROMPTS='${prompts}' bun '${resolve("test/fakeAgent.ts")}'`
	writeFileSync(
		join(root, "agents.json"),
		JSON.stringify([
			{
				id: "fake",
				name: "Fake",
				command: `sh -c "echo started >> '${starts}'; exec env ${fake}"`,
			},
		]),
	)
	const connector = spawn("bun", ["src/main.ts", "run", "--dir", root], {
		env: { ...process.env, KIRA_CONFIG_DIR: root },
		stdio: "ignore",
	})
	try {
		await vi.waitFor(() => assert.include(read(prompts), "work on it"), soon)
		await work({
			lines,
			said: () => said.join("\n"),
			starts: () => read(starts),
			agent: () => Number(read(pid)),
			signOut: () => {
				signedOut = true
			},
			connector,
		})
	} finally {
		connector.kill()
		for (const line of lines) {
			line.destroy()
		}
		door.close()
		rmSync(root, { recursive: true, force: true, maxRetries: 5 })
	}
}

it(
	"keeps an agent and its turn when the line to kira drops and comes back",
	() =>
		holding(async ({ lines, said, starts }) => {
			lines[0]?.destroy()
			await vi.waitFor(() => assert.strictEqual(lines.length, 2), soon)
			await vi.waitFor(() => assert.include(said(), "heard work on it"), soon)
			await vi.waitFor(() => assert.include(said(), "session.status_idle"), soon)
			assert.strictEqual(starts(), "started\n")
		}),
	90_000,
)

it(
	"ends its agents, and itself, once the machine is disconnected in kira",
	() =>
		holding(async ({ lines, agent, signOut, connector }) => {
			const running = agent()
			assert.isTrue(process.kill(running, 0))
			signOut()
			lines[0]?.destroy()
			await vi.waitFor(() => assert.strictEqual(connector.exitCode, 1), soon)
			await vi.waitFor(() => assert.throws(() => process.kill(running, 0)), soon)
		}),
	90_000,
)

it(
	"ends its agents, and itself, once another connector took its place, and does not take it back",
	() =>
		holding(async ({ lines, agent, connector }) => {
			const running = agent()
			// a close frame, with the code kira gives the older of two lines
			const why = Buffer.from("Replaced by a newer line")
			const code = Buffer.alloc(2)
			code.writeUInt16BE(LINE_REPLACED)
			lines[0]?.write(Buffer.concat([Buffer.from([0x88, 2 + why.length]), code, why]))
			await vi.waitFor(() => assert.strictEqual(connector.exitCode, 1), soon)
			await vi.waitFor(() => assert.throws(() => process.kill(running, 0)), soon)
			assert.strictEqual(lines.length, 1)
		}),
	90_000,
)
