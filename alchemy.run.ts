import * as Cloudflare from "@alchemy.run/cloudflare"
import AppWorker from "@kira/app/AppWorker"
import * as Alchemy from "alchemy"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

export default Alchemy.Stack(
	"Kira",
	{
		providers: Cloudflare.providers(),
		state: Layer.unwrap(
			Effect.gen(function* () {
				const context = yield* Alchemy.AlchemyContext
				return context.dev ? Alchemy.localState() : Cloudflare.state()
			}),
		),
	},
	Effect.gen(function* () {
		const app = yield* AppWorker
		return { app: app.url.as<string>() }
	}),
)
