import { askedInPath, logoDomain } from "@kira/board/Logos"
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
	["https://cased.example/favicon.ico", () => new Response("", { status: 404 })],
	[
		"https://cased.example/",
		() =>
			new Response(
				'<html><head><link rel="stylesheet" href="/a.css"><LINK REL="SHORTCUT ICON" HREF="/mark.png"><title>t</title></head></html>',
			),
	],
	["https://cased.example/mark.png", () => new Response(PNG)],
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
	const read = async (world: LogoWorld, askedFor: Parameters<typeof logoAnswer>[1]) => {
		const answer = await logoAnswer(world, askedFor)
		return {
			status: answer.status,
			type: answer.headers.get("content-type"),
			headers: answer.headers,
			bytes: new Uint8Array(await answer.arrayBuffer()),
		}
	}
	const get = (domain: string, broken = false) => read(world(broken), { _tag: "Public", domain })
	const named = (name: string) => read(world(), { _tag: "Named", name })
	return { asked, warned, kept, get, named }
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
			{ _tag: "Public", domain: "endless.example" },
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

	it("finds the icon a home page names behind its other links, in any case, and asks only its own host", async () => {
		const { asked, get } = await setUp()
		assert.strictEqual((await get("cased.example")).type, "image/png")
		assert.deepStrictEqual(asked, [
			"https://cased.example/favicon.ico",
			"https://cased.example/",
			"https://cased.example/mark.png",
		])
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

	it("says so and goes on when the cache cannot be read or written", async () => {
		const asked: Array<string> = []
		const warned: Array<string> = []
		const down = async (): Promise<never> => {
			throw new TypeError("cache down")
		}
		const answer = await logoAnswer(
			{
				cache: { match: down, put: down },
				ask: async (url) => {
					asked.push(url)
					return SITES.get(url)?.() ?? new Response("", { status: 404 })
				},
				warn: (what) => void warned.push(what),
			},
			{ _tag: "Public", domain: "good.example" },
		)
		// the site's own picture still, asked for as always: the cache is a saving, not a gate
		assert.strictEqual(answer.headers.get("content-type"), "image/png")
		assert.deepStrictEqual(asked, ["https://good.example/favicon.ico"])
		assert.deepStrictEqual(warned, [
			"logos: good.example could not be kept in the cache",
			"logos: good.example could not be kept in the cache",
		])
	})
})

describe("which hosts a logo is asked of", () => {
	it("is a name on the public web, as the path says it", () => {
		assert.deepStrictEqual(askedInPath("/api/logo/good.example"), {
			_tag: "Public",
			domain: "good.example",
		})
		assert.strictEqual(logoDomain("sub-domain.good.co.uk"), "sub-domain.good.co.uk")
		// a bare address, this machine, a network of one's own, a bare word, a path, a bad escape:
		// none is a name on the public web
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
		// this machine and a network of one's own are still hosts' names: tiled, never fetched
		assert.deepStrictEqual(askedInPath("/api/logo/localhost"), { _tag: "Named", name: "localhost" })
		assert.deepStrictEqual(askedInPath("/api/logo/box.internal"), {
			_tag: "Named",
			name: "box.internal",
		})
		// a bare address, a bad escape, a path, or another route's path: no host's name at all
		for (const path of [
			"/api/logo/192.168.1.1",
			"/api/logo/%E0%A4%A",
			"/api/logo/good.example%2Fx",
			"/api/logo/",
			"/api/other/good.example",
		]) {
			assert.deepStrictEqual(askedInPath(path), { _tag: "None" }, path)
		}
	})

	it("answers a tile for a host it will not fetch, kept a minute, and fetches nothing", async () => {
		const { asked, kept, named } = setUp()
		const tile = await named("localhost")
		assert.strictEqual(tile.status, 200)
		assert.strictEqual(tile.type, "image/svg+xml")
		assert.strictEqual(tile.headers.get("cache-control"), "private, max-age=60")
		assert.include(new TextDecoder().decode(tile.bytes), ">L</text>")
		assert.deepStrictEqual([asked.length, kept.size], [0, 0])
	})
})
