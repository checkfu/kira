import * as Cloudflare from "@alchemy.run/cloudflare"
import * as DomainCloudflare from "@alchemy.run/domain/Cloudflare"
import KiraServer from "@kira/server/KiraServer"
import * as Alchemy from "alchemy"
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
		const app = yield* Cloudflare.Website.EffectUI("App", {
			rootDir: "apps/app",
			main: "worker.ts",
			env: { KIRA: server },
			access: { policies: [{ decision: "allow", include: [{ email: owner }] }] },
			dev: { access: { identity: { email: owner } } },
			assets: { runWorkerFirst: ["/api", "/api/*"] },
		})
		return { app: app.url.as<string>() }
	}),
)
