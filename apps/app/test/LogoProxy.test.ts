import { domainInPath, logoDomain } from "@kira/board/Logos"
import { assert, describe, it } from "vitest"
import { logoAnswer } from "../LogoProxy.ts"
import type { LogoCache, LogoWorld } from "../LogoProxy.ts"

// An app's logo, fetched and kept by the stateless worker: once for a domain, for a week, never
// more than a favicon weighs, never from anything but the public web.

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
// as long as a favicon may be, and then some
const HUGE = new Uint8Array(64 * 1024 + 1).fill(0x89, 0, 8)

const SITES = new Map<string, () => Response>([
	["https://good.example/favicon.ico", () => new Response(PNG)],
	["https://linked.example/favicon.ico", () => new Response("", { status: 404 })],
	[
		"https://linked.example/",
		() =>
			new Response('<html><head><link rel="icon" href="/mark.png"><title>t</title></head></html>'),
	],
	["https://linked.example/mark.png", () => new Response(PNG)],
	["https://elsewhere.example/favicon.ico", () => new Response("", { status: 404 })],
	[
		"https://elsewhere.example/",
		() => new Response('<link rel="icon" href="https://cdn.example/mark.png">'),
	],
	["https://cdn.example/mark.png", () => new Response(PNG)],
	["https://bare.example/favicon.ico", () => new Response("", { status: 404 })],
	["https://bare.example/", () => new Response("<html><head><title>t</title></head></html>")],
	["https://huge.example/favicon.ico", () => new Response(HUGE)],
	["https://huge.example/", () => new Response("", { status: 404 })],
	[
		"https://moved.example/favicon.ico",
		() =>
			new Response(null, {
				status: 302,
				headers: { location: "https://good.example/favicon.ico" },
			}),
	],
	[
		"https://inside.example/favicon.ico",
		() =>
			new Response(null, {
				status: 302,
				headers: { location: "https://box.internal/favicon.ico" },
			}),
	],
	["https://box.internal/favicon.ico", () => new Response(PNG)],
])

const setUp = () => {
	const asked: Array<string> = []
	const warned: Array<string> = []
	const kept = new Map<string, Response>()
	const cache: LogoCache = {
		match: async (key) => kept.get(key.url)?.clone(),
		put: async (key, response) => void kept.set(key.url, response),
	}
	const world = (broken = false): LogoWorld => ({
		cache,
		ask: async (url) => {
			asked.push(url)
			if (broken) {
				throw new TypeError("network down")
			}
			return SITES.get(url)?.() ?? new Response("", { status: 404 })
		},
		warn: (what) => void warned.push(what),
	})
	const get = async (domain: string, broken = false) => {
		const answer = await logoAnswer(world(broken), domain)
		return {
			status: answer.status,
			type: answer.headers.get("content-type"),
			headers: answer.headers,
			bytes: new Uint8Array(await answer.arrayBuffer()),
		}
	}
	return { asked, warned, kept, get }
}

describe("an app's logo, fetched by the worker", () => {
	it("is the site's own favicon, kept so it is fetched once", async () => {
		const { asked, get } = setUp()
		const first = await get("good.example")
		assert.strictEqual(first.status, 200)
		assert.strictEqual(first.type, "image/png")
		assert.deepStrictEqual([...first.bytes], [...PNG])
		// kept: the site is not asked for it again
		const second = await get("good.example")
		assert.deepStrictEqual([...second.bytes], [...PNG])
		assert.deepStrictEqual(asked, ["https://good.example/favicon.ico"])
	})

	it("is asked of the site once however many tiles ask at the same time", async () => {
		const { asked, get } = setUp()
		await Promise.all([get("good.example"), get("good.example"), get("good.example")])
		assert.deepStrictEqual(asked, ["https://good.example/favicon.ico"])
	})

	it("is the icon the site's home page names, when the usual one is not there, on its own host only", async () => {
		const { asked, get } = setUp()
		assert.strictEqual((await get("linked.example")).type, "image/png")
		assert.deepStrictEqual(asked, [
			"https://linked.example/favicon.ico",
			"https://linked.example/",
			"https://linked.example/mark.png",
		])
		// an icon on another host is not followed
		const other = await get("elsewhere.example")
		assert.strictEqual(other.type, "image/svg+xml")
		assert.isFalse(asked.some((address) => address.startsWith("https://cdn.example")))
	})

	it("is a tile of the app's initials when the site has none, kept as the finding that there is none", async () => {
		const { asked, get } = setUp()
		const tile = await get("bare.example")
		assert.strictEqual(tile.status, 200)
		assert.strictEqual(tile.type, "image/svg+xml")
		assert.include(new TextDecoder().decode(tile.bytes), ">BE</text>")
		const before = asked.length
		await get("bare.example")
		assert.strictEqual(asked.length, before)
		// one that would weigh too much is no picture either
		assert.strictEqual((await get("huge.example")).type, "image/svg+xml")
	})

	it("reads no more of a picture than it may weigh", async () => {
		let read = 0
		const body = new ReadableStream<Uint8Array>({
			pull(controller) {
				read += 16 * 1024
				controller.enqueue(new Uint8Array(16 * 1024).fill(0x89, 0, 8))
				if (read > 10 * 1024 * 1024) {
					controller.close()
				}
			},
		})
		const answer = await logoAnswer(
			{
				cache: undefined,
				ask: async (url) =>
					url.endsWith("/favicon.ico") ? new Response(body) : new Response("", { status: 404 }),
				warn: () => undefined,
			},
			"endless.example",
		)
		assert.strictEqual(answer.headers.get("content-type"), "image/svg+xml")
		// stopped at the cap (and the chunk that crossed it), never read to its end
		assert.isBelow(read, 256 * 1024)
	})

	it("follows a redirect only to an address on the public web", async () => {
		const { get } = setUp()
		assert.strictEqual((await get("moved.example")).type, "image/png")
		assert.strictEqual((await get("inside.example")).type, "image/svg+xml")
	})

	it("answers with headers that make nothing of it run, fetched or drawn", async () => {
		const { get } = setUp()
		for (const domain of ["good.example", "bare.example"]) {
			const answer = await get(domain)
			assert.strictEqual(answer.headers.get("x-content-type-options"), "nosniff")
			assert.strictEqual(
				answer.headers.get("content-security-policy"),
				"default-src 'none'; sandbox",
			)
		}
	})

	it("says it was not read, keeps nothing and tiles for a minute, when the site cannot be reached", async () => {
		const { kept, warned, get } = setUp()
		const answer = await get("good.example", true)
		assert.strictEqual(answer.type, "image/svg+xml")
		assert.strictEqual(answer.headers.get("cache-control"), "private, max-age=60")
		assert.strictEqual(kept.size, 0)
		assert.deepStrictEqual(warned, ["logos: good.example could not be read"])
		// and the site is asked again, not taken for one with no logo
		const later = await get("good.example")
		assert.strictEqual(later.type, "image/png")
	})
})

describe("which domains a logo is asked of", () => {
	it("is a name on the public web, as the path says it", () => {
		assert.strictEqual(domainInPath("/api/logo/good.example"), "good.example")
		assert.strictEqual(logoDomain("sub-domain.good.co.uk"), "sub-domain.good.co.uk")
		// a bare address, this machine, a made-up ending, a path, a bad escape: none is a domain
		for (const text of [
			"192.168.1.1",
			"localhost",
			"box.internal",
			"gitlab",
			"good.example/x",
			"-bad.example",
		]) {
			assert.isUndefined(logoDomain(text), text)
		}
		assert.isUndefined(domainInPath("/api/logo/%E0%A4%A"))
		assert.isUndefined(domainInPath("/api/logo/good.example%2Fx"))
		assert.isUndefined(domainInPath("/api/other/good.example"))
	})
})
