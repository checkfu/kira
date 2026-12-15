import * as Cloudflare from "@alchemy.run/cloudflare"
import { ACCESS_TEAM } from "@kira/board/AccessToken"
import { MAIL_ADDRESS } from "@kira/board/HookSecret"
import { FRAME_HEADERS_FILE, signInRules } from "@kira/board/ScreensDoor"
import { ASSETS_PATH } from "./apps/app/AssetFiles.ts"
import { COMPATIBILITY_DATE } from "@kira/server/CompatibilityDate"
import KiraCollector from "@kira/server/KiraCollector"
import KiraMail from "@kira/server/KiraMail"
import KiraServerLive from "@kira/server/KiraServer"
import { KiraServer } from "@kira/server/Server"
import * as Alchemy from "alchemy"
import * as Output from "alchemy/Output"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import { LIMITS } from "./apps/door/src/Limits.ts"
import { CONSENT_PATH } from "./apps/door/src/Waiting.ts"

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
		const owner = yield* Config.String("KIRA_OWNER_EMAIL")
		// Who else sign-in lets through to the screens; the board still decides who is in.
		const allow = yield* Config.String("KIRA_ALLOW").pipe(Config.withDefault(""))
		// Where a local run's door is reached from outside (a tunnel to it), so bots that live on
		// the host can call it. A deployment's door has its own address and needs none.
		const doorUrl = yield* Config.String("KIRA_DOOR_URL").pipe(Config.withDefault(""))
		const server = yield* KiraServer.pipe(Effect.provide(KiraServerLive))
		// Kira's own Tail Worker: errors from the Workers that name it as a tail consumer, grouped on
		// the board. The app's and the door's do here; a team's Worker names it in its own config. The
		// server can't: the collector binds it, so it is made first. The README says where its faults,
		// and those of the workspace and the machines it holds, are found.
		// A Tail Worker needs the paid Workers plan. Whoever deploys on the free plan sets
		// KIRA_COLLECTOR=off: no collector is made and no Worker names one, and Errors and Deploys
		// stay empty. Anything else, or nothing, keeps it: a deployment that has one is unchanged.
		const collected =
			(yield* Config.String("KIRA_COLLECTOR").pipe(Config.withDefault("on")))
				.trim()
				.toLowerCase() !== "off"
		const collector = collected ? yield* KiraCollector : undefined
		const tailed = collector === undefined ? {} : { tailConsumers: [collector] }
		// Kira's mail worker, for automations started by an email: made only for a workspace with a
		// mail address. It changes nothing of the domain's own routing, where its person points that
		// one address at the worker by hand (see the README). Set to what is no address, or one with a
		// "+" of its own, it fails the deploy.
		const mailAddress = yield* Config.schema(
			Schema.String.check(Schema.isPattern(MAIL_ADDRESS)),
			"KIRA_EMAIL_ADDRESS",
		).pipe(Config.withDefault(""))
		const mail = mailAddress === "" ? undefined : yield* KiraMail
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
					// what the sign-in page says it logs in to: without it the page names the
					// resource ("Kira-SignIn-<stage>-<letters>"), which reads as nothing a person knows
					name: "Kira",
					type: "self_hosted",
					policies: [{ decision: "allow", include: [...signInRules(owner, allow)] }],
					// A deployment made before this was its own resource keeps its application.
				}).pipe(Alchemy.renamedFrom({ fqn: "App/Access" }))
		// The account's Access team, so only its tokens are believed and only its keys are asked for.
		// Unset, any team's token made for this application is. A malformed one fails the deploy.
		const team = yield* Config.schema(
			Schema.Union([Schema.Literal(""), Schema.String.check(Schema.isPattern(ACCESS_TEAM))]),
			"KIRA_ACCESS_TEAM",
		).pipe(Config.withDefault(""))
		const app = yield* Cloudflare.Website.EffectUI("App", {
			rootDir: "apps/app",
			main: "worker.ts",
			compatibility: { date: COMPATIBILITY_DATE },
			env: {
				KIRA: server,
				OAUTH_KV: oauth,
				...(signIn === undefined ? {} : { ACCESS_AUD: signIn.aud }),
				...(team === "" ? {} : { ACCESS_TEAM: team }),
				...(dev && doorUrl !== "" ? { DOOR_URL: doorUrl } : {}),
				...(mailAddress === "" ? {} : { MAIL_ADDRESS: mailAddress.toLowerCase() }),
			},
			...(signIn === undefined ? {} : { access: signIn }),
			dev: { access: { identity: { email: owner } } },
			// Pages and files are served without the worker, marked never to be framed by the asset
			// layer. The worker answers what is asked of the board and the sign-in's consent page, and
			// marks its own answers the same. It also answers /assets: a built file there never
			// changes, so it is kept a year, and one that is not there is a 404, not the index page
			// the asset layer gives a path it has no file for (apps/app/AssetFiles.ts).
			assets: {
				runWorkerFirst: ["/api/*", CONSENT_PATH, `${ASSETS_PATH}*`],
				headers: FRAME_HEADERS_FILE,
			},
			...tailed,
		})
		// The agent door: MCP and OAuth, outside Access. Sign-in happens on the app's /connect.
		// Named after the app, so the app's settings can show where the door is.
		const door = yield* Cloudflare.Worker("Door", {
			name: app.workerName.pipe(Output.map((name) => name.replace(/^kira-app-/u, "kira-door-"))),
			main: "apps/door/src/Door.worker.ts",
			env: {
				KIRA: server,
				OAUTH_KV: oauth,
				APP_URL: app.url.as<string>(),
				SIGN_IN_LIMIT: Cloudflare.RateLimit("SIGN_IN_LIMIT", LIMITS.SIGN_IN_LIMIT),
				CALL_LIMIT: Cloudflare.RateLimit("CALL_LIMIT", LIMITS.CALL_LIMIT),
				HOOK_LIMIT: Cloudflare.RateLimit("HOOK_LIMIT", LIMITS.HOOK_LIMIT),
			},
			compatibility: { date: COMPATIBILITY_DATE, flags: ["global_fetch_strictly_public"] },
			// the door is outside Access: only the version deployed now answers, never an older one
			// at its preview address
			workersDev: { enabled: true, previewsEnabled: false },
			...tailed,
		})
		return {
			app: app.url.as<string>(),
			door: door.url.as<string>(),
			// the worker to send the mail address's email to, in its domain's Email Routing
			...(mail === undefined ? {} : { mail: mail.workerName }),
		}
	}),
)
