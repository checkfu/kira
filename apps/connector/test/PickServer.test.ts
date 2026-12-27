import { assert, describe, it } from "@effect/vitest"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import type * as Schema from "effect/Schema"
import { createServer, request as httpRequest } from "node:http"
import type { IncomingHttpHeaders, RequestListener } from "node:http"
import { connect } from "node:net"
import { runInNewContext } from "node:vm"
import { gzipSync } from "node:zlib"
import { pickedFrom, pickScript } from "../src/PickScript.ts"
import type { PageElement } from "../src/PickScript.ts"
import { makePickServer, placeIn } from "../src/PickServer.ts"

// Pointing at an element of the app a session runs: what is told of it, and the address of its own
// the app is shown at for that, with a real app on a port of this computer.

interface Made extends PageElement {
	parentElement: PageElement | null
}
/** An element as a page holds it, as far as the picker reads one. */
const element = (
	tag: string,
	attributes: Record<string, string> = {},
	children: ReadonlyArray<string | Made> = [],
	more: Readonly<Record<string, Schema.Json>> = {},
): Made => {
	const elements = children.filter((child) => typeof child !== "string")
	const made: Made = {
		nodeType: 1,
		tagName: tag.toUpperCase(),
		attributes: Object.entries(attributes).map(([name, value]) => ({ name, value })),
		childNodes: children.map((child) =>
			typeof child === "string" ? { nodeType: 3 as const, textContent: child } : child,
		),
		children: elements,
		parentElement: null,
		getBoundingClientRect: () => ({ left: 0, top: 0, width: 1, height: 1 }),
		...more,
	}
	for (const child of elements) {
		child.parentElement = made
	}
	return made
}
const told = (of: PageElement) => pickedFrom(of, (name) => `${name}!`, "/settings", 4096)

describe("what is told of a picked element", () => {
	it("is never what was typed or chosen in it, nor a hidden or password field", () => {
		const form = element("form", { class: "sign-in" }, [
			element("input", { type: "text", name: "user", value: "SECRET-user" }, [], {
				value: "SECRET-typed",
			}),
			element("input", { type: "hidden", name: "SECRET-csrf", value: "SECRET-token" }),
			element("input", { type: "PassWord", value: "SECRET-pass", placeholder: "SECRET-hint" }),
			element("textarea", { name: "note" }, ["SECRET-note"]),
			element("div", { contenteditable: "" }, [element("p", {}, ["SECRET-edited"])]),
			element("select", {}, [element("option", { value: "SECRET-1", selected: "" }, ["Blue"])]),
			element("script", { nonce: "SECRET-nonce" }, ["SECRET-code"]),
			element("button", {}, ["Sign in"]),
		])
		const said = JSON.stringify(told(form))
		assert.notInclude(said, "SECRET")
		for (const kept of [
			String.raw`name=\"user\"`,
			String.raw`type=\"PassWord\"`,
			"Blue",
			"Sign in",
		]) {
			assert.include(said, kept)
		}
		// one inside an editor is what its person wrote, though it is no field itself
		const written = element("b", {}, ["SECRET-word"])
		element("div", { contenteditable: "true" }, [element("p", {}, [written])])
		assert.notInclude(JSON.stringify(told(written)), "SECRET")
	})

	it("says where it is, how it looks, where it was made, and no more than fits", () => {
		const second = element("li", {}, ["Two   <b>\n"], {
			__reactFiber$x: { return: { _debugSource: { fileName: "src/List.tsx", lineNumber: 7 } } },
		})
		element("body", {}, [
			element("ul", { id: "menu" }, [element("li", {}, ["One"]), second, element("hr")]),
		])
		const said = told(second)
		assert.strictEqual(said.selector, "ul#menu > li:nth-of-type(2)")
		assert.strictEqual(said.text, "Two <b>")
		assert.strictEqual(said.html, "<li>Two &lt;b> </li>")
		assert.strictEqual(said.source, "src/List.tsx:7")
		assert.strictEqual(said.path, "/settings")
		assert.deepInclude(said.styles, ["color", "color!"])
		const long = told(element("p", {}, ["x".repeat(9000)]))
		assert.isAtMost(long.html.length, 4096)
		assert.isAtMost(long.text.length, 1000)
	})
})

interface Happening {
	readonly type: string
	readonly isTrusted: boolean
	readonly key?: string
	readonly composedPath: () => ReadonlyArray<Made | { readonly nodeType: 9 }>
	readonly preventDefault: () => void
	readonly stopImmediatePropagation: () => void
}
/** What a page's window hears and says, as far as the picker uses one. */
const running = (script: string) => {
	type Heard = (event: Happening) => void
	const hearing = new Map<string, Heard>()
	const posted: Array<{ readonly said: string; readonly to: string }> = []
	const page = {
		document: {
			createElement: () => ({ style: { cssText: "" }, remove: () => {} }),
			documentElement: { append: () => {} },
		},
		location: { pathname: "/settings" },
		parent: {
			postMessage: (said: unknown, to: string) =>
				void posted.push({ said: JSON.stringify(said), to }),
		},
		getComputedStyle: () => ({ getPropertyValue: () => "red" }),
		addEventListener: (type: string, heard: Heard) => void hearing.set(type, heard),
		removeEventListener: (type: string) => void hearing.delete(type),
	}
	// as a page runs it: from its text alone, with nothing of this file in reach
	runInNewContext(script, { window: page })
	const happens = (type: string, more: Partial<Pick<Happening, "isTrusted" | "key">> = {}) => {
		const stopped: Array<string> = []
		hearing.get(type)?.({
			type,
			isTrusted: true,
			composedPath: () => [element("button", {}, ["Save"]), { nodeType: 9 }],
			preventDefault: () => void stopped.push("default"),
			stopImmediatePropagation: () => void stopped.push("app"),
			...more,
		})
		return stopped
	}
	return { happens, posted }
}

describe("the picker in a page", () => {
	const how = { token: "t1", to: "https://kira.example", most: 4096 }

	it("tells kira's page the one element clicked, once, and the app hears no click", () => {
		const { happens, posted } = running(pickScript(how))
		assert.deepStrictEqual(happens("click", { isTrusted: false }), [])
		assert.sameMembers(happens("pointerdown"), ["default", "app"])
		// refused, a touch would never become the click
		assert.deepStrictEqual(happens("touchstart"), ["app"])
		assert.lengthOf(posted, 0)
		assert.sameMembers(happens("click"), ["default", "app"])
		assert.deepStrictEqual(happens("click"), [])
		assert.lengthOf(posted, 1)
		assert.strictEqual(posted[0]?.to, "https://kira.example")
		assert.include(posted[0]?.said ?? "", '"kira":"picked","token":"t1"')
		assert.include(posted[0]?.said ?? "", "<button>Save</button>")
	})

	it("says that nothing was picked at Escape, and leaves other keys to the app", () => {
		const { happens, posted } = running(pickScript(how))
		assert.deepStrictEqual(happens("keydown", { key: "a" }), [])
		happens("keydown", { key: "Escape" })
		assert.strictEqual(posted[0]?.said, '{"kira":"picked","token":"t1","picked":null}')
	})
})

it("goes first in a page's head, or first of all in a page with none", () => {
	for (const [page, before] of [
		["<!doctype html><html><head lang='x'><script>", "<!doctype html><html><head lang='x'>"],
		["<!DOCTYPE html><html><body>", "<!DOCTYPE html><html>"],
		["<!doctype html><p>", "<!doctype html>"],
		["<header>", ""],
	] as const) {
		assert.strictEqual(page.slice(0, placeIn(page)), before)
	}
})

const PAGE = "<!doctype html><html><head><title>é</title></head><body>Hi</body></html>"
const SHOWN = `<!doctype html><html><head><script src="/.kira/pick.js"></script>${PAGE.slice(27)}`

/** An app on a port of its own, until the test is over. */
const app = (listener: RequestListener) =>
	Effect.acquireRelease(
		Effect.callback<{ readonly port: number; readonly server: ReturnType<typeof createServer> }>(
			(resume) => {
				const server = createServer(listener)
				server.listen(0, "127.0.0.1", () => {
					const address = server.address()
					resume(
						typeof address === "object" && address !== null
							? Effect.succeed({ port: address.port, server })
							: Effect.die("no port"),
					)
				})
			},
		),
		({ server }) =>
			Effect.sync(() => {
				server.closeAllConnections()
				server.close()
			}),
	)
const ask = (port: number, path: string, headers: Record<string, string> = {}) =>
	Effect.callback<{ status: number; headers: IncomingHttpHeaders; body: string }>((resume) => {
		httpRequest(
			{
				host: "127.0.0.1",
				port,
				path,
				agent: false,
				headers: { host: `localhost:${port}`, ...headers },
			},
			(answer) => {
				const parts: Array<Buffer> = []
				answer.on("data", (part: Buffer) => void parts.push(part))
				answer.on("end", () =>
					resume(
						Effect.succeed({
							status: answer.statusCode ?? 0,
							headers: answer.headers,
							body: Buffer.concat(parts).toString("utf8"),
						}),
					),
				)
			},
		).end()
	})

const WANT = { run: "r1", to: "https://kira.example" }
const FRAMED = { "sec-fetch-dest": "iframe" }

describe("where an app is shown to pick from", () => {
	it.live("adds the picker to its pages alone, and passes the rest on as it is", () =>
		Effect.gen(function* () {
			const asked: Array<IncomingHttpHeaders> = []
			const { port } = yield* app((request, response) => {
				asked.push(request.headers)
				const packed = request.url === "/packed"
				response.setHeader("content-type", request.url === "/data" ? "text/plain" : "text/html")
				response.setHeader("set-cookie", ["a=1", "b=2"])
				if (packed) {
					response.setHeader("content-encoding", "gzip")
				}
				response.end(packed ? gzipSync(PAGE) : PAGE)
			})
			const { pick } = yield* makePickServer((session, on) =>
				Effect.succeed(session === "s1" && on === port ? "127.0.0.1" : undefined),
			)
			const shown = yield* pick("s1", { ...WANT, port }, Effect.never)
			assert.strictEqual(shown._tag, "Picking")
			const at = shown._tag === "Picking" ? shown.port : 0
			const page = yield* ask(at, "/", {
				...FRAMED,
				"if-none-match": "x",
				origin: `http://localhost:${at}`,
			})
			assert.strictEqual(page.body, SHOWN)
			assert.deepStrictEqual(page.headers["set-cookie"], ["a=1", "b=2"])
			assert.strictEqual(page.headers["cache-control"], "no-store")
			assert.strictEqual(asked[0]?.host, `localhost:${port}`)
			assert.strictEqual(asked[0]?.origin, `http://localhost:${port}`)
			assert.isUndefined(asked[0]?.["if-none-match"])
			assert.strictEqual((yield* ask(at, "/packed", FRAMED)).body, SHOWN)
			// what its scripts read, and what is no page, is as the app said it
			assert.strictEqual((yield* ask(at, "/")).body, PAGE)
			assert.strictEqual((yield* ask(at, "/data", FRAMED)).body, PAGE)
			const script = yield* ask(at, "/.kira/pick.js")
			assert.include(script.body, shown._tag === "Picking" ? shown.token : "none")
			// another site's page is still another site to the app, and another name leads nowhere
			yield* ask(at, "/", { origin: "https://evil.example" })
			assert.strictEqual(asked.at(-1)?.origin, "https://evil.example")
			assert.strictEqual((yield* ask(at, "/", { host: "evil.example" })).status, 403)
		}).pipe(Effect.scoped),
	)

	it.live("is only for what the session runs, and one at a time", () =>
		Effect.gen(function* () {
			const { port } = yield* app((_, response) => void response.end("app"))
			const ended = yield* Deferred.make<void>()
			const { pick, listens } = yield* makePickServer((session, on) =>
				Effect.succeed(session === "s1" && on === port ? "127.0.0.1" : undefined),
			)
			assert.deepStrictEqual(yield* pick("s2", { ...WANT, port }, Effect.never), { _tag: "Gone" })
			const first = yield* pick("s1", { ...WANT, port }, Effect.never)
			const second = yield* pick("s1", { ...WANT, port }, Deferred.await(ended))
			const closed = (port: number) =>
				Effect.callback<boolean>((resume) => {
					const socket = connect(port, "127.0.0.1")
					socket.on("connect", () => {
						socket.destroy()
						resume(Effect.succeed(false))
					})
					socket.on("error", () => resume(Effect.succeed(true)))
				})
			assert.isTrue(yield* closed(first._tag === "Picking" ? first.port : 0))
			const at = second._tag === "Picking" ? second.port : 0
			assert.strictEqual((yield* ask(at, "/")).body, "app")
			// kira reaches it for that session alone, by its owner's pick, and never the one before
			assert.strictEqual(yield* listens("s1", at, true), "127.0.0.1")
			assert.isUndefined(yield* listens("s1", at, false))
			assert.isUndefined(yield* listens("s2", at, true))
			assert.isUndefined(yield* listens("s1", first._tag === "Picking" ? first.port : 0, true))
			assert.strictEqual(yield* listens("s1", port, false), "127.0.0.1")
			yield* Deferred.succeed(ended, undefined)
			yield* closed(at).pipe(Effect.repeat({ until: (done) => done }), Effect.timeout("2 seconds"))
			assert.isUndefined(yield* listens("s1", at, true))
		}).pipe(Effect.scoped),
	)

	it.live("joins a page's socket to the app's, as they are", () =>
		Effect.gen(function* () {
			const { port, server } = yield* app((_, response) => void response.end())
			let origin: string | undefined
			server.on("upgrade", (request, socket) => {
				origin = request.headers.origin
				socket.write("HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\n\r\n")
				socket.on("data", (said: Buffer) => void socket.write(`app heard ${said.toString()}`))
			})
			const { pick } = yield* makePickServer(() => Effect.succeed("127.0.0.1"))
			const shown = yield* pick("s1", { ...WANT, port }, Effect.never)
			const at = shown._tag === "Picking" ? shown.port : 0
			const heard = yield* Effect.callback<string>((resume) => {
				let all = ""
				let spoke = false
				const socket = connect(at, "127.0.0.1", () => {
					socket.write(
						`GET /live HTTP/1.1\r\nhost: localhost:${at}\r\norigin: http://localhost:${at}\r\nconnection: Upgrade\r\nupgrade: websocket\r\n\r\n`,
					)
				})
				socket.on("data", (more: Buffer) => {
					all += more.toString()
					if (!spoke && all.includes("101")) {
						spoke = true
						socket.write("hello")
					}
					if (all.includes("app heard hello")) {
						socket.destroy()
						resume(Effect.succeed(all))
					}
				})
			})
			assert.include(heard, "app heard hello")
			assert.strictEqual(origin, `http://localhost:${port}`)
		}).pipe(Effect.scoped),
	)
})
