import { ENTER_PATH, PREVIEW_HEADER } from "@kira/board/PreviewNames"
import { PREVIEW_COOKIE } from "@kira/wire/DataLine"
import { assert, describe, it } from "vitest"
import worker from "../src/Preview.worker.ts"

// The public Worker running apps are shown through: what it lets on to the server, and what it mends
// of an app's answer.

const LABEL = "39400-0123456789abcdef0123"
const setUp = (answer: () => Response) => {
	const asked: Array<Request> = []
	const ask = (url: string, init?: RequestInit) =>
		worker.fetch(new Request(url, init), {
			KIRA: {
				fetch: async (request) => {
					asked.push(request)
					return answer()
				},
			},
			APP_URL: "https://kira.example/",
			PREVIEW_DOMAIN: "previews.example",
		})
	return { ask, asked }
}

describe("where running apps are shown", () => {
	it("passes on only what comes to an app's address, and names the address itself", async () => {
		const { ask, asked } = setUp(() => new Response("app"))
		for (const host of [
			"previews.example",
			"www.previews.example",
			`${LABEL}.kira.example`,
			`x.${LABEL}.previews.example`,
		]) {
			assert.strictEqual((await ask(`https://${host}/`)).status, 404, host)
		}
		assert.lengthOf(asked, 0)
		await ask(`https://${LABEL}.previews.example/api/bots?x=1`, {
			headers: { [PREVIEW_HEADER]: "1-other", "x-kira-actor": "ada@example.com" },
		})
		assert.strictEqual(asked[0]?.headers.get(PREVIEW_HEADER), LABEL)
		assert.isNull(asked[0]?.headers.get("x-kira-actor"))
	})

	it("lets kira's page frame it and no other, and keeps an app's cookies on its own address", async () => {
		const { ask } = setUp(() => {
			const headers = new Headers({
				"x-frame-options": "DENY",
				"content-security-policy": "default-src 'self'; frame-ancestors 'none'",
			})
			headers.append("set-cookie", "a=1; Domain=previews.example; Path=/; SameSite=Lax; HttpOnly")
			headers.append("set-cookie", `${PREVIEW_COOKIE}=mine; Path=/; Secure`)
			headers.append("set-cookie", `${PREVIEW_COOKIE} =mine; Path=/; Secure`)
			return new Response("app", { headers })
		})
		const shown = await ask(`https://${LABEL}.previews.example/`)
		assert.isNull(shown.headers.get("x-frame-options"))
		assert.strictEqual(
			shown.headers.get("content-security-policy"),
			"default-src 'self', frame-ancestors https://kira.example",
		)
		assert.deepStrictEqual(shown.headers.getSetCookie(), [
			"a=1; Path=/; HttpOnly; Secure; SameSite=None; Partitioned",
		])
		const entered = await ask(`https://${LABEL}.previews.example${ENTER_PATH}?key=k`)
		assert.lengthOf(entered.headers.getSetCookie(), 3)
	})
})
