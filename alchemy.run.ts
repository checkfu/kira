import * as Cloudflare from "@alchemy.run/cloudflare"
import { CloudflareEnvironment } from "@alchemy.run/cloudflare"
import { accessTeamAt } from "@kira/board/AccessToken"
import { MAIL_ADDRESS } from "@kira/board/HookSecret"
import { PAGE_HEADERS_FILE } from "@kira/board/ScreensDoor"
import { ANYONE, vouchingForAccount, vouchingSetting } from "@kira/board/Vouching"
import { ASSETS_PATH } from "./apps/app/AssetFiles.ts"
import { COMPATIBILITY_DATE } from "@kira/server/CompatibilityDate"
import { WORKER_LOGS } from "@kira/server/WorkerLogs"
import KiraMail from "@kira/server/KiraMail"
import KiraServerLive from "@kira/server/KiraServer"
import { KiraServer, SealingKeyText, StartingBackupText, VouchingText } from "@kira/server/Server"
import { startingBackupText } from "@kira/server/StartingBackup"
import { PREVIEW_DOMAIN, PREVIEW_DOMAIN_KEY } from "@kira/board/PreviewNames"
import * as Alchemy from "alchemy"
import * as accounts from "@distilled.cloud/cloudflare/accounts"
import * as zeroTrust from "@distilled.cloud/cloudflare/zero-trust"
import * as Output from "alchemy/Output"
import { Random } from "alchemy/Random"
import * as Config from "effect/Config"
import * as ConfigProvider from "effect/ConfigProvider"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { LIMITS } from "./apps/door/src/Limits.ts"
import { CONSENT_PATH } from "./apps/door/src/Waiting.ts"
import { stagePeople } from "./tools/StagePeople.ts"

/**
 * The people of the Cloudflare account being deployed to, read with the deploy's own sign-in. A
 * deploy that cannot read them stops, in words: a workspace nobody can start is not a deploy.
 */
const accountPeople = CloudflareEnvironment.current.pipe(
	Effect.flatMap(({ accountId }) =>
		accounts.listMembers.items({ accountId }).pipe(Stream.runCollect),
	),
	Effect.mapBoth({
		onSuccess: (members) => vouchingForAccount(Array.from(members)),
		onFailure: (error) =>
			new Config.ConfigError(
				new ConfigProvider.SourceError({
					message: `Could not read the people of the Cloudflare account, to let them into the workspace (needs "Account Settings: Read"): ${String(error)}`,
					cause: error,
				}),
			),
	}),
)

const noTeam = (why: string, cause?: unknown) =>
	new Config.ConfigError(
		new ConfigProvider.SourceError({
			message: `Could not read which Access team signs people in, so nobody could sign in to the workspace (turn on Zero Trust for the account; needs "Access: Organizations: Read"): ${why}`,
			cause,
		}),
	)

/**
 * The address of the account's own Access team, whose tokens alone the screens' worker believes. A
 * deploy that cannot read it stops, in words: without it that worker lets nobody in.
 */
const accountTeam = CloudflareEnvironment.current.pipe(
	Effect.flatMap(({ accountId }) => zeroTrust.listOrganizationsForAccount({ accountId })),
	Effect.mapError((error) => noTeam(String(error), error)),
	Effect.flatMap(({ authDomain }) => {
		const team = accessTeamAt(authDomain)
		return team === undefined
			? Effect.fail(noTeam(`its domain is ${JSON.stringify(authDomain)}`))
			: Effect.succeed(team)
	}),
)

/** The domain running apps are shown at, in this account. A deploy that names another stops, in words. */
const previewZone = (domain: string) =>
	CloudflareEnvironment.current.pipe(
		Effect.flatMap(({ accountId }) => Cloudflare.Zone.findZoneByName({ accountId, name: domain })),
		Effect.mapError((cause) => noPreviews(domain, cause)),
		Effect.flatMap((zone) =>
			zone === undefined ? Effect.fail(noPreviews(domain)) : Effect.succeed({ zoneId: zone.id }),
		),
	)
const noPreviews = (domain: string, cause?: unknown) =>
	new Config.ConfigError(
		new ConfigProvider.SourceError({
			message: `Could not find ${domain} among this Cloudflare account's domains, to show running apps at (${PREVIEW_DOMAIN_KEY}; needs "Zone: Read")`,
			cause,
		}),
	)

// The stack's name is the identity of every resource it holds, and a deployment is updated only by a
// deploy under the name it was made under: another spelling makes a second, empty deployment beside
// the first (apps/server/test/StackName.test.ts). The production deployment was moved to this
// spelling on 2026-12-17 by copying its state records.
export default Alchemy.Stack(
	"kira",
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
		// Who a local run is signed in as; a deployment has no such person, it asks who signs in.
		const owner = yield* Config.String("KIRA_OWNER_EMAIL").pipe(
			Config.withDefault("you@example.com"),
		)
		// Where a local run's door is reached from outside (a tunnel to it), so bots that live on
		// the host can call it. A deployment's door has its own address and needs none.
		const { dev } = yield* Alchemy.AlchemyContext
		const stagePort = dev
			? yield* Config.Number("KIRA_STAGE_DOOR_PORT").pipe(Config.withDefault(0))
			: 0
		const doorUrl =
			stagePort === 0
				? yield* Config.String("KIRA_DOOR_URL").pipe(Config.withDefault(""))
				: `http://localhost:${stagePort}`
		// Whom the workspace lets in without an invitation: the people of the Cloudflare account it
		// is deployed to, as they are now. A local run has no account and is its owner's alone.
		const vouching = dev ? ANYONE : yield* accountPeople
		// The backup a local run's workspace starts from (the look and goldens stages hold their scenes
		// so): said as a setting, or read from the file one names; a deployment is never given one.
		const starting = dev ? yield* startingBackupText : ""
		// made by the first deploy and kept in the stack's own state by every later one
		const sealing = yield* Random("SealingKey", { bytes: 32 })
		const server = yield* KiraServer.pipe(
			Effect.provide(
				KiraServerLive.pipe(
					Layer.provide(
						Layer.mergeAll(
							Layer.succeed(VouchingText, vouchingSetting(vouching)),
							Layer.succeed(StartingBackupText, starting),
							Layer.succeed(SealingKeyText, { key: sealing.text }),
						),
					),
				),
			),
		)
		// kira's mail worker, for automations started by an email: made only for a workspace with a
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
		// Access only proves an address is someone's, so it lets everyone through: whether that
		// address may be in the workspace is the board's to say, from whom it vouches for.
		// A local dev run has no sign-in in front of it (its worker is handed the owner as
		// the person), so it declares no application and asks Cloudflare for nothing.
		const signIn = dev
			? undefined
			: {
					team: yield* accountTeam,
					application: yield* Cloudflare.Access.Application("SignIn", {
						// what the sign-in page says it logs in to: without it the page names the
						// resource ("kira-SignIn-<stage>-<letters>"), which reads as nothing a person knows
						name: "kira",
						type: "self_hosted",
						policies: [{ decision: "allow", include: ["everyone"] }],
						// how long a sign-in lasts before the person signs in again: a month, as web apps
						// people use every day keep it (Cloudflare's own default is a day)
						sessionDuration: "720h",
						// A deployment made before this was its own resource keeps its application.
					}).pipe(Alchemy.renamedFrom({ fqn: "App/Access" })),
				}
		const app = yield* Cloudflare.Website.EffectUI("App", {
			rootDir: "apps/app",
			main: "worker.ts",
			// it fetches an app's logo for a member: only an address on the public web, whatever a
			// name leads to (apps/app/LogoProxy.ts)
			compatibility: { date: COMPATIBILITY_DATE, flags: ["global_fetch_strictly_public"] },
			observability: WORKER_LOGS,
			env: {
				KIRA: server,
				OAUTH_KV: oauth,
				...(signIn === undefined
					? {}
					: { ACCESS_AUD: signIn.application.aud, ACCESS_TEAM: signIn.team }),
				...(dev && doorUrl !== "" ? { DOOR_URL: doorUrl } : {}),
				...(mailAddress === "" ? {} : { MAIL_ADDRESS: mailAddress.toLowerCase() }),
			},
			...(signIn === undefined ? {} : { access: signIn.application }),
			dev: { access: { identity: { email: owner } } },
			// Pages and files are served without the worker, marked never to be framed by the asset
			// layer. The worker answers what is asked of the board and the sign-in's consent page, and
			// marks its own answers the same. It also answers /assets: a built file there never
			// changes, so it is kept a year, and one that is not there is a 404, not the index page
			// the asset layer gives a path it has no file for (apps/app/AssetFiles.ts).
			assets: {
				runWorkerFirst: ["/api/*", CONSENT_PATH, `${ASSETS_PATH}*`],
				headers: PAGE_HEADERS_FILE,
			},
		})
		// A stage's other people, each at an address of their own on this machine (tools/As.worker.ts): the
		// app's worker once more, over the same server. Never in a deployment, whatever it was told.
		const people = yield* stagePeople(dev)
		const as =
			!dev || people === ""
				? undefined
				: yield* Cloudflare.Worker("As", {
						main: "tools/As.worker.ts",
						compatibility: { date: COMPATIBILITY_DATE, flags: ["global_fetch_strictly_public"] },
						observability: WORKER_LOGS,
						env: {
							ASSETS: app,
							KIRA: server,
							OAUTH_KV: oauth,
							PEOPLE: people,
							BUILD: app.url.as<string>(),
							...(doorUrl === "" ? {} : { DOOR_URL: doorUrl }),
						},
					})
		// The agent door: MCP and OAuth, outside Access. Sign-in happens on the app's /connect.
		// Named after the app, so the app's settings can show where the door is.
		const door = yield* Cloudflare.Worker("Door", {
			name: app.workerName.pipe(Output.map((name) => name.replace(/^kira-app-/u, "kira-door-"))),
			main: "apps/door/src/Door.worker.ts",
			...(stagePort === 0 ? {} : { dev: { port: stagePort, strictPort: true } }),
			env: {
				KIRA: server,
				OAUTH_KV: oauth,
				APP_URL: app.url.as<string>(),
				SIGN_IN_LIMIT: Cloudflare.RateLimit("SIGN_IN_LIMIT", LIMITS.SIGN_IN_LIMIT),
				CALL_LIMIT: Cloudflare.RateLimit("CALL_LIMIT", LIMITS.CALL_LIMIT),
				HOOK_LIMIT: Cloudflare.RateLimit("HOOK_LIMIT", LIMITS.HOOK_LIMIT),
				GUEST_LIMIT: Cloudflare.RateLimit("GUEST_LIMIT", LIMITS.GUEST_LIMIT),
				KEY_LIMIT: Cloudflare.RateLimit("KEY_LIMIT", LIMITS.KEY_LIMIT),
			},
			compatibility: { date: COMPATIBILITY_DATE, flags: ["global_fetch_strictly_public"] },
			observability: WORKER_LOGS,
			// the door is outside Access: only the version deployed now answers, never an older one
			// at its preview address
			workersDev: { enabled: true, previewsEnabled: false },
		})
		// Sessions' running apps, shown on other devices: a Worker on every name under a domain of this
		// account that serves nothing else, never the app's or the door's. Without one there is none. A
		// name under the domain itself is all its certificate covers, so it is a whole domain here.
		const previewDomain = yield* Config.schema(
			Schema.String.check(Schema.isPattern(PREVIEW_DOMAIN)),
			PREVIEW_DOMAIN_KEY,
		).pipe(Config.withDefault(""))
		if (previewDomain !== "" && !dev) {
			const { zoneId } = yield* previewZone(previewDomain)
			// nothing is at the address: the Worker answers before it is ever asked
			yield* Cloudflare.DNS.Record("PreviewNames", {
				zoneId,
				type: "AAAA",
				name: `*.${previewDomain}`,
				content: "100::",
				proxied: true,
			})
			yield* Cloudflare.Worker("Preview", {
				main: "apps/door/src/Preview.worker.ts",
				env: {
					KIRA: server,
					APP_URL: app.url.as<string>(),
					PREVIEW_DOMAIN: previewDomain,
					PREVIEW_LIMIT: Cloudflare.RateLimit("PREVIEW_LIMIT", LIMITS.PREVIEW_LIMIT),
				},
				compatibility: { date: COMPATIBILITY_DATE, flags: ["global_fetch_strictly_public"] },
				observability: WORKER_LOGS,
				routes: [{ pattern: `*.${previewDomain}/*`, zoneId }],
				workersDev: false,
			})
		}
		return {
			app: app.url.as<string>(),
			door: door.url.as<string>(),
			...(as === undefined ? {} : { people: as.url.as<string>() }),
			// the worker to send the mail address's email to, in its domain's Email Routing
			...(mail === undefined ? {} : { mail: mail.workerName }),
		}
	}),
)
