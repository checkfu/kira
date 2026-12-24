import { CONSENT_PATH, readWaiting, writeWaiting } from "@kira/door/Waiting"
import type { WaitingStore } from "@kira/door/Waiting"
import { assert, describe, expect, it } from "vitest"
import { handleConsent } from "../Consent.ts"

const APP = "https://kira.test"
const ID = "a".repeat(64)

/** One app waiting on the sign-in page, and the page's own form, answered as a browser would. */
const setUp = async (domain: string | null = null) => {
	const kept = new Map<string, string>()
	const kv: WaitingStore = {
		get: async (key) => kept.get(key) ?? null,
		put: async (key, value) => void kept.set(key, value),
		delete: async (key) => void kept.delete(key),
	}
	await writeWaiting(kv, ID, {
		handle: "handle",
		door: "https://door.test",
		client: { name: "Some app", domain, redirectHost: "localhost", loopback: true },
		scope: ["mcp"],
	})
	const shown = await handleConsent(
		new Request(`${APP}${CONSENT_PATH}?sign-in=${ID}`),
		kv,
		"bea@example.com",
	)
	const html = await shown.text()
	/** The boxes the page starts with ticked. */
	const ticked = [...html.matchAll(/<input type="checkbox" name="([^"]+)" checked>/gu)].flatMap(
		([, name]) => (name === undefined ? [] : [name]),
	)
	const allow = async (boxes: ReadonlyArray<string>) => {
		const body = new URLSearchParams({ "sign-in": ID, answer: "allow" })
		for (const box of boxes) {
			body.set(box, "on")
		}
		await handleConsent(
			new Request(`${APP}${CONSENT_PATH}`, { method: "POST", headers: { Origin: APP }, body }),
			kv,
			"bea@example.com",
		)
		return (await readWaiting(kv, ID))?.answer
	}
	/** Answers as `person`, with the headers given: what the page says, and what was kept. */
	const answer = async (
		headers: Record<string, string>,
		{ person, said = "allow" }: { readonly person?: string; readonly said?: string } = {
			person: "bea@example.com",
		},
	) => {
		const body = new URLSearchParams({ "sign-in": ID, answer: said })
		const response = await handleConsent(
			new Request(`${APP}${CONSENT_PATH}`, { method: "POST", headers, body }),
			kv,
			person,
		)
		return { response, kept: (await readWaiting(kv, ID))?.answer }
	}
	return { kv, ticked, allow, answer }
}

describe("the page that lets an app use kira as a person", () => {
	it("stops polling when a consent request is aborted", async () => {
		const controller = new AbortController()
		let reads = 0
		const request = new Request(`${APP}${CONSENT_PATH}?sign-in=${ID}`, {
			signal: controller.signal,
		})
		const kv: WaitingStore = {
			get: async () => {
				reads += 1
				controller.abort()
				return null
			},
			put: async () => undefined,
			delete: async () => undefined,
		}
		await expect(handleConsent(request, kv, "bea@example.com")).rejects.toBeDefined()
		assert.strictEqual(reads, 1)
	})

	it("waits a moment for a sign-in the store doesn't show here yet", async () => {
		const kept = new Map<string, string>()
		let looks = 0
		const kv: WaitingStore = {
			// written elsewhere a moment ago: the first look finds nothing
			get: async (key) => {
				looks += 1
				return looks === 1 ? null : (kept.get(key) ?? null)
			},
			put: async (key, value) => void kept.set(key, value),
			delete: async (key) => void kept.delete(key),
		}
		await writeWaiting(kv, ID, {
			handle: "handle",
			door: "https://door.test",
			client: { name: "Some app", domain: null, redirectHost: "localhost", loopback: true },
			scope: ["kira"],
		})
		const shown = await handleConsent(
			new Request(`${APP}${CONSENT_PATH}?sign-in=${ID}`),
			kv,
			"bea@example.com",
		)
		assert.strictEqual(shown.status, 200)
		assert.strictEqual(looks, 2)
		// one that names no sign-in at all is refused at once
		const none = await handleConsent(
			new Request(`${APP}${CONSENT_PATH}?sign-in=nothing`),
			kv,
			"bea@example.com",
		)
		assert.strictEqual(none.status, 400)
		assert.strictEqual(looks, 2)
	})

	it("lets an app change things when its boxes are left as they were, and trusts one only when its domain is known", async () => {
		for (const [domain, trusted] of [
			[null, false],
			["app.example.com", true],
		] as const) {
			const { ticked, allow } = await setUp(domain)
			assert.deepStrictEqual(await allow(ticked), {
				approved: true,
				person: "bea@example.com",
				mayWrite: true,
				trusted,
			})
		}
	})

	it("trusts an app nobody has verified once its person ticks the box", async () => {
		const { allow } = await setUp()
		assert.strictEqual((await allow(["trusted"]))?.trusted, true)
	})

	it("takes no answer another page sent, or one that doesn't say where it is from", async () => {
		const { answer } = await setUp()
		const elsewhere: ReadonlyArray<Record<string, string>> = [
			{},
			{ Origin: "null" },
			{ Origin: "https://evil.test" },
			{ Origin: `${APP}.evil.test` },
			{ Origin: "http://kira.test" },
			{ Origin: APP, "Sec-Fetch-Site": "cross-site" },
			// another worker under the same account's address is the same site, and not this page
			{ Origin: APP, "Sec-Fetch-Site": "same-site" },
		]
		for (const headers of elsewhere) {
			const { response, kept } = await answer(headers)
			assert.strictEqual(response.status, 403, JSON.stringify(headers))
			assert.isUndefined(kept, JSON.stringify(headers))
		}
	})

	it("shows nothing to a person who is signed out, and takes no answer from them", async () => {
		const { kv, answer } = await setUp()
		const shown = await handleConsent(
			new Request(`${APP}${CONSENT_PATH}?sign-in=${ID}`),
			kv,
			undefined,
		)
		assert.strictEqual(shown.status, 401)
		assert.notInclude(await shown.text(), "Some app")
		const { response, kept } = await answer({ Origin: APP }, {})
		assert.strictEqual(response.status, 401)
		assert.isUndefined(kept)
	})

	it("takes one answer: a second finds the sign-in expired and changes nothing", async () => {
		const { kv, answer } = await setUp()
		const first = await answer({ Origin: APP }, { person: "bea@example.com", said: "deny" })
		assert.strictEqual(first.response.status, 303)
		assert.strictEqual(first.kept?.approved, false)
		const second = await answer({ Origin: APP })
		assert.strictEqual(second.response.status, 400)
		assert.include(await second.response.text(), "expired")
		assert.deepStrictEqual(second.kept, first.kept)
		const again = await handleConsent(
			new Request(`${APP}${CONSENT_PATH}?sign-in=${ID}`),
			kv,
			"bea@example.com",
		)
		assert.strictEqual(again.status, 400)
	})

	it("shows the name and domain an app gave itself as text, never as the page's own markup", async () => {
		const { kv } = await setUp()
		for (const scope of [["kira"], ["machine"]]) {
			const markup = `"><script>alert('1')</script>`
			await writeWaiting(kv, ID, {
				handle: "handle",
				door: "https://door.test",
				client: { name: markup, domain: markup, redirectHost: markup, loopback: false },
				scope,
			})
			const shown = await handleConsent(
				new Request(`${APP}${CONSENT_PATH}?sign-in=${ID}`),
				kv,
				`${markup}@example.com`,
			)
			const html = await shown.text()
			assert.strictEqual(shown.status, 200)
			assert.notInclude(html, "<script")
			assert.include(html, "&#60;script&#62;")
		}
	})

	it("keeps a person's no to either", async () => {
		const { allow } = await setUp()
		assert.deepStrictEqual(await allow([]), {
			approved: true,
			person: "bea@example.com",
			mayWrite: false,
			trusted: false,
		})
	})
})
