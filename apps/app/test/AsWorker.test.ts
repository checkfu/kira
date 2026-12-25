import { readFileSync } from "node:fs"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { ConfigProvider, Effect } from "effect"
import { assert, describe, it } from "vitest"
import as from "../../../tools/As.worker.ts"
import { peopleSetting, STAGE_PEOPLE_KEY, stagePeople } from "../../../tools/StagePeople.ts"
import worker from "../worker.ts"

// A local stage answers as each of its people, by the address asked (tools/As.worker.ts). Nothing
// that is deployed may: not kira's own worker, not this one if it ever were, and no deploy makes it.

const PEOPLE = peopleSetting({ member: "milo@example.com", viewer: "vera@example.com" })
const DEPLOYED = "https://kira-app-test-abc.example.workers.dev"

/** Whom the server is told a request is from; undefined when it was never asked. */
const actorOf = async (
	asked: typeof as,
	origin: string,
	headers: Readonly<Record<string, string>> = {},
) => {
	const told: Array<string | null> = []
	const env = {
		ASSETS: { fetch: () => Promise.resolve(new Response("the page")) },
		KIRA: {
			fetch: (request: Request) => {
				told.push(request.headers.get(ACTOR_HEADER))
				return Promise.resolve(new Response("ok"))
			},
		},
		OAUTH_KV: {
			get: () => Promise.resolve(null),
			put: () => Promise.resolve(),
			delete: () => Promise.resolve(),
		},
		PEOPLE,
	}
	const answer = await asked.fetch(
		new Request(`${origin}/api/rpc`, {
			method: "POST",
			headers: { origin, "sec-fetch-site": "same-origin", ...headers },
		}),
		env,
	)
	return { status: answer.status, actor: told[0] }
}

/** kira's own worker as a deployment runs it: handed nobody by the runtime. */
const deployed: typeof as = { fetch: (request, env) => worker.fetch(request, env, {}) }

describe("a stage's people", () => {
	it("are each answered at an address of their own", async () => {
		const at = (who: string) => actorOf(as, `http://${who}.localhost:1355`)
		assert.deepStrictEqual(await at("member"), { status: 200, actor: "milo@example.com" })
		assert.deepStrictEqual(await at("viewer"), { status: 200, actor: "vera@example.com" })
		// one the stage was not told of, and a name every object has
		assert.deepStrictEqual(await at("admin"), { status: 403, actor: undefined })
		assert.deepStrictEqual(await at("constructor"), { status: 403, actor: undefined })
		assert.strictEqual((await actorOf(as, "http://localhost:1355")).status, 403)
	})

	it("are nobody at a deployed address, whatever is said with the request", async () => {
		const claims = {
			[ACTOR_HEADER]: "milo@example.com",
			host: "member.localhost",
			"x-forwarded-host": "member.localhost",
			"mf-access-blob": '{"app_aud":"dev","jwt_claims":{"email":"milo@example.com"}}',
			cookie: "qa_as=milo@example.com; as=member",
		}
		assert.deepStrictEqual(await actorOf(as, DEPLOYED, claims), { status: 403, actor: undefined })
		assert.strictEqual((await actorOf(as, "https://member.localhost.example.com")).status, 403)
		// kira's own worker names nobody, there or here: it reads neither the setting nor the address
		for (const origin of [DEPLOYED, "http://member.localhost:1355"]) {
			assert.deepStrictEqual(await actorOf(deployed, origin, claims), { status: 200, actor: null })
		}
	})

	it("are told to no deployment, even one whose settings name them", async () => {
		const told = (dev: boolean) =>
			Effect.runPromise(
				stagePeople(dev).pipe(
					Effect.provideService(
						ConfigProvider.ConfigProvider,
						ConfigProvider.fromUnknown({ [STAGE_PEOPLE_KEY]: PEOPLE }),
					),
				),
			)
		assert.strictEqual(await told(true), PEOPLE)
		assert.strictEqual(await told(false), "")
		// and the stack makes the worker for a local run alone
		const stack = readFileSync(new URL("../../../alchemy.run.ts", import.meta.url), "utf8")
		assert.lengthOf(stack.match(/As\.worker\.ts",/gu) ?? [], 1)
		assert.match(
			stack,
			/!dev \|\| people === ""\s*\? undefined\s*: yield\* Cloudflare\.Worker\("As"/u,
		)
	})
})
