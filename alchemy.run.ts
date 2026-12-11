import * as Cloudflare from "@alchemy.run/cloudflare"
import * as DomainCloudflare from "@alchemy.run/domain/Cloudflare"
import KiraServer from "@kira/server/KiraServer"
import * as Alchemy from "alchemy"
import * as Output from "alchemy/Output"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

export default Alchemy.Stack(
	"Kira",
	{
		providers: Layer.mergeAll(Cloudflare.providers(), DomainCloudflare.providers()),
		state: Layer.unwrap(
			Effect.gen(function* () {
				const context = yield* Alchemy.AlchemyContext
				return context.dev ? Alchemy.localState() : Cloudflare.state()
			}),
		),
	},
	Effect.gen(function* () {
		const owner = yield* Config.String("KIRA_OWNER_EMAIL")
		const server = yield* KiraServer
		// Sign-ins waiting for their person, and the door's clients, grants and tokens (hashed).
		const oauth = yield* Cloudflare.KV.Namespace("OAuth")
		const app = yield* Cloudflare.Website.EffectUI("App", {
			rootDir: "apps/app",
			main: "worker.ts",
			env: { KIRA: server, OAUTH_KV: oauth },
			access: { policies: [{ decision: "allow", include: [{ email: owner }] }] },
			dev: { access: { identity: { email: owner } } },
			assets: { runWorkerFirst: ["/api", "/api/*", "/connect"] },
		})
		// The agent door: MCP and OAuth, outside Access. Sign-in happens on the app's /connect.
		// Named after the app, so the app's settings can show where the door is.
		const door = yield* Cloudflare.Worker("Door", {
			name: app.workerName.pipe(Output.map((name) => name.replace(/^kira-app-/u, "kira-door-"))),
			main: "apps/door/src/Door.worker.ts",
			env: { KIRA: server, OAUTH_KV: oauth, APP_URL: app.url.as<string>() },
			compatibility: { flags: ["global_fetch_strictly_public"] },
		})
		return { app: app.url.as<string>(), door: door.url.as<string>() }
	}),
)
