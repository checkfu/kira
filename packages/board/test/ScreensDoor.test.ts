import { assert, describe, it } from "vitest"
import { ACTOR_HEADER, AGENT_HEADER, APP_URL_HEADER, SIGNED_OUT_HEADER } from "../src/Handlers.ts"
import {
	BOOT_SCRIPT,
	CLAIM_PREFIX,
	dropClaims,
	PAGE_HEADERS,
	PAGE_HEADERS_FILE,
	fromAnotherSite,
	SIGN_IN_RETURN_PATH,
} from "../src/ScreensDoor.ts"

const URL_ = "https://kira.example/api/rpc"
const ask = (given: Partial<Parameters<typeof fromAnotherSite>[0]>) =>
	fromAnotherSite({ method: "POST", url: URL_, origin: null, site: null, upgrade: false, ...given })

describe("the screens door", () => {
	it("lets a person come back from an app's sign-in page, and nothing else from another site", () => {
		const back = `https://kira.example${SIGN_IN_RETURN_PATH}?code=c&state=s`
		// the browser says a link from another site's page is cross-site, and sends no Origin on a read
		assert.isFalse(ask({ method: "GET", url: back, site: "cross-site" }))
		assert.isFalse(ask({ method: "GET", url: back, site: "same-site" }))
		// a command there, a socket, and any other path read from another site stay refused
		assert.isTrue(
			ask({ method: "POST", url: back, site: "cross-site", origin: "https://app.example" }),
		)
		assert.isTrue(ask({ method: "GET", url: back, site: "cross-site", upgrade: true }))
		assert.isTrue(ask({ method: "GET", url: "https://kira.example/api/rpc", site: "cross-site" }))
		assert.isTrue(
			ask({
				method: "GET",
				url: `https://kira.example${SIGN_IN_RETURN_PATH}/more`,
				site: "cross-site",
			}),
		)
	})

	it("tells the asset layer the same frame rules as the worker's own answers", () => {
		const [path, ...lines] = PAGE_HEADERS_FILE.split("\n")
		assert.strictEqual(path, "/*")
		assert.deepStrictEqual(
			Object.fromEntries(
				lines.map((line) => {
					const at = line.indexOf(": ")
					return [line.slice(0, at).trim(), line.slice(at + 2)]
				}),
			),
			PAGE_HEADERS,
		)
	})

	it("no page loads inside another site's frame", () => {
		assert.match(PAGE_HEADERS["Content-Security-Policy"], /frame-ancestors 'none'/u)
		// and what kira's page frames is its own address, an https one, or an app on the reader's own
		// computer: never http from anywhere else, data: or blob:
		const policy = PAGE_HEADERS["Content-Security-Policy"]
		assert.deepStrictEqual(/frame-src ([^;]*)/u.exec(policy)?.[1]?.split(" "), [
			"'self'",
			"https:",
			"http://localhost:*",
			"http://127.0.0.1:*",
		])
		assert.strictEqual(PAGE_HEADERS["X-Frame-Options"], "DENY")
	})

	it("runs no script but kira's own, and sends nothing but to kira", () => {
		const policy = new Map(
			PAGE_HEADERS["Content-Security-Policy-Report-Only"].split("; ").map((rule) => {
				const [name = "", ...from] = rule.split(" ")
				return [name, from]
			}),
		)
		assert.deepStrictEqual(policy.get("script-src"), ["'self'", `'${BOOT_SCRIPT}'`])
		assert.deepStrictEqual(policy.get("object-src"), ["'none'"])
		assert.deepStrictEqual(policy.get("base-uri"), ["'none'"])
		// GitHub is shown the app a member makes there
		assert.deepStrictEqual(policy.get("form-action"), ["'self'", "https://github.com"])
		assert.deepStrictEqual(policy.get("connect-src"), [
			"'self'",
			"data:",
			"blob:",
			"https://api.github.com",
		])
		assert.strictEqual(PAGE_HEADERS["X-Content-Type-Options"], "nosniff")
		assert.strictEqual(PAGE_HEADERS["Referrer-Policy"], "same-origin")
	})

	it("a command is taken only from kira's own page", () => {
		assert.isFalse(ask({ origin: "https://kira.example", site: "same-origin" }))
		assert.isFalse(ask({ origin: "https://kira.example" }))
		assert.isTrue(ask({ origin: "https://evil.example", site: "cross-site" }))
		assert.isTrue(ask({ origin: "https://evil.example" }))
		// another site on the same registrable domain is still another site
		assert.isTrue(ask({ origin: "https://kira.example", site: "same-site" }))
		assert.isTrue(ask({ origin: "http://kira.example" }))
		// a command that doesn't say where it came from is not taken
		assert.isTrue(ask({}))
		assert.isTrue(ask({ method: "PUT" }))
	})

	it("a read passes unless another site's page sent it; a socket must say it is ours", () => {
		assert.isFalse(ask({ method: "GET" }))
		assert.isFalse(ask({ method: "GET", site: "none" }))
		assert.isFalse(ask({ method: "GET", site: "same-origin" }))
		assert.isTrue(ask({ method: "GET", site: "cross-site" }))
		assert.isTrue(ask({ method: "GET", upgrade: true }))
		assert.isFalse(ask({ method: "GET", upgrade: true, origin: "https://kira.example" }))
		assert.isTrue(ask({ method: "GET", upgrade: true, origin: "https://evil.example" }))
	})

	it("no header a caller sends can say who is calling: every claim is dropped, whatever its case", () => {
		const headers = new Headers({
			"X-Kira-Actor": "ada@example.com",
			"x-kira-bot": "agent_x",
			"x-kira-something-new": "1",
			accept: "text/html",
			"x-kiran": "kept",
		})
		dropClaims(headers)
		assert.deepStrictEqual([...headers.keys()].toSorted(), ["accept", "x-kiran"])
		// the names kira's workers trust all carry the prefix, so a new one is dropped too
		for (const name of [ACTOR_HEADER, AGENT_HEADER, APP_URL_HEADER, SIGNED_OUT_HEADER]) {
			assert.isTrue(name.startsWith(CLAIM_PREFIX))
		}
	})
})
