import assert from "node:assert/strict"
import { createHash, randomBytes } from "node:crypto"
import { request } from "node:http"
import type { IncomingHttpHeaders } from "node:http"
import { Schema } from "effect"

// Calls to a local stage as one of its people: the API at their own address, and an agent of theirs
// signed in at the door the way an MCP client does it.

interface Answer {
	readonly status: number
	readonly headers: IncomingHttpHeaders
	readonly body: string
}

/** One call, no redirect followed. Sent to this machine by number: not all of it knows `x.localhost`. */
export const sent = (
	url: string,
	headers: Readonly<Record<string, string>> = {},
	body?: string,
): Promise<Answer> => {
	const { promise, resolve, reject } = Promise.withResolvers<Answer>()
	const { port, host, pathname, search } = new URL(url)
	request(
		{
			host: "127.0.0.1",
			port,
			path: `${pathname}${search}`,
			method: body === undefined ? "GET" : "POST",
			headers: { host, ...headers },
		},
		(answer) => {
			answer.setEncoding("utf8")
			let text = ""
			answer.on("data", (part: string) => {
				text += part
			})
			answer.on("end", () => {
				resolve({ status: answer.statusCode ?? 0, headers: answer.headers, body: text })
			})
		},
	)
		.on("error", reject)
		.end(body)
	return promise
}

const Registered = Schema.decodeUnknownSync(
	Schema.fromJsonString(Schema.Struct({ client_id: Schema.String })),
)
const Traded = Schema.decodeUnknownSync(
	Schema.fromJsonString(Schema.Struct({ access_token: Schema.String })),
)
const TextBlock = Schema.Struct({ type: Schema.Literal("text"), text: Schema.String })
const ImageBlock = Schema.Struct({
	type: Schema.Literal("image"),
	mimeType: Schema.String,
	data: Schema.String,
})
const Told = Schema.decodeUnknownSync(
	Schema.fromJsonString(
		Schema.Struct({
			result: Schema.Struct({
				content: Schema.TupleWithRest(Schema.Tuple([TextBlock]), [
					Schema.Union([TextBlock, ImageBlock]),
				]),
			}),
		}),
	),
)

const FORM = { "content-type": "application/x-www-form-urlencoded" }
const BACK = "http://127.0.0.1:8976/callback"

/**
 * An agent asks to sign in, and whoever `person` is the address of allows it on the consent page
 * there: what the door then sends the browser back with, and how the agent trades it for its token.
 */
export const allowed = async (door: string, person: string, client: string) => {
	const registered = await sent(
		`${door}/register`,
		{ "content-type": "application/json" },
		JSON.stringify({
			client_name: client,
			redirect_uris: [BACK],
			token_endpoint_auth_method: "none",
			grant_types: ["authorization_code", "refresh_token"],
			response_types: ["code"],
		}),
	)
	assert.equal(registered.status, 201, registered.body)
	const { client_id } = Registered(registered.body)
	const verifier = randomBytes(32).toString("base64url")
	const asks = new URLSearchParams({
		response_type: "code",
		client_id,
		redirect_uri: BACK,
		scope: "kira offline_access",
		state: "s1",
		code_challenge: createHash("sha256").update(verifier).digest("base64url"),
		code_challenge_method: "S256",
		resource: `${door}/mcp`,
	})
	const begun = await sent(`${door}/authorize?${asks}`)
	assert.equal(begun.status, 302, begun.body)
	const cookie = (begun.headers["set-cookie"] ?? []).map((each) => each.split(";")[0]).join("; ")

	// the door names the owner's address: the same page at the person's own is theirs to answer
	const { pathname, search, searchParams } = new URL(begun.headers.location ?? "")
	const page = await sent(`${person}${pathname}${search}`)
	assert.equal(page.status, 200, page.body)
	const yes = await sent(
		`${person}${pathname}`,
		{ ...FORM, origin: person, "sec-fetch-site": "same-origin" },
		new URLSearchParams({
			"sign-in": searchParams.get("sign-in") ?? "",
			"may-write": "on",
			trusted: "on",
			answer: "allow",
		}).toString(),
	)
	assert.equal(yes.status, 303, yes.body)

	const back = await sent(yes.headers.location ?? "", { cookie })
	return { back, client_id, verifier }
}

/** An agent signed in at the door as whoever `person` is the address of. Answers its token. */
export const signedIn = async (door: string, person: string, client: string): Promise<string> => {
	const { back, client_id, verifier } = await allowed(door, person, client)
	assert.equal(back.status, 302, back.body)
	const traded = await sent(
		`${door}/oauth/token`,
		FORM,
		new URLSearchParams({
			grant_type: "authorization_code",
			code: new URL(back.headers.location ?? "").searchParams.get("code") ?? "",
			redirect_uri: BACK,
			client_id,
			code_verifier: verifier,
			resource: `${door}/mcp`,
		}).toString(),
	)
	assert.equal(traded.status, 200, traded.body)
	return Traded(traded.body).access_token
}

/** What the door answers an agent that calls a tool over MCP. */
export const called = (
	door: string,
	token: string,
	tool: string,
	input: Schema.JsonObject,
): Promise<Answer> =>
	sent(
		`${door}/mcp`,
		{
			authorization: `Bearer ${token}`,
			"content-type": "application/json",
			accept: "application/json, text/event-stream",
		},
		JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			method: "tools/call",
			params: { name: tool, arguments: input },
		}),
	)

/** The words of a tool's answer, whether it did it or refused. */
export const wordsOf = (answer: Answer): string => {
	assert.equal(answer.status, 200, answer.body)
	return Told(answer.body).result.content[0].text
}
