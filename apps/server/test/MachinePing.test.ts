import { MACHINE_PING, MACHINE_PONG } from "@kira/wire/Machine"
import { assert, describe, it } from "@effect/vitest"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Schema from "effect/Schema"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { rolldown } from "rolldown"
import workerd from "workerd"

// What the runtime itself does with a ping, asked of the runtime: the answer, and that nothing of
// ours runs for it.

const freePort = async () => {
	const server = createServer().listen(0, "127.0.0.1")
	await once(server, "listening")
	const address = server.address()
	server.close()
	await once(server, "close")
	if (address === null || typeof address === "string") {
		throw new Error("No port was given")
	}
	return address.port
}

const config = (port: number) => `using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
	services = [(name = "main", worker = .pinged)],
	sockets = [(name = "http", address = "127.0.0.1:${port}", http = (), service = "main")]);
const pinged :Workerd.Worker = (
	modules = [(name = "worker.js", esModule = embed "worker.js")],
	compatibilityDate = "2025-06-01",
	durableObjectNamespaces = [(className = "Pinged", uniqueKey = "pinged")],
	durableObjectStorage = (inMemory = void),
	bindings = [(name = "PINGED", durableObjectNamespace = "Pinged")]);
`

/** The worker beside this file, in the Workers runtime, until the test is over. */
const running = Effect.acquireRelease(
	Effect.promise(async () => {
		const folder = await mkdtemp(join(tmpdir(), "kira-pings-"))
		const bundle = await rolldown({ input: join(import.meta.dirname, "pingsWorker.js") })
		await bundle.write({ file: join(folder, "worker.js"), format: "esm" })
		await bundle.close()
		const port = await freePort()
		await writeFile(join(folder, "config.capnp"), config(port))
		const child = spawn(workerd, ["serve", join(folder, "config.capnp")], { stdio: "ignore" })
		return { folder, child, at: `127.0.0.1:${port}` }
	}),
	({ folder, child }) =>
		Effect.promise(async () => {
			const over = once(child, "exit")
			child.kill("SIGKILL")
			await over
			await rm(folder, { recursive: true, force: true })
		}),
)

const Told = Schema.Struct({
	handled: Schema.Finite,
	made: Schema.Finite,
	pinged: Schema.Array(Schema.NullOr(Schema.Finite)),
	open: Schema.Finite,
})

describe("a ping, in the Workers runtime", () => {
	it.live(
		"is answered and remembered while the object sleeps, and wakes nothing",
		() =>
			Effect.gen(function* () {
				const { at } = yield* running
				const told = (path = "/") =>
					Effect.flatMap(
						HttpClient.get(`http://${at}${path}`),
						HttpClientResponse.schemaBodyJson(Told),
					)
				yield* Effect.retry(Effect.delay(told(), "100 millis"), { times: 100 })
				const socket = new WebSocket(`ws://${at}/`)
				yield* Effect.promise(() => once(socket, "open"))
				// one that has not pinged is a connector from before pings
				assert.deepStrictEqual((yield* told()).pinged, [null])
				const before = yield* told()
				// longer than the runtime keeps an object that has nothing to do
				yield* Effect.sleep("12 seconds")
				const answer = Effect.callback<string>((resume) => {
					socket.addEventListener("message", ({ data }) => resume(Effect.succeed(String(data))), {
						once: true,
					})
					socket.send(MACHINE_PING)
				})
				const from = yield* Clock.currentTimeMillis
				assert.strictEqual(yield* answer, MACHINE_PONG)
				assert.strictEqual(yield* answer, MACHINE_PONG)
				const after = yield* told()
				// it was asleep until this question, which had it made again
				assert.strictEqual(after.made, before.made + 1)
				assert.strictEqual(after.handled, 0)
				assert.isAtLeast(after.pinged[0] ?? 0, from - 1000)
				// a line that is let go of is not up from that moment
				assert.strictEqual((yield* told("/drop")).open, 0)
			}).pipe(Effect.scoped, Effect.provide(FetchHttpClient.layer)),
		60_000,
	)
})
