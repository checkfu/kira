import { mkdirSync, writeFileSync } from "node:fs"
import { NO_TOOLS } from "../src/HostedTools.ts"
import type { HostedTools } from "../src/HostedTools.ts"
import { CheckfuApi } from "@checkfu/sdk/Api"
import { assert, describe, it } from "@effect/vitest"
import { NO_CLOUD } from "@kira/board/CloudEnvironment"
import { graphOf } from "@kira/board/AutomationGraph"
import { recordOf } from "@kira/board/JsonValues"
import type { Graph } from "@kira/board/AutomationGraph"
import * as Effect from "effect/Effect"
import * as HttpApi from "effect/http-api/HttpApi"
import type * as HttpApiEndpoint from "effect/http-api/HttpApiEndpoint"
import * as HttpClient from "effect/http/HttpClient"
import type * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as UrlParams from "effect/http/UrlParams"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import * as SchemaRepresentation from "effect/SchemaRepresentation"
import * as Stream from "effect/Stream"
import { recipeDefinition, RECIPES } from "../../app/src/AutomationRecipes.ts"
import { makeCheckfu } from "../src/Checkfu.ts"
import type { Checkfu } from "../src/Checkfu.ts"
import live from "./fixtures/openapi-fc9c5a06.json" with { type: "json" }
import pinned from "./fixtures/openapi-e0ee2863dc.json" with { type: "json" }
import newest from "./fixtures/openapi-bce2a9f6.json" with { type: "json" }

// Every request kira sends the agent service, read by the service's own contract. The service
// refuses a field it doesn't know, so a body written by hand and checked only against a host
// written by hand can be wrong for weeks: a teammate's chat with a shared bot was (KIR-538).
// `@checkfu/sdk` is here for its types of a request alone; no Worker imports it.

/** A request as it was sent: where, under which idempotency key, and its body when it was JSON. */
interface Sent {
	readonly method: string
	readonly path: string
	readonly query?: Readonly<Record<string, string | ReadonlyArray<string>>>
	readonly keyed: boolean
	readonly json: string | null
}

const DOOR = "https://door.example.com"
const HOSTED: HostedTools = {
	servers: [{ type: "url", name: "errors", url: "https://mcp.errors.example/v1" }],
	toolsets: [
		{
			type: "mcp_toolset",
			mcp_server_name: "errors",
			default_config: { enabled: false },
			configs: [
				{ name: "find_errors", enabled: true, permission_policy: { type: "always_allow" } },
			],
		},
	],
	credentials: [{ mcp_server_name: "errors", credential_id: "vcrd_1" }],
}
const SESSION = "sess_01hzy3v9k8q4w2m6n7p5r1t0xa"

/** One thing of every kind the client reads: each reader takes its own fields of it. */
const THING = {
	// whether a conversation was made shorter
	changed: true,
	id: "thing_1",
	name: "thing",
	version: 1,
	status: "active",
	// a budget's own
	scope_kind: "agent",
	scope_resource_id: "agent_2",
	metric: "total_spend_micro_usd",
	window_kind: "monthly",
	hard_limit: 5_000_000,
	spent_units: 0,
	token: "t0ken",
	url: "https://view.example.com",
	signing_secret: "whsec_dGVzdA==",
	expires_at: "2026-12-15T00:00:00Z",
	created_at: "2026-12-15T00:00:00Z",
	data: [],
	next_page: null,
	files: [],
	matches: [],
	truncated: false,
	file_count: 0,
	patch: "",
	patch_truncated: false,
	encoding: "utf8",
	content: "",
	recorded_usage: { input_tokens: 1, output_tokens: 1 },
	unpriced_requests: 1,
	known_cost_micro_usd: 1,
	output: null,
	problems: [],
	checked: 1,
	steps: [],
	domain: null,
	path: "/v1/channels/thing_1",
	// a channel's own: the one person it hears
	senders: { type: "listed", ids: ["U0BEN"] },
	kinds: ["mcp"],
	categories: [],
	agent: { id: "agent_1", model: { id: "house/a" } },
}

const queryOf = (request: HttpClientRequest.HttpClientRequest) => {
	const params = UrlParams.toRecord(
		UrlParams.appendAll(request.urlParams, new URL(request.url).searchParams),
	)
	const delta = params["event_deltas[]"]
	if (typeof delta === "string") {
		params["event_deltas[]"] = [delta]
	}
	// one pair is a list of one: the service reads `metadata=key=value`, and repeats of it, the same
	if (typeof params.metadata === "string") {
		params.metadata = [params.metadata]
	}
	// SessionsHandlers accepts repeated types[] under the OpenAPI name types.
	const types = params["types[]"]
	if (
		types !== undefined &&
		params.types === undefined &&
		new URL(request.url).pathname.endsWith("/events")
	) {
		delete params["types[]"]
		params.types = typeof types === "string" ? [types] : types
	}
	return params
}
const sentOf = (request: HttpClientRequest.HttpClientRequest): Sent => ({
	method: request.method,
	query: queryOf(request),
	path: new URL(request.url).pathname,
	keyed: "idempotency-key" in request.headers,
	json:
		request.body._tag === "Uint8Array" && request.body.contentType.includes("json")
			? new TextDecoder().decode(request.body.body)
			: null,
})

/**
 * The things a host's lists hold, by the list's path. A path in WHOLE is answered with one thing
 * of its own — the body is the thing itself, spread beside what every answer carries — never a
 * page of rows under `data`.
 */
interface Lists {
	readonly [path: string]: Schema.Json
}
// a single answer is bare, as the host sends it; only a list is wrapped in `data` (KIR-1083)
const WHOLE: ReadonlySet<string> = new Set([
	"/v1/catalog_entries/mail/openapi_document",
	"/v1/runs",
	"/v1/usage",
	"/v1/automations/test",
])

/** The document a release publishes of itself. */
type Release = Schema.JsonObject

const readJson = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Json))

/** A host that keeps what it is sent. `lists` are the things its lists hold, by path. */
const capturing = (sent: Array<Sent>, lists: Lists, release: Release = newest) =>
	Layer.succeed(
		HttpClient.HttpClient,
		HttpClient.make((request) =>
			Effect.sync(() => {
				const one = sentOf(request)
				sent.push(one)
				if (one.path === "/openapi.json") {
					return HttpClientResponse.fromWeb(request, Response.json(release))
				}
				const whole: { readonly [key: string]: Schema.Json } = recordOf(lists[one.path])
				// a channel told whom it hears answers with that, as the service answers a change to one
				const told =
					one.method === "POST" && one.path.startsWith("/v1/inbound_channels/") && one.json !== null
						? recordOf(readJson(one.json))["senders"]
						: undefined
				return HttpClientResponse.fromWeb(
					request,
					Response.json(
						WHOLE.has(one.path)
							? { ...THING, ...whole }
							: { ...THING, data: lists[one.path] ?? [], senders: told ?? THING.senders },
					),
				)
			}),
		),
	)

/** The contract's endpoints, each with its path as a pattern. */
const endpoints: ReadonlyArray<{
	readonly of: HttpApiEndpoint.Top
	readonly path: RegExp
}> = (() => {
	const found: Array<{ readonly of: HttpApiEndpoint.Top; readonly path: RegExp }> = []
	HttpApi.reflect(CheckfuApi, {
		onGroup: () => undefined,
		onEndpoint: ({ endpoint }) => {
			const path = endpoint.path.replaceAll(/:[A-Za-z_]+/gu, "[^/]+")
			found.push({ of: endpoint, path: new RegExp(`^${path}$`, "u") })
		},
	})
	// a path with a name in it ("/v1/automations/test_tools") before one that takes any
	const sorted = found.toSorted(
		(a, b) => a.path.source.split("+").length - b.path.source.split("+").length,
	)
	return sorted
})()

const endpointOf = (sent: Sent) =>
	endpoints.find(({ of, path }) => of.method === sent.method && path.test(sent.path))

/** Whether the service makes one thing, not two, of a request sent twice under one key. */
const takesKey = (sent: Sent): boolean =>
	JSON.stringify(endpointOf(sent)?.of.headers?.ast ?? null).includes("idempotency-key")

/** A body's schema, which needs nothing but the body to read it: the contract's own declare no services. */
const readsAlone = (schema: Schema.Top): schema is Schema.Codec<Schema.Json, Schema.Json> =>
	Schema.isSchema(schema)

/** What the contract says of a request: null when it takes it, else why not, in its own words. */
const refusalOf = (sent: Sent): string | null => {
	const line = `${sent.method} ${sent.path}`
	const endpoint = endpoints.find(
		({ of, path }) => of.method === sent.method && path.test(sent.path),
	)
	if (endpoint === undefined) {
		return `${line}: no such route`
	}
	const schemas = [...endpoint.of.payload.values()].flatMap(({ schemas: each }) =>
		[...each].filter(readsAlone),
	)
	if (sent.json === null || schemas.length === 0) {
		return sent.json === null ? null : `${line}: takes no body`
	}
	// as the service's own server reads it (`HttpApi.PayloadParseOptions`): every field it knows, no other
	const read = Schema.decodeResult(Schema.fromJsonString(Schema.Union(schemas)))(sent.json, {
		onExcessProperty: "error",
		errors: "all",
	})
	return read._tag === "Success" ? null : `${line}: ${read.failure.message}`
}

/** An automation with a step of every kind the service runs, as kira sends it. */
const everyStep = (): Graph => {
	const made = graphOf(
		{
			trigger: { kind: "manual" },
			start: "fetch",
			bot: "bot_1",
			budget: 100,
			steps: {
				fetch: {
					kind: "web",
					method: "POST",
					url: "https://status.example.com/{{trigger.body.service}}",
					headers: { "x-team": "ops" },
					body: "{{trigger.body}}",
					retries: { times: 2, backoffSeconds: 5 },
					next: "check",
					failed: "done",
				},
				check: {
					kind: "if",
					rules: [{ when: "{{nodes.fetch.output.down}}", next: "tell" }],
					otherwise: "pick",
				},
				tell: { kind: "agent", prompt: "Say what is down.", next: "pause" },
				pause: { kind: "wait", seconds: 60, next: "ask" },
				ask: { kind: "approve", message: "Page the on-call?", yes: "pick", no: null },
				pick: {
					kind: "decide",
					question: "Is it urgent?",
					paths: { yes: "shape", no: "done" },
				},
				shape: { kind: "transform", template: "{{nodes.fetch.output}}", next: "count" },
				count: { kind: "code", script: "return 1", tools: [], next: "each" },
				each: {
					kind: "loop",
					items: "{{nodes.fetch.output.items}}",
					max: 5,
					each: "one",
					next: "both",
				},
				one: {
					kind: "web",
					method: "GET",
					url: "https://status.example.com/{{trigger.item}}",
					next: null,
				},
				both: { kind: "parallel", branches: ["left", "right"], next: "other" },
				left: { kind: "agent", prompt: "Look left.", next: null },
				right: { kind: "agent", prompt: "Look right.", next: null },
				other: { kind: "sub", automation: "automation_2", next: "done" },
				done: { kind: "end", result: "{{nodes.fetch.output}}" },
			},
		},
		// the automation its last step runs was turned on
		() => true,
	)
	if ("problems" in made) {
		throw new Error(JSON.stringify(made.problems))
	}
	return {
		...made.graph,
		// as `checkTool` and a run name a connected app's tool, with the credential it is called with
		nodes: {
			...made.graph.nodes,
			app: {
				type: "tool",
				target: { type: "mcp", url: "https://mcp.example.com/v1", name: "search" },
				vault_id: "vlt_1",
				credential_id: "vcrd_1",
				arguments: { query: "{{trigger.body.service}}" },
				then: { out: null, error: null },
			},
		},
	}
}

const bot = { kiraId: "agent_1", name: "Max", instructions: "Help.", model: null, person: "Ada" }
const value = Redacted.make("s3cret-value-long-enough")
const started = {
	kiraId: "code_1",
	attempt: "kira-code-1",
	model: "anthropic/claude-sonnet-5-5",
	title: "Fix it",
	text: "Fix it",
}
const chatted = {
	kiraId: "chat_1",
	attempt: "kira-chat-1",
	agent: "agent_host_1",
	vault: "vlt_1",
	title: "Hi",
	text: "Hello",
	files: [{ file: "file_1", path: "chat/notes.txt" }],
}
const apps = {
	signIns: [],
	door: DOOR,
	connections: [
		{
			name: "app_1",
			url: "https://mcp.example.com/v1",
			tools: [
				{ name: "search", ask: false },
				{ name: "send", ask: true },
			],
		},
	],
}

/** Every method of the client, called in each way that changes what it sends. A new one is asked for here. */
const calls = (host: Checkfu) =>
	({
		makeBot: [
			host.makeBot(bot, DOOR, "kira_key_1"),
			host.makeBot({ ...bot, again: 5 }, DOOR, "kira_key_1"),
		],
		makeTeammateKey: [
			host.makeTeammateKey(bot, "life_1", DOOR, "kira_key_1", null),
			host.makeTeammateKey(bot, "life_1", DOOR, "kira_key_2", "vlt_1"),
		],
		dropVault: [host.dropVault("vlt_1")],
		makeFolder: [host.makeFolder("kira-folder-1")],
		dropFolder: [host.dropFolder("memstore_1")],
		keptOutputs: [host.keptOutputs(SESSION)],
		keptFiles: [host.keptFiles("memstore_1")],
		keptFile: [host.keptFile("memstore_1", "mem_1")],
		dropKept: [host.dropKept("memstore_1", "mem_1")],
		makeSecret: [
			host.makeSecret(
				{
					name: "Pager",
					site: "https://api.example.com/v1",
					header: "Authorization",
					before: "Bearer ",
				},
				value,
			),
		],
		replaceSecret: [host.replaceSecret({ vault: "vlt_1", credential: "vcrd_1" }, value)],
		addKey: [
			host.addKey(
				"vlt_1",
				{
					connection: { id: "c1", server: "https://mcp.example.com/v1" },
					header: "Authorization",
					before: "Bearer ",
					by: "Ada",
				},
				value,
			),
		],
		removeKey: [host.removeKey("vlt_1", "vcrd_1")],
		addOAuthCredential: [
			host.addOAuthCredential(
				"vlt_1",
				{
					connection: { id: "c1", server: "https://mcp.example.com/mcp" },
					by: "Ada",
					attempt: "kira-oauth-signin_1",
					clientId: "client_kira_1",
					tokenEndpoint: "https://auth.example.com/token",
					scope: null,
					resource: "https://mcp.example.com/mcp",
					expiresAt: "2026-12-16T00:00:00.000Z",
				},
				{ access: value, refresh: value },
			),
		],
		addCatalogCredential: [
			host.addCatalogCredential(
				"vlt_1",
				{
					service: "chatapp",
					credential: "bot_token",
					by: "Ada",
					attempt: "kira-chat-app-token-1",
				},
				value,
			),
		],
		bindChannel: [
			host.bindChannel({
				type: "chatapp",
				agent: "agent_host_1",
				vault: "vlt_1",
				credential: "vcrd_1",
				sender: "U0BEN",
				application: "A0APP",
				team: "T0TEAM",
				signing: Redacted.make("a-signing-secret-of-a-test"),
			}),
		],
		bindProjectChannel: [
			host.bindProjectChannel({
				type: "chatapp",
				project: "proj_1",
				repo: "https://github.com/acme/api",
				environment: null,
				vaults: ["vlt_2"],
				model: "anthropic/claude-sonnet-5-5",
				vault: "vlt_1",
				credential: "vcrd_1",
				sender: "U0BEN",
				application: "A0APP",
				team: "T0TEAM",
				signing: Redacted.make("a-signing-secret-of-a-test"),
			}),
		],
		memberVault: [host.memberVault("proj_1", "m1")],
		sessionOwner: [host.sessionOwner(SESSION)],
		revokeChannel: [host.revokeChannel("inc_0123456789abcdef01234567")],
		hearing: ["U0BEN", null].map((sender) => host.hearing("inc_0123456789abcdef01234567", sender)),
		channelConversations: [host.channelConversations("inc_0123456789abcdef01234567")],
		channelSteps: [host.channelSteps("inc_0123456789abcdef01234567")],
		updateBot: [
			host.updateBot("agent_host_1", bot),
			host.updateBot("agent_host_1", bot, apps),
			host.updateBot("agent_host_1", { ...bot, skills: [{ artifact: "artifact_1", version: 2 }] }),
		],
		putSkill: [null, { artifact: "artifact_1", version: 1 }].map((kept) =>
			host.putSkill(
				{
					id: "skill_1",
					name: "weekly-report",
					file: "---\n---\n",
					files: [{ path: "scripts/count.sh", encoding: "utf8", content: "ls | wc -l" }],
				},
				"d1",
				kept,
			),
		),
		askAside: [
			host.askAside({
				kiraId: "chat_aside",
				attempt: "chat_aside",
				from: "sesn_1",
				title: "What is that flag?",
				text: "What is that flag?",
				toolsOff: [],
				pagesHeld: false,
			}),
		],
		startChat: [
			host.startChat(chatted),
			host.startChat({ ...chatted, model: "house/b" }),
			host.startChat({
				...chatted,
				folder: "memstore_1",
				teammate: { door: DOOR, mode: "free", toolsOff: [], pagesHeld: false },
			}),
		],
		twin: [null, { agent: "agent_host_1", vault: "vlt_1" }].flatMap((as) =>
			[null, "auto_1"].map((checkfuId) =>
				host.twin({
					kiraId: "automation_1",
					title: "Watch",
					digest: "d",
					checkfuId,
					copiesGone: checkfuId === null ? 0 : 1,
					graph: everyStep(),
					as,
				}),
			),
		),
		runAutomation: [host.runAutomation("auto_1", "run_1", { body: { service: "api" } })],
		signal: [host.signal("arun_1", { node: "wait", visit: 1 })],
		runSessions: [
			host.runSessions({
				id: "arun_1",
				automation_id: "auto_1",
				created_at: "2026-12-15T00:00:00Z",
			}),
		],
		startedFor: [host.startedFor("code_1")],
		archiveAutomation: [host.archiveAutomation("auto_1")],
		automationRun: [host.automationRun("arun_1")],
		stepOutput: [host.stepOutput("arun_1", 1), host.stepOutput("arun_1", 2, "wfbranch_1")],
		archiveAgent: [host.archiveAgent("agent_host_1")],
		agentVersion: [host.agentVersion("agent_host_1")],
		decider: [host.decider(null)],
		askOnce: [host.askOnce({ beside: null, system: "Name it.", text: "Fix the build" })],
		askAs: [host.askAs("agent_1", { system: "Learn.", text: "Ada likes tea." })],
		costOfOne: [host.costOfOne(SESSION)],
		credentials: [host.credentials("vlt_1")],
		testTools: [host.testTools(everyStep())],
		cancelRun: [host.cancelRun("arun_1")],
		resolveApproval: [host.resolveApproval("arun_1", { node: "ask", visit: 1 }, "approved")],
		start: [
			host.start(started),
			// past what one message holds: several, each of which fits
			host.start({ ...started, about: "The project.", text: "A line of it.\n\n".repeat(4000) }),
			host.start({
				...started,
				asks: "never",
				repo: "https://github.com/acme/api",
				branch: "main",
				vaults: ["vlt_2"],
				files: [{ file: "file_1", path: "a/notes.txt" }],
				plan: true,
				spendLimit: 5_000_000,
				effort: "high",
			}),
			host.start({ ...started, asks: "commands_and_files", browser: true }),
			host.start({ ...started, hosted: HOSTED }),
			host.start({ ...started, repo: "https://github.com/acme/api", askOnly: true }),
			host.start({
				...started,
				repo: "https://github.com/acme/web",
				moreRepos: [
					{ repo: "https://github.com/acme/api", name: "api", branch: "next" },
					{ repo: "https://github.com/other/web", name: "other-web" },
				],
			}),
		],
		models: [host.models],
		prices: [host.prices],
		keyFor: [host.keyFor("anthropic", null), host.keyFor("anthropic", "pcrd_1")],
		workspaceVault: [
			host.workspaceVault("https://door.example.com", "a-workspace-key-at-least-24"),
		],
		modelKeys: [host.modelKeys],
		addModelKey: [host.addModelKey("openai", value, "Ada")],
		replaceModelKey: [host.replaceModelKey("pcrd_1", value, "Ada")],
		removeModelKey: [host.removeModelKey("pcrd_1")],
		modelsByProvider: [host.modelsByProvider],
		forgetModels: [host.forgetModels],
		environments: [host.environments],
		vaults: [host.vaults],
		vaultsToPick: [host.vaultsToPick],
		latest: [host.latest(SESSION)],
		words: [host.words(SESSION)],
		answerPlans: [host.answerPlans(SESSION)],
		unanswered: [host.unanswered(SESSION, "ask")],
		cloudEnvironment: [
			host.cloudEnvironment("project_1", NO_CLOUD),
			host.cloudEnvironment("project_1", {
				...NO_CLOUD,
				network: { _tag: "Listed", hosts: ["api.example.com"] },
				apt: ["jq"],
				npm: ["tsx"],
				pip: ["ruff"],
				setup: "echo ready",
				browser: true,
			}),
		],
		catalogEntries: [host.catalogEntries({ query: "mail", page: "p2" })],
		catalogEntry: [host.catalogEntry("mail")],
		catalogActions: [host.catalogActions("mail")],
		testStep: [
			host.testStep({ start: "step_1", nodes: { step_1: { type: "agent" } } }, "step_1", {
				step_1: { output: "hi" },
			}),
		],
		findProjectVault: [host.findProjectVault("project_1")],
		projectVault: [host.projectVault("project_1")],
		addRepoAccess: [
			host.addRepoAccess(
				"vlt_1",
				{ repo: "https://github.com/acme/api", project: "project_1", by: "Ada" },
				value,
			),
		],
		addSecret: [
			host.addSecret(
				"vlt_1",
				{
					name: "API_KEY",
					hosts: ["api.example.com"],
					header: "X-Api-Key",
					before: "",
					kept: { kira_key: "bot_secret", kira_bot: "agent_1" },
					by: "Ada",
				},
				value,
			),
		],
		capRead: [host.capRead(SESSION)],
		setBudget: [
			host.setBudget({ agent: "agent_1", name: "Max", limit: 5_000_000, budget: null }),
			host.setBudget({ agent: "agent_1", name: "Max", limit: 9_000_000, budget: "bdg_1" }),
		],
		readBudget: [host.readBudget("bdg_1")],
		dropBudget: [host.dropBudget("bdg_1")],
		limitSpend: [host.limitSpend(SESSION, 5_000_000), host.limitSpend(SESSION, null)],
		carryOn: [host.carryOn(SESSION, 2)],
		goOnWith: [host.goOnWith(SESSION, 2, { was: "house/a", model: "house/b" })],
		runsOn: [host.runsOn(SESSION)],
		used: [host.used(SESSION)],
		sessionSpend: [host.sessionSpend(SESSION)],
		turnCosts: [host.turnCosts(SESSION, null)],
		actAnswers: [host.actAnswers(SESSION)],
		calls: [host.calls(SESSION)],
		wordsSaid: [host.wordsSaid(SESSION, null), host.wordsSaid(SESSION, 3)],
		message: [
			host.message(SESSION, "Go on", [{ mediaType: "image/png", data: "iVBORw0KGgo=" }], "once-1"),
			host.message(SESSION, "Go on", [], undefined, "steer"),
			host.message(SESSION, "Go on", [], undefined, "queue"),
		],
		interrupt: [host.interrupt(SESSION)],
		wanted: [host.wanted(SESSION)],
		asks: [host.asks(SESSION)],
		askedSince: [host.askedSince(SESSION, 0)],
		confirm: [
			host.confirm(SESSION, "sevt_1", true, null),
			host.confirm(SESSION, "sevt_1", false, "Not now"),
		],
		restoreFiles: [host.restoreFiles(SESSION, "wcmt_1")],
		tellContext: [host.tellContext(SESSION, "Your files were put back.", "files-1")],
		allow: (["works", "plans_first", "only_asks"] as const).flatMap((mode) => [
			host.allow(SESSION, { mode, asks: "never" }, HOSTED),
			host.allow(SESSION, { mode, asks: "commands_and_files" }, NO_TOOLS),
		]),
		runOn: [host.runOn(SESSION, "claude-sonnet-5")],
		compact: [host.compact(SESSION)],
		modelsBeside: [host.modelsBeside(null)],
		approvePlan: [host.approvePlan(SESSION, "sevt_1", "Ada")],
		answerQuestion: [host.answerQuestion(SESSION, "sevt_1", "Blue")],
		runs: [host.runs(SESSION)],
		runDiff: [host.runDiff(SESSION, "run_1")],
		workspaceFile: [host.workspaceFile(SESSION, "README.md")],
		workspaceFolder: [host.workspaceFolder(SESSION, "src", "p2")],
		workspaceSearch: [host.workspaceSearch(SESSION, "todo", "src", 10)],
		outputs: [host.outputs(SESSION)],
		outputHistory: [host.outputHistory(SESSION, "2")],
		attachedFile: [host.attachedFile(SESSION, "/mnt/session/uploads/a/note.txt")],
		fileBytes: [host.fileBytes("file_1")],
		attach: [
			host.attach(
				SESSION,
				{ name: "a.txt", type: "text/plain", bytes: new Uint8Array([97]) },
				"f1",
			),
		],
		hasRoute: [host.hasRoute("POST", "/v1/sessions")],
		lacksRoute: [host.lacksRoute("POST", "/v1/sessions")],
		addWebhook: [host.addWebhook(`${DOOR}/api/host`, ["session.status_idled"])],
		dropWebhook: [host.dropWebhook("wh_1")],
		fork: (["works", "plans_first", "only_asks"] as const).map((mode) =>
			host.fork({
				kiraId: "code_2",
				attempt: `kira-fork-${mode}`,
				from: SESSION,
				at: 4,
				title: "Again",
				mode,
				asks: "never",
				context: "You are in a copy.",
				text: "Try it another way",
				hosted: HOSTED,
			}),
		),
		forks: [host.forks],
		lacks: [host.lacks],
		setsMachines: [host.setsMachines],
		setsBudgets: [host.setsBudgets],
		setsEfforts: [host.setsEfforts],
		dropFile: [host.dropFile("file_1")],
		liveView: [host.liveView(SESSION)],
		end: [host.end(SESSION)],
		syncSession: [
			host.syncSession(SESSION, "agent_1", [{ mcp_server_name: "kira", credential_id: "vcrd_1" }]),
		],
		follow: [
			Stream.runDrain(host.follow(SESSION, 0)),
			Stream.runDrain(host.follow(SESSION, 0, true)),
		],
	}) satisfies Readonly<Record<keyof Checkfu, ReadonlyArray<object>>>

/** What a host needs before anything can run on it: a model, and here a key for its provider. */
const NEW = {
	"/v1/runs": { session_id: SESSION, status: "completed", text: "Fix the build" },
	"/v1/usage": { totals: { requests: 1, unpriced_requests: 0, cost_micro_usd: 12 } },
	"/v1/models": [{ id: "anthropic/claude-sonnet-5-5" }],
	"/v1/provider_credentials": [
		{ id: "pcrd_0123456789abcdef0123456789abcdef", provider: "anthropic" },
	],
	// what GET /v1/catalog_entries/mail/openapi_document answers: an openapi_toolset whose
	// document is OpenAPI 3.1, as the service's own CatalogOpenApiToolset says (Schemas.js)
	"/v1/catalog_entries/mail/openapi_document": {
		type: "openapi_toolset",
		name: "mail",
		document: {
			openapi: "3.1.0",
			info: { title: "Mail", version: "1" },
			paths: {
				"/messages": {
					get: {
						operationId: "search_messages",
						summary: "Search messages.",
						parameters: [
							{ name: "query", in: "query", required: true, schema: { type: "string" } },
						],
						responses: { "200": { description: "Found." } },
					},
					post: {
						summary: "Send a message.",
						requestBody: {
							required: true,
							content: {
								"application/json": {
									schema: {
										type: "object",
										properties: { to: { type: "string" }, text: { type: "string" } },
										required: ["to", "text"],
									},
								},
							},
						},
						responses: { "201": { description: "Sent." } },
					},
				},
			},
		},
	},
	"/v1/automations/test": {
		verdict: "failed",
		steps: [],
		text: null,
		action: { type: "tool", node: "step_1", name: "search", arguments: { query: "hi" } },
	},
}

/** One kira has used before: what it finds there it changes or uses, and makes no second of. */
const USED = {
	...NEW,
	"/v1/automations/test": {
		verdict: "failed",
		steps: [],
		text: null,
		action: { type: "tool", node: "step_1", name: "search", arguments: { query: "hi" } },
	},
	// a coding agent made before its provider's key was saved: it is told the key
	"/v1/agents": [
		{
			id: "agent_code_1",
			version: 3,
			model: { id: "anthropic/claude-sonnet-5-5" },
			metadata: {
				kira: "code",
				kira_harness: "pi",
				kira_provider: "anthropic",
				kira_plan: "2",
			},
		},
	],
	"/v1/environments": [{ id: "env_1", name: "kira-bots", config: { type: "cloud" } }],
	"/v1/vaults": [{ id: "vlt_1", display_name: "Keys" }],
	"/v1/vaults/vlt_1/credentials": [
		{
			id: "vcrd_2",
			auth: {
				type: "static_secret",
				scope: { match: "prefix", targets: ["https://github.com/acme"] },
			},
		},
	],
	"/v1/vaults/thing_1/credentials": [
		{ id: "vcrd_1", display_name: "Kira door", auth: { type: "static_secret" } },
	],
}

// What kira sends that the `checkfu` package here doesn't know and the pinned release does. Each is
// checked against that release's own document below, and an older host answers it with a 404. With
// the package moved past the release that brought them this list is empty, and the test asks for that.
const SINCE_THE_PACKAGE: ReadonlyArray<RegExp> = [
	/^POST \/v1\/runs: no such route$/u,
	/^POST \/v1\/sessions\/[^/]+\/compact: no such route$/u,
]

// Sent under no key, so a lost answer may leave two: a person's own words to a session, and a stop,
// which is the same said twice. To be emptied, not added to (KIR-554).
const UNKEYED: ReadonlyArray<string> = [`POST /v1/sessions/${SESSION}/events`]

interface Operation {
	readonly body?: Schema.JsonObject
	readonly query?: Schema.JsonObject
	readonly required?: boolean
}
const checkSchema = (schema: Schema.JsonObject, value: unknown) => {
	const codec = SchemaRepresentation.fromJsonSchemaDocument(
		{ dialect: "draft-2020-12", schema, definitions: pinned.definitions },
		{ patterns: "apply" },
	)
	if (!readsAlone(codec)) {
		return "cannot read schema"
	}
	const result = Schema.decodeUnknownResult(codec)(value, { onExcessProperty: "error" })
	return result._tag === "Success" ? null : result.failure.message
}
const operations = Object.entries(pinned.paths).flatMap(([path, methods]) =>
	Object.entries<Operation>(methods).map(([method, operation]) => ({
		method: method.toUpperCase(),
		pattern: new RegExp("^" + path.replaceAll(/\{[^}]+\}/gu, "[^/]+") + "$", "u"),
		operation,
	})),
)
const pinnedRefusal = (sent: Sent): string | null => {
	const line = sent.method + " " + sent.path
	const found = operations.find(
		({ method, pattern }) => method === sent.method && pattern.test(sent.path),
	)
	if (!found) {
		return line + ": missing operation"
	}
	const { query, body, required } = found.operation
	const params = sent.query ?? {}
	const error = query
		? checkSchema(query, params)
		: Object.keys(params).length > 0
			? "unexpected query"
			: null
	if (error) {
		return line + ": " + error
	}
	if (sent.json === null) {
		return required ? line + ": missing body" : null
	}
	if (!body) {
		return line + ": unexpected body"
	}
	const reason = checkSchema(body, JSON.parse(sent.json))
	return reason === null ? null : line + ": " + reason
}

const sentTo = (lists: Lists, release: Release = newest) =>
	Effect.gen(function* () {
		const sent: Array<Sent> = []
		const host = yield* makeCheckfu(
			{ url: "https://host.test", key: Redacted.make("k") },
			capturing(sent, lists, release),
		)
		for (const [method, ways] of Object.entries(calls(host))) {
			for (const way of ways) {
				// a call that fails at an answer may have had more to send: each must go to its end
				const one: Effect.Effect<unknown, { readonly _tag: string }> = way
				const result = yield* Effect.result(one)
				assert.strictEqual(result._tag, "Success", `${method}: ${JSON.stringify(result)}`)
			}
		}
		// the service's own document is a public file beside its API, not one of its endpoints
		return sent.filter(({ path }) => path !== "/openapi.json")
	})

const current = recordOf(
	readJson(
		JSON.stringify(newest, (key, value: unknown) => (key === "harness" ? undefined : value)),
	),
)

const publicRequest = ({ method, path, query, keyed, json }: Sent) => {
	const request = {
		method,
		path,
		query: query && Object.keys(query).length > 0 ? query : undefined,
		keyed: keyed || undefined,
		body: json === null ? undefined : readJson(json),
	}
	// Keep field names and nesting, without publishing credentials or embedded instructions.
	return JSON.stringify(request, (key, value: unknown) => {
		if (typeof value !== "string") {
			return value
		}
		switch (key) {
			case "access_token":
			case "refresh_token":
			case "token":
			case "signing_secret":
			case "key":
				return "example-credential-for-tests-only"
			case "script":
				return value === "echo ready" ? value : "return 1"
			case "instructions":
			case "system":
			case "prompt":
			case "description":
			case "text":
				return "Example message."
			default:
				return value
		}
	}).replaceAll(/kira/giu, "demo")
}

const exportRequested = process.env["EXPORT_CLIENT_REQUESTS"] === "1"

it.effect("exports synthetic client requests for release checks", () =>
	Effect.gen(function* () {
		const sent = [...(yield* sentTo(NEW, current)), ...(yield* sentTo(USED, current))]
		const channel = sent.find((one) => one.method === "POST" && one.path === "/v1/inbound_channels")
		assert.isDefined(channel)
		const unique = new Set([channel, ...sent].map(publicRequest))
		const requests = [...unique].map((line) => readJson(line))
		const output = JSON.stringify(requests, null, "\t") + "\n"
		assert.notMatch(output, /kira|s3cret|t0ken|a-signing-secret|a-workspace-key|Bearer k/iu)
		if (exportRequested) {
			mkdirSync(".vitest", { recursive: true })
			writeFileSync(".vitest/client-requests.json", output)
		}
	}),
)

describe("what kira sends the agent service", () => {
	it.effect("omits the retired harness on hosts that no longer offer it", () =>
		Effect.gen(function* () {
			const sent = yield* sentTo(NEW, current)
			const runtime = sent.find(
				({ path, method }) => method === "POST" && path.endsWith("/runtime"),
			)
			assert.deepStrictEqual(readJson(runtime?.json ?? "null"), { model: "claude-sonnet-5" })
			for (const request of sent) {
				assert.notProperty(request.query ?? {}, "harness")
				if (request.path === "/v1/agents" && request.json !== null) {
					assert.notProperty(recordOf(readJson(request.json)), "harness")
				}
			}
		}),
	)

	it("rejects an absent operation and invalid query or body at the pin", () => {
		const read = { method: "GET", path: "/v1/sessions", keyed: false, json: null }
		assert.match(pinnedRefusal({ ...read, path: "/absent" }) ?? "", /missing operation/u)
		assert.isString(pinnedRefusal({ ...read, query: { limit: "101" } }))
		assert.isString(pinnedRefusal({ ...read, query: { typo: "1" } }))
		assert.isString(pinnedRefusal({ ...read, method: "POST", json: '{"typo":true}' }))
	})
	for (const [which, lists] of [
		["new", NEW],
		["used before", USED],
	] as const) {
		it.effect(`matches pinned query and body schemas on a host that is ${which}`, () =>
			Effect.gen(function* () {
				const sent = yield* sentTo(lists, pinned)
				assert.deepStrictEqual(
					sent.flatMap((one) => pinnedRefusal(one) ?? []),
					[],
				)
			}),
		)
		it.effect(`is taken by the service's own contract, whole: a host that is ${which}`, () =>
			Effect.gen(function* () {
				const refused = (yield* sentTo(lists)).flatMap((one) => refusalOf(one) ?? [])
				if (refused.length > 0) {
					yield* Effect.log(`REFUSED: ${JSON.stringify(refused)}`)
				}

				assert.deepStrictEqual(
					refused.filter((why) => !SINCE_THE_PACKAGE.some((known) => known.test(why))),
					[],
				)
				// one the pinned release takes now is not left excused
				assert.deepStrictEqual(
					SINCE_THE_PACKAGE.filter((known) => !refused.some((why) => known.test(why))),
					[],
				)
			}),
		)
	}

	// the release live runs: what kira can ask of it another way it does, so what is left is only the
	// calls that release has no route for, which its pages don't offer
	it.effect("is taken whole by the older release, but for the calls it has no route for", () =>
		Effect.gen(function* () {
			const refused = (yield* sentTo(USED, live)).flatMap((one) => refusalOf(one) ?? [])
			assert.deepStrictEqual(
				refused.filter((why) => !/: no such route$/u.test(why)),
				[],
			)
		}),
	)

	it.effect("takes each starter a new automation can begin from, as its gallery fills it in", () =>
		Effect.gen(function* () {
			const filled = {
				channel: "launch",
				label: "lbl_bug",
				person: "bea@example.com",
				priority: "high",
			}
			for (const release of [live, newest, pinned]) {
				const sent: Array<Sent> = []
				const host = yield* makeCheckfu(
					{ url: "https://host.test", key: Redacted.make("k") },
					capturing(sent, NEW, release),
				)
				for (const recipe of RECIPES) {
					const made = graphOf(recipeDefinition(recipe, "bot_1", "UTC", filled), () => true)
					if ("problems" in made) {
						return assert.fail(`${recipe.name}: ${JSON.stringify(made.problems)}`)
					}
					yield* host.twin({
						kiraId: recipe.id,
						title: recipe.name,
						digest: "d",
						checkfuId: null,
						copiesGone: 0,
						graph: made.graph,
						as: null,
					})
				}
				if (release === pinned) {
					assert.deepStrictEqual(
						sent
							.filter((one) => one.path !== "/openapi.json")
							.flatMap((one) => pinnedRefusal(one) ?? []),
						[],
					)
				}
				const bodies = sent.filter(({ json }) => json !== null)
				assert.isAtLeast(bodies.length, RECIPES.length)
				assert.deepStrictEqual(
					bodies.flatMap((one) => refusalOf(one) ?? []),
					[],
				)
			}
		}),
	)

	it.effect("says which it is when the service makes a thing once for a key", () =>
		Effect.gen(function* () {
			const bare = (yield* sentTo(NEW)).filter((one) => !one.keyed && takesKey(one))
			assert.deepStrictEqual(
				[...new Set(bare.map(({ method, path }) => `${method} ${path}`))],
				[...UNKEYED],
			)
		}),
	)

	it.effect("covers every method the client has", () =>
		Effect.gen(function* () {
			const host = yield* makeCheckfu(
				{ url: "https://host.test", key: Redacted.make("k") },
				capturing([], NEW),
			)
			assert.deepStrictEqual(Object.keys(calls(host)).toSorted(), Object.keys(host).toSorted())
		}),
	)

	it("is refused, as the service refuses it, for a field beside the ones it knows", () => {
		const teammate = (agent: {
			readonly mcp_servers?: []
			readonly overrides?: { readonly mcp_servers: [] }
		}) =>
			refusalOf({
				method: "POST",
				path: "/v1/sessions",
				keyed: true,
				json: JSON.stringify({ agent: { type: "agent", id: "agent_1", ...agent } }),
			})
		assert.isNull(teammate({ overrides: { mcp_servers: [] } }))
		assert.match(teammate({ mcp_servers: [] }) ?? "", /excess property/u)
	})
})
