import * as Cloudflare from "@alchemy.run/cloudflare"
import * as DomainCloudflare from "@alchemy.run/domain/Cloudflare"
import { signInRules } from "@kira/board/ScreensDoor"
import KiraServer from "@kira/server/KiraServer"
import * as Alchemy from "alchemy"
import * as Output from "alchemy/Output"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

export default Alchemy.Stack(
	"Kira",
	{
		// The Domain providers stay registered for one release: a deployment made before the
		// board moved into the workspace object still lists Domain resources, and a deploy
		// needs their provider to take them away.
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
		// Who else sign-in lets through to the screens; the board still decides who is in.
		const allow = yield* Config.String("KIRA_ALLOW").pipe(Config.withDefault(""))
		// The two databases the board lived in before it moved into the workspace object.
		// Nothing reads or writes them now. They stay declared, so a deploy keeps them and
		// what they hold, until the move has been checked on every deployment; then these
		// two lines and the two folders of table files go.
		yield* Cloudflare.D1.Database("Text", { migrations: "apps/server/migrations" })
		yield* Cloudflare.D1.Database("History", { migrations: "apps/server/history" })
		const server = yield* KiraServer
		// Sign-ins waiting for their person, and the door's clients, grants and tokens (hashed).
		const oauth = yield* Cloudflare.KV.Namespace("OAuth")
		// Sign-in in front of the screens: its own application, so the screens' worker can be
		// told its audience tag. That worker serves static files, and such a worker is not
		// handed who signed in; it checks the token Access signs for this application instead.
		// A local dev run has no sign-in in front of it (its worker is handed the owner as
		// the person), so it declares no application and asks Cloudflare for nothing.
		const { dev } = yield* Alchemy.AlchemyContext
		const signIn = dev
			? undefined
			: yield* Cloudflare.Access.Application("SignIn", {
					type: "self_hosted",
					policies: [{ decision: "allow", include: [...signInRules(owner, allow)] }],
					// A deployment made before this was its own resource keeps its application.
				}).pipe(Alchemy.renamedFrom({ fqn: "App/Access" }))
		const app = yield* Cloudflare.Website.EffectUI("App", {
			rootDir: "apps/app",
			main: "worker.ts",
			env: {
				KIRA: server,
				OAUTH_KV: oauth,
				...(signIn === undefined ? {} : { ACCESS_AUD: signIn.aud }),
			},
			...(signIn === undefined ? {} : { access: signIn }),
			dev: { access: { identity: { email: owner } } },
			// every answer passes the worker, which marks it never to be framed
			assets: { runWorkerFirst: true },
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
