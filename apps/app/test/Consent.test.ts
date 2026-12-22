import { CONSENT_PATH, readWaiting, writeWaiting } from "@kira/door/Waiting"
import type { WaitingStore } from "@kira/door/Waiting"
import { assert, describe, expect, it } from "vitest"
import { handleConsent } from "../Consent.ts"

const APP = "https://kira.test"
const ID = "a".repeat(64)

/** One app waiting on the sign-in page, and the page's own form, answered as a browser would. */
const setUp = async () => {
	const kept = new Map<string, string>()
	const kv: WaitingStore = {
		get: async (key) => kept.get(key) ?? null,
		put: async (key, value) => void kept.set(key, value),
		delete: async (key) => void kept.delete(key),
	}
	await writeWaiting(kv, ID, {
		handle: "handle",
		door: "https://door.test",
		client: { name: "Some app", domain: null, redirectHost: "localhost", loopback: true },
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
	return { ticked, allow }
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

	// the board trusts one its person connects, but the page sent "don't" for the box left as it was
	it("trusts the app, and lets it change things, when its boxes are left as they were", async () => {
		const { ticked, allow } = await setUp()
		assert.deepStrictEqual(await allow(ticked), {
			approved: true,
			person: "bea@example.com",
			mayWrite: true,
			trusted: true,
		})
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
