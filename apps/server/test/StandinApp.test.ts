import http from "node:http"
import { assert, describe, it } from "@effect/vitest"
import { standinApp } from "../tools/standin-app.ts"

// The stand-in app's side of connecting an app with an account (tools/standin-app.ts): the page a person
// sees at the app's own address, with Allow and Deny, and what kira registers and trades there. It is
// served here on a port of its own, as the agent-service stand-in serves it on its.

const serving = () =>
	new Promise<{ readonly server: http.Server; readonly app: string }>((done) => {
		const server = http
			.createServer((req, res) => {
				const url = new URL(req.url ?? "/", "http://standin")
				if (!standinApp(req.method ?? "GET", url, `http://${req.headers.host ?? ""}`, res)) {
					res.writeHead(404)
					res.end()
				}
			})
			.listen(0, () => {
				const address = server.address()
				const port = typeof address === "object" && address !== null ? address.port : 0
				done({ server, app: `http://localhost:${port}/standin-app` })
			})
	})

const BACK = "https://kira.example.com/api/connections/oauth/callback"

describe("the stand-in app that signs people in", () => {
	it("says where it signs in, registers kira, and trades a code for tokens that are made up", async () => {
		const { server, app } = await serving()
		try {
			const where = await (await fetch(`${app}/.well-known/oauth-authorization-server`)).text()
			assert.include(where, `${app}/authorize`)
			assert.include(where, `${app}/token`)
			const resource = await (await fetch(`${app}/.well-known/oauth-protected-resource`)).text()
			assert.include(resource, `"authorization_servers":["${app}"]`)
			assert.strictEqual(
				(await fetch(`${app}/register`, { method: "POST", body: "{}" })).status,
				201,
			)
			const traded = await fetch(`${app}/token`, { method: "POST", body: "code=standin-code" })
			assert.include(await traded.text(), "access_token")
		} finally {
			server.close()
		}
	})

	it("asks at a page with Allow and Deny, and Allow brings the person back with a code and the state they left with", async () => {
		const { server, app } = await serving()
		try {
			const asked = await fetch(
				`${app}/authorize?redirect_uri=${encodeURIComponent(BACK)}&state=s1`,
			)
			const html = await asked.text()
			assert.strictEqual(asked.status, 200)
			assert.include(html, 'id="allow"')
			assert.include(html, 'id="deny"')
			const allowed = await fetch(
				`${app}/allow?redirect_uri=${encodeURIComponent(BACK)}&state=s1`,
				{
					redirect: "manual",
				},
			)
			assert.strictEqual(allowed.status, 302)
			assert.strictEqual(allowed.headers.get("location"), `${BACK}?code=standin-code&state=s1`)
			const denied = await fetch(`${app}/deny?redirect_uri=${encodeURIComponent(BACK)}&state=s1`, {
				redirect: "manual",
			})
			assert.strictEqual(denied.headers.get("location"), `${BACK}?error=access_denied&state=s1`)
		} finally {
			server.close()
		}
	})

	it("has no page for a sign-in with nowhere to go back to", async () => {
		const { server, app } = await serving()
		try {
			assert.strictEqual((await fetch(`${app}/authorize?state=s1`)).status, 400)
			assert.strictEqual((await fetch(`${app}/allow?state=s1`, { redirect: "manual" })).status, 400)
		} finally {
			server.close()
		}
	})
})
