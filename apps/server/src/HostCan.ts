import * as Schema from "effect/Schema"

// What the agent service's release can do, read from the OpenAPI document it publishes. kira chooses
// how to ask from this, before it asks: a refusal is then always about the request itself, and is
// said as that, never taken for an older release.

/** What kira asks of the service that a release may not have: where it is sent, and the words it needs. */
const ASKED = {
	/** a bot's browser, and its search of the web */
	botTools: { path: "/v1/agents", words: ["browser_toolset", "web_search"] },
	/** how hard a bot thinks */
	botEffort: { path: "/v1/agents", words: ["effort", "xhigh"] },
	/** tools of kira's own in a coding session: its plan, its questions */
	ownTools: { path: "/v1/agents", words: ["agent_toolset", "custom"] },
	/** an agent that stops for a yes before a command or a file change */
	asks: { path: "/v1/agents", words: ["permission_policy", "always_ask"] },
	/** a browser on the machine a bot works on */
	browsers: { path: "/v1/environments", words: ["browser"] },
	/** how big a project's machines are, and how long one stays up idle */
	machines: { path: "/v1/environments", words: ["machine"] },
	/** whether a message sent while the agent works is read at once or waits */
	whileRunning: { path: "/v1/sessions/{session_id}/events", words: ["while_running"] },
	/** a held call allowed with its person's words in place of the agent's */
	editedInput: { path: "/v1/sessions/{session_id}/events", words: ["edited_input"] },
	/**
	 * a workspace's model keys are kept and changed there. Read from the routes, not from words:
	 * `has` on no words would take any release for one that has it
	 */
	modelKeys: { path: "/v1/provider_credentials", words: [] },
} as const

type Asked = keyof typeof ASKED
/** Each thing kira asks of the service, and whether its release has it. */
export type HostCan = Readonly<Record<Asked, boolean>>

/**
 * What a service whose document could not be read is taken for: a current one. Nothing newer than the
 * release kira deploys is among it.
 */
export const CURRENT_HOST: HostCan = {
	botTools: true,
	botEffort: true,
	ownTools: true,
	asks: true,
	browsers: true,
	machines: true,
	whileRunning: true,
	editedInput: false,
	modelKeys: true,
}

/** A release as kira keeps it: its calls ("get /v1/sessions/{session_id}") and what it can do. */
export interface HostRelease {
	readonly routes: ReadonlySet<string>
	readonly keyedPosts: ReadonlySet<string>
	readonly can: HostCan
	readonly requiresHarness: boolean
}

/** The published document, as much of it as is read. */
export const OpenApi = Schema.Struct({
	paths: Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.Json)),
	components: Schema.optionalKey(Schema.Json),
})

/** The document is read whole as it comes: here is only told which shape a part of it has. */
const isList = (part: Schema.Json | undefined): part is Schema.JsonArray => Array.isArray(part)
const isObject = (part: Schema.Json | undefined): part is Schema.JsonObject =>
	typeof part === "object" && part !== null && !isList(part)

/** Every name and value written in part of the document, following what it refers to elsewhere in it. */
const wordsIn = (document: Schema.Json, part: Schema.Json | undefined): ReadonlySet<string> => {
	const words = new Set<string>()
	const followed = new Set<string>()
	const left: Array<Schema.Json | undefined> = [part]
	while (left.length > 0) {
		const next = left.pop()
		if (typeof next === "string") {
			words.add(next)
		} else if (isList(next)) {
			left.push(...next)
		} else if (isObject(next)) {
			for (const [name, value] of Object.entries(next)) {
				if (name === "$ref" && typeof value === "string") {
					if (!followed.has(value)) {
						followed.add(value)
						left.push(partAt(document, value))
					}
				} else {
					words.add(name)
					left.push(value)
				}
			}
		}
	}
	return words
}

/** What "#/components/schemas/Agent" names. */
const partAt = (document: Schema.Json, reference: string): Schema.Json | undefined =>
	reference
		.split("/")
		.slice(1)
		.reduce<Schema.Json | undefined>(
			(part, name) => (isObject(part) ? part[name] : undefined),
			document,
		)

/** A host that ignores the key could do the same paid work twice. */
const takesKey = (post: Schema.Json | undefined) => {
	const parameters = isObject(post) ? post["parameters"] : undefined
	return (
		isList(parameters) &&
		parameters.some(
			(parameter) =>
				isObject(parameter) &&
				parameter["in"] === "header" &&
				typeof parameter["name"] === "string" &&
				parameter["name"].toLowerCase() === "idempotency-key",
		)
	)
}

/** Reads a release's document down to what kira keeps of it. */
export const releaseOf = (document: typeof OpenApi.Type): HostRelease => {
	const words = new Map<string, ReadonlySet<string>>()
	const has = (asked: Asked): boolean => {
		const { path, words: needed } = ASKED[asked]
		const said = words.get(path) ?? wordsIn(document, document.paths[path]?.["post"])
		words.set(path, said)
		return needed.every((word) => said.has(word))
	}
	const routes = new Set<string>()
	const keyedPosts = new Set<string>()
	for (const [path, methods] of Object.entries(document.paths)) {
		for (const method of Object.keys(methods)) {
			routes.add(`${method.toLowerCase()} ${path}`)
		}
		if (takesKey(methods["post"])) {
			keyedPosts.add(path)
		}
	}
	return {
		routes,
		keyedPosts,
		requiresHarness: wordsIn(document, document.paths["/v1/agents"]?.["post"]).has("harness"),
		can: {
			botTools: has("botTools"),
			botEffort: has("botEffort"),
			ownTools: has("ownTools"),
			asks: has("asks"),
			browsers: has("browsers"),
			machines: has("machines"),
			whileRunning: has("whileRunning"),
			editedInput: has("editedInput"),
			// no words to find: the routes say it, since `has` with none would take any release for one that has it
			modelKeys: routes.has("post /v1/provider_credentials"),
		},
	}
}

/** Whether a release holds an agent to a monthly budget. */
export const takesBudgets = ({ routes }: Pick<HostRelease, "routes">): boolean =>
	routes.has("post /v1/budgets")

/** The call a session's Changes are read with. */
export const RUN_DIFF = "/v1/sessions/{session_id}/runs/{run_id}/diff"
/** The call a session's Files panel is read with. */
const SAVED_FILES = "/v1/sessions/{session_id}/workspace/files"

/** The call a session's files are put back to an earlier save with. */
export const RESTORE = "/v1/sessions/{session_id}/workspace/restore"

/** What people here go without on this release, each in a sentence for Settings. */
export const lacksOf = ({ routes, can }: HostRelease): ReadonlyArray<string> => [
	...(can.botTools && can.browsers ? [] : ["Bots can't search the web or use a browser."]),
	...(can.botEffort ? [] : ["A bot can't be set to think more or less."]),
	...(can.ownTools ? [] : ["A coding session has no plan and can't ask its person a question."]),
	...(can.modelKeys
		? []
		: ["Model keys can't be managed from kira on this agent service: update Checkfu."]),
	...(can.asks ? [] : ["A coding session can't stop for a yes before commands and file changes."]),
	...(can.machines ? [] : ["A project can't set its machines' size, or when they sleep."]),
	...(takesBudgets({ routes }) ? [] : ["A bot can't be given a monthly limit."]),
	...(can.whileRunning
		? []
		: ["A message sent while an agent works is read when its turn is over, not at once."]),
	...(routes.has(`get ${RUN_DIFF}`) ? [] : ["A hosted session's changes can't be read."]),
	...(routes.has(`get ${SAVED_FILES}`) ? [] : ["A hosted session's files can't be opened."]),
	...(routes.has(`post ${RESTORE}`)
		? []
		: ["A hosted session's files can't be put back to before a turn."]),
]
