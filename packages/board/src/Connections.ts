import { Effect, Option, Schema } from "effect"
import { digestOf } from "./TextDigest.ts"
import { OutwardPolicy, startingPolicy } from "./Outward.ts"
import { personOnly, roleOnly } from "./People.ts"
import type { RecordType, Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql, Value } from "./Sql.ts"
import { Id, personFor } from "./Values.ts"
import type { Actor } from "./Values.ts"

// A connection is one outside server an agent was given, with its tools. The credential lives in
// the agent's vault on Checkfu; this record holds none of it, nor anything that could stand for
// it. A connection is Checking until its check passes and a person confirms the tools it found,
// then Working; a failed or overdue check, a sign-in that lapsed or a changed list of tools makes
// it Broken until it is checked again; Disconnected is final. A tool is listed only once a person
// confirmed it, and each has the policy that decides its calls (Outward.ts). A tool with no row,
// or a dropped one, is off.

/** A server's name on an agent, from its connection's id alone. */
const bareServerName = ({ id }: Pick<Connection, "id">): string =>
	`app_${id
		.replaceAll(/[^0-9a-z]/gu, "")
		.slice(-12)
		.padStart(12, "0")}`

/** The agent service takes 32 characters for a server's name, and what comes before a label is 17. */
const LABEL_IN_NAME = 15

/**
 * The agent's name for a connection's server: from its id, then what a person calls the account, as
 * far as letters and digits go, so a bot with two accounts of one app can tell which is which.
 */
export const serverNameOf = (connection: Pick<Connection, "id" | "label">): string => {
	const said = (connection.label ?? "")
		.normalize("NFKD")
		.replaceAll(/\p{M}/gu, "")
		.toLowerCase()
		.replaceAll(/[^0-9a-z]+/gu, "-")
		.replace(/^-/u, "")
		.slice(0, LABEL_IN_NAME)
		.replace(/-$/u, "")
	return said === "" ? bareServerName(connection) : `${bareServerName(connection)}_${said}`
}

/** Whether a server's name is this connection's, by whatever name its account had when it was given. */
export const isServerOf = (connection: Pick<Connection, "id">, name: string): boolean =>
	name.split("_", 2).join("_") === bareServerName(connection)

/** Whether a name is one of these, for a feed that says what server a call went to. */
export const isAppServer = (name: string | null | undefined): boolean =>
	name !== null && name !== undefined && /^app_[0-9a-z]{12}(?:_[0-9a-z-]+)?$/u.test(name)

/** How a connection is said to a person: the host of its address, and what they call the account. */
export const appNameOf = ({ server, label }: Pick<Connection, "server" | "label">): string => {
	const host = URL.canParse(server) ? new URL(server).hostname : server
	return label === null ? host : `${host} · ${label}`
}

/**
 * How many connections an agent holds at once, not counting disconnected ones: the agent service takes twenty servers on
 * an agent, and the door is one of them, so a twentieth connection would have the whole update refused.
 */
export const CONNECTIONS_MOST = 19
/** How many of one server's tools may be confirmed: the agent service takes a policy for 128 of them on one server. */
export const TOOLS_MOST = 128
/** How long a check may run before it counts as failed. */
export const CHECK_LASTS = 10 * 60 * 1000
/** Why a check gets no answer: it ran past its time, or there is no agent service to run it. */
export type Unanswered = "late" | "unchecked"
const UNANSWERED: Record<
	Unanswered,
	{ readonly after: number; readonly words: string; readonly key: string }
> = {
	late: { after: CHECK_LASTS, words: "The check took too long.", key: "expired" },
	unchecked: {
		after: 0,
		words:
			"No agent service is set up to check it: whoever runs this workspace turns one on, then checks it again.",
		key: "unchecked",
	},
}
/** Who owns a bridge's connection: the workspace, not an agent. */
export const WORKSPACE = "workspace"

/**
 * The connections one bot has, under `c`: its own, and the workspace's its person has it take. A
 * person's own account serves their bots alone, so one taken before that was asked is not had.
 * `bot` is the SQL that names the bot.
 */
export const hadBy = (bot: string): string =>
	`(c.owner = ${bot} OR (c.owner = '${WORKSPACE}'
		AND EXISTS (SELECT 1 FROM connection_bots AS taken WHERE taken.connection = c.id AND taken.bot = ${bot})
		AND (c.own_account IS NULL OR c.own_account = (SELECT owner FROM bots WHERE id = ${bot}))))`

/** Whether what a bot has of it may bring the bot words from outside: it works, may carry them, and a tool of it is on. */
export const mayBringOutside = ({
	state,
	bringsOutside,
	tools,
}: Pick<Connection, "state" | "bringsOutside" | "tools">): boolean =>
	state === "working" && bringsOutside && tools.some(({ policy }) => policy !== "off")

/** What a person calls the account a connection runs under: "Work", "The club". */
export const AccountLabel = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(60),
)

const ConnectionState = Schema.Literals(["checking", "working", "broken", "disconnected"])
type ConnectionState = typeof ConnectionState.Type

/** One tool a server offers, as its check found it. Its words are the server's: data, never instructions. */
export const FoundTool = Schema.Struct({
	name: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_.-]{1,64}$/u)),
	description: Schema.String.check(Schema.isMaxLength(2000)),
	readOnly: Schema.Boolean,
	/** the schema of what the tool takes, as the server listed it; none where it said none */
	inputSchema: Schema.optionalKey(Schema.Json),
})
export type FoundTool = typeof FoundTool.Type

export const Tool = Schema.Struct({
	name: Schema.String,
	/** The server's own words for it: outside text, shown as data. */
	description: Schema.String,
	readOnly: Schema.Boolean,
	policy: OutwardPolicy,
	/** the schema of what it takes, as the check listed it; none where it said none */
	inputSchema: Schema.optionalKey(Schema.Json),
})
export type Tool = typeof Tool.Type

export const Connection = Schema.Struct({
	id: Id,
	/** The agent it was given to, or "workspace" for a bridge's. */
	owner: Schema.String,
	server: Schema.String,
	/** What a person calls the account, to tell it from another of the same app; null for none. */
	label: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** what it connects to: an MCP server (as every connection had before), or an API app */
	kind: Schema.Literals(["mcp", "api"]).pipe(Schema.withDecodingDefaultKey(Effect.succeed("mcp"))),
	/** the catalogue entry an API connection was made from; null for an MCP server */
	catalogId: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** Who signed in to the server for it, once someone has. */
	signedInBy: Schema.NullOr(Schema.String),
	/** Whether what it reads may carry words from outside: yes unless a person says no. */
	bringsOutside: Schema.Boolean,
	/** Whose own account it is, when it is one person's rather than a shared one. */
	ownAccount: Schema.NullOr(Schema.String),
	/** There when it is a bot's own whose person is no longer here: an admin's to end. */
	personGone: Schema.optionalKey(Schema.Literal(true)),
	state: ConnectionState,
	/** Why it is broken, in words; null otherwise. */
	why: Schema.NullOr(Schema.String),
	/** The tools a passing check found, waiting for a person to confirm; empty otherwise. */
	found: Schema.Array(FoundTool),
	/** What a confirm names as `was`: the found list's digest. */
	foundDigest: Schema.NullOr(Schema.String),
	/** The tools a person confirmed. */
	tools: Schema.Array(Tool),
	/** The bots of this workspace that take its tools; empty unless it is the workspace's. */
	attached: Schema.Array(Schema.String).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed([] as ReadonlyArray<string>)),
	),
	createdBy: Schema.String,
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
})
export type Connection = typeof Connection.Type

export const NewConnection = Schema.Struct({
	id: Id,
	owner: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80)),
	/** the address it connects at: the MCP server's, or the API app's own */
	server: Schema.String.check(Schema.isPattern(/^https:\/\/[^\s]{1,500}$/u)),
	label: Schema.optional(Schema.NullOr(AccountLabel)),
	/** what it connects to: an MCP server, or an API app of the catalogue; "mcp" when left out */
	kind: Schema.Literals(["mcp", "api"]).pipe(
		Schema.optional,
		Schema.withDecodingDefaultType(Effect.succeed("mcp" as const)),
	),
	/** the catalogue entry an API connection was made from; null when left out */
	catalogId: Schema.NullOr(Schema.String).pipe(
		Schema.optional,
		Schema.withDecodingDefaultType(Effect.succeed(null)),
	),
	bringsOutside: Schema.optional(Schema.Boolean),
	ownAccount: Schema.optional(Schema.NullOr(Schema.String.check(Schema.isMaxLength(200)))),
})
export type NewConnection = typeof NewConnection.Type

/**
 * The bots a connection's `attached` column names, as it is read back: a JSON list of bot ids.
 * Null, or anything this code cannot read (a row from before, a hand's edit), names none.
 */
const Attached = Schema.NullOr(Schema.fromJsonString(Schema.Array(Schema.String))).pipe(
	Schema.catchDecoding(() => Effect.succeedSome(null)),
)

const Row = Schema.Struct({
	id: Schema.String,
	owner: Schema.String,
	server: Schema.String,
	label: Schema.NullOr(Schema.String),
	/** what it connects to: an MCP server (as every row had before), or an API app by its catalog id */
	kind: Schema.Literals(["mcp", "api"]).pipe(Schema.withDecodingDefaultKey(Effect.succeed("mcp"))),
	/** the agent service's catalog entry an API connection was made from; null for an MCP server */
	catalogId: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** the credential the agent service keeps for that app; null for an MCP server */
	credentialId: Schema.NullOr(Schema.String).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(null)),
	),
	signedInBy: Schema.NullOr(Schema.String),
	bringsOutside: Flag,
	ownAccount: Schema.NullOr(Schema.String),
	state: ConnectionState,
	why: Schema.NullOr(Schema.String),
	attempt: Schema.Int,
	checked: Schema.NullOr(Schema.fromJsonString(Schema.Array(FoundTool))),
	checkingSince: Schema.NullOr(Schema.Int),
	attached: Attached,
	createdBy: Schema.String,
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
})
const COLUMNS =
	"id, owner, server, label, kind, catalog_id AS catalogId, credential_id AS credentialId, signed_in_by AS signedInBy, brings_outside AS bringsOutside, own_account AS ownAccount, state, why, attempt, checked, checking_since AS checkingSince, attached, created_by AS createdBy, created_at AS createdAt, updated_at AS updatedAt"

const ToolRow = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	description: Schema.String,
	readOnly: Flag,
	policy: OutwardPolicy,
	archived: Flag,
	inputSchema: Schema.NullOr(Schema.String),
})

/** A tool's schema as it is kept: JSON, or nothing where the server said none. */
const readSchema = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Json))

/** A tool's id: its connection's, then its name. */
export const toolId = (connection: string, name: string) => `${connection}/${name}`

/** The found list's digest, which a confirm names so it confirms the list the person saw. */
const digestOfFound = (found: ReadonlyArray<FoundTool>) =>
	digestOf(JSON.stringify(found.map((tool) => [tool.name, tool.description, tool.readOnly])))

/**
 * A person's own account is theirs alone: only they confirm its tools, set its policies, check it
 * again or disconnect it, and grant a standing approval on it.
 */
export const yoursAlone = (sql: Sql, ownAccount: unknown, actor: Actor) => {
	if (typeof ownAccount === "string" && personFor(actor) !== ownAccount) {
		// whose it is, by the name they go by here
		const name =
			rows(
				sql,
				Schema.Struct({ name: Schema.String }),
				"SELECT name FROM people WHERE email = ? AND state = 'active'",
				ownAccount,
			)[0]?.name ?? "someone else"
		throw refusal("NotYourAccount", `This is ${name}'s own account: only ${name} can do that.`)
	}
}

const attachedNames = (value: unknown): ReadonlyArray<string> =>
	Schema.decodeUnknownSync(Attached)(value) ?? []

/** Whether a bot's person is no longer here. */
const personGone = (sql: Sql, bot: string): boolean =>
	any(
		sql,
		`SELECT 1 FROM bots WHERE id = ? AND NOT EXISTS (
			SELECT 1 FROM people WHERE email = bots.owner AND state = 'active')`,
		bot,
	)

/** A bot acts as its person: what it may do with nobody asked is that person's to say. */
export const botsPersonAlone = (sql: Sql, bot: string, actor: Actor) => {
	const its = rows(
		sql,
		Schema.Struct({ bot: Schema.String, person: Schema.String }),
		`SELECT bots.client AS bot, COALESCE(people.name, bots.owner) AS person
		FROM bots LEFT JOIN people ON people.email = bots.owner AND people.state = 'active'
		WHERE bots.id = ? AND bots.owner != ?`,
		bot,
		personFor(actor),
	)[0]
	if (its === undefined) {
		return
	}
	if (personGone(sql, bot)) {
		roleOnly(sql, "admin", actor)
		return
	}
	throw refusal("NotYours", `${its.bot} is ${its.person}'s: only ${its.person} can do that.`)
}

/**
 * Whose a connection is to change. The workspace's own is an admin's; a bot's own its person's, or an
 * admin's once that person is gone; and one on a person's own account theirs, whatever their role:
 * nobody else could end it.
 */
const keepersOnly = (
	sql: Sql,
	{ owner, ownAccount }: { readonly owner: string; readonly ownAccount: string | null },
	actor: Actor,
) => {
	if (ownAccount === personFor(actor)) {
		return
	}
	if (owner === WORKSPACE) {
		roleOnly(sql, "admin", actor)
	}
	yoursAlone(sql, ownAccount, actor)
	if (owner !== WORKSPACE) {
		botsPersonAlone(sql, owner, actor)
	}
}

/** Whose a kept connection is, as `keepersOnly` asks it. */
const keepersOf = (sql: Sql, id: string) =>
	rows(
		sql,
		Schema.Struct({ owner: Schema.String, ownAccount: Schema.NullOr(Schema.String) }),
		"SELECT owner, own_account AS ownAccount FROM connections WHERE id = ?",
		id,
	)[0]

export const connectionType = (sql: Sql): RecordType => ({
	name: "connection",
	table: "connections",
	fields: { brings_outside: Schema.Boolean, label: Schema.NullOr(AccountLabel) },
	facts: [
		"state",
		"why",
		"attempt",
		"checked",
		"checking_since",
		"signed_in_by",
		"tools_digest",
		"attached",
	],
	// it is disconnected: put away it would go on working
	neverPutAway: true,
	checkChange: (record) => {
		if (record["state"] === "disconnected") {
			throw refusal(
				"NotAllowedHere",
				"This connection is disconnected: connect the server again instead.",
			)
		}
	},
	mayChange: (record, actor, field) => {
		personOnly("Connection", actor)
		// which bots take it is each bot's person's (attach)
		if (field === "attached") {
			yoursAlone(sql, record["own_account"], actor)
			return
		}
		const its = keepersOf(sql, String(record["id"]))
		if (its !== undefined) {
			keepersOnly(sql, its, actor)
		}
	},
	// the bots that take it, as rows beside the recorded field, in the same write: the field is the
	// line of history (a fact, which no undo puts back), and this is the one place the rows follow it
	follow: (record, field, to) => {
		if (field !== "attached") {
			return
		}
		const id = String(record["id"])
		const was = attachedNames(record["attached"])
		const now = attachedNames(to)
		for (const bot of was) {
			if (!now.includes(bot)) {
				sql.run("DELETE FROM connection_bots WHERE connection = ? AND bot = ?", id, bot)
			}
		}
		for (const bot of now) {
			if (!was.includes(bot)) {
				sql.run("INSERT OR IGNORE INTO connection_bots (connection, bot) VALUES (?, ?)", id, bot)
			}
		}
	},
})

/** A tool's policy is a person's to set. */
export const toolType = (sql: Sql): RecordType => ({
	name: "tool",
	table: "connection_tools",
	fields: { policy: OutwardPolicy },
	// its server says which tools there are
	neverPutAway: true,
	checkChange: (record) => {
		if (record["archived"] === 1) {
			throw refusal("NotFound", "That tool isn't listed: confirm it on its connection first.")
		}
		if (
			any(
				sql,
				"SELECT 1 FROM connections WHERE id = ? AND state = 'disconnected'",
				String(record["connection"]),
			)
		) {
			throw refusal("NotAllowedHere", "This connection is disconnected.")
		}
	},
	mayChange: (record, actor) => {
		personOnly("Connection", actor)
		const its = keepersOf(sql, String(record["connection"]))
		if (its !== undefined) {
			keepersOnly(sql, its, actor)
		}
	},
})

/** What the board learns of a connection itself: a check's word, a clock's. */
export const system = (at: number): Actor => ({
	by: "connections",
	kind: "system",
	for: null,
	door: "system",
	at,
})

export const makeConnections = (sql: Sql, records: Records) => {
	const toolsOf = (id: string): ReadonlyArray<typeof ToolRow.Type> =>
		rows(
			sql,
			ToolRow,
			"SELECT id, name, description, read_only AS readOnly, policy, archived, input_schema AS inputSchema FROM connection_tools WHERE connection = ? ORDER BY name",
			id,
		)
	const row = (id: string) =>
		rows(sql, Row, `SELECT ${COLUMNS} FROM connections WHERE id = ?`, id)[0]
	const shaped = (stored: typeof Row.Type): Connection => {
		const found = stored.checked ?? []
		return {
			id: stored.id,
			owner: stored.owner,
			server: stored.server,
			label: stored.label,
			kind: stored.kind,
			catalogId: stored.catalogId,
			signedInBy: stored.signedInBy,
			bringsOutside: stored.bringsOutside === 1,
			ownAccount: stored.ownAccount,
			...(stored.owner !== WORKSPACE && personGone(sql, stored.owner)
				? { personGone: true as const }
				: {}),
			state: stored.state,
			why: stored.why,
			found,
			foundDigest: stored.checked === null ? null : digestOfFound(found),
			tools: toolsOf(stored.id)
				.filter((tool) => tool.archived === 0)
				.map(({ name, description, readOnly, policy, inputSchema }) => ({
					name,
					description,
					readOnly: readOnly === 1,
					policy,
					...Option.match(readSchema(inputSchema), {
						onNone: () => ({}),
						onSome: (schema) => ({ inputSchema: schema }),
					}),
				})),
			attached: stored.attached ?? [],
			createdBy: stored.createdBy,
			createdAt: stored.createdAt,
			updatedAt: stored.updatedAt,
		}
	}
	const existing = (id: string): typeof Row.Type => {
		const stored = row(id)
		if (stored === undefined) {
			throw refusal("NotFound", "There's no such connection.")
		}
		return stored
	}
	/** One a person may change: open, and theirs to change. */
	const mine = (id: string, actor: Actor) => {
		const stored = open(id)
		keepersOnly(sql, stored, actor)
		return stored
	}
	const open = (id: string) => {
		const stored = existing(id)
		if (stored.state === "disconnected") {
			throw refusal(
				"NotAllowedHere",
				"This connection is disconnected: connect the server again instead.",
			)
		}
		return stored
	}
	/** A fact the board learned: written as the system's, so nobody undoes it. */
	const learn = (id: string, facts: Readonly<Record<string, Value>>, actor: Actor, key: string) => {
		for (const [field, value] of Object.entries(facts)) {
			records.set("connection", id, field, value, actor, `${key}:${field}`)
		}
	}
	/** Ends one: its tools are off, and its credential goes (a trigger of its table queues that). */
	const end = (id: string, actor: Actor, key: string) => {
		learn(id, { state: "disconnected", why: null, checked: null, checking_since: null }, actor, key)
		// its standing approvals go with it
		for (const { id: standing } of rows(
			sql,
			Schema.Struct({ id: Schema.String }),
			"SELECT id FROM standing_approvals WHERE connection = ? AND state = 'active'",
			id,
		)) {
			records.set("standing", standing, "state", "revoked", actor, `${key}:${standing}`)
		}
		sql.run(
			"UPDATE connection_tools SET archived = 1, updated_at = ? WHERE connection = ?",
			actor.at,
			id,
		)
	}
	/** A person may give a connection to the workspace, or to an agent of their own. */
	const mayGive = (owner: string, actor: Actor) => {
		if (owner === WORKSPACE) {
			roleOnly(sql, "admin", actor)
			return
		}
		if (!any(sql, "SELECT 1 FROM bots WHERE id = ? AND owner = ?", owner, personFor(actor))) {
			throw refusal("NotFound", "Give a connection to one of your own agents.")
		}
	}

	/**
	 * What one agent holds: the connections given to it, and the workspace's ones its person has
	 * it take. Disconnected ones last, as list has them.
	 */
	const listForBot = (owner: string): ReadonlyArray<Connection> =>
		rows(
			sql,
			Row,
			`SELECT ${COLUMNS} FROM connections AS c WHERE ${hadBy("?1")}
			ORDER BY state = 'disconnected', created_at DESC LIMIT 200`,
			owner,
		).map(shaped)

	return {
		get: (id: string): Connection | undefined => {
			const stored = row(id)
			return stored === undefined ? undefined : shaped(stored)
		},

		/** An agent's connections, or every one, newest first; disconnected ones last. */
		list: (owner?: string): ReadonlyArray<Connection> =>
			rows(
				sql,
				Row,
				`SELECT ${COLUMNS} FROM connections ${owner === undefined ? "" : "WHERE owner = ?"}
				ORDER BY state = 'disconnected', created_at DESC LIMIT 200`,
				...(owner === undefined ? [] : [owner]),
			).map(shaped),

		listForBot,

		/** The workspace's ones being checked that no bot takes yet and whose tools nobody has listed. */
		unlisted: (): ReadonlyArray<Connection> =>
			rows(
				sql,
				Row,
				`SELECT ${COLUMNS} FROM connections
				WHERE owner = ? AND state = 'checking' AND checked IS NULL
					AND NOT EXISTS (SELECT 1 FROM connection_bots WHERE connection = connections.id)
				ORDER BY created_at, id LIMIT 20`,
				WORKSPACE,
			).map(shaped),

		/** A person gives an agent a server: it is checked before anything is listed. */
		start: (connection: NewConnection, actor: Actor, key: string): Connection =>
			shaped(
				existing(
					records.once(key, () => {
						personOnly("Connection", actor)
						if (!Schema.is(NewConnection)(connection)) {
							throw refusal("BadInput", "A connection needs a server's https address.")
						}
						if (row(connection.id) !== undefined) {
							throw refusal("IdTaken")
						}
						mayGive(connection.owner, actor)
						// only the person who signs in can say the account is theirs
						if (
							connection.ownAccount !== undefined &&
							connection.ownAccount !== null &&
							connection.ownAccount !== personFor(actor)
						) {
							throw refusal("NotYourAccount", "Only you can say an account is your own.")
						}
						// what the bot would hold: its own live ones, and the live workspace ones it
						// takes — the same ceiling attach holds a bot to, so starts and takes agree
						const held =
							connection.owner === WORKSPACE
								? rows(
										sql,
										Schema.Struct({ count: Schema.Int }),
										"SELECT COUNT(*) AS count FROM connections WHERE owner = ? AND state != 'disconnected'",
										connection.owner,
									)[0]?.count
								: listForBot(connection.owner).filter((each) => each.state !== "disconnected")
										.length
						if ((held ?? 0) >= CONNECTIONS_MOST) {
							throw refusal(
								"NotAllowedHere",
								`An agent holds at most ${CONNECTIONS_MOST} connections: disconnect one first.`,
							)
						}
						const bringsOutside = connection.bringsOutside ?? true
						const kind = connection.kind ?? "mcp"
						const catalogId = connection.catalogId ?? null
						sql.run(
							`INSERT INTO connections (id, owner, server, label, kind, catalog_id, brings_outside, own_account, state, attempt, checking_since, created_by, created_at, updated_at)
							VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'checking', 1, ?, ?, ?, ?)`,
							connection.id,
							connection.owner,
							connection.server,
							connection.label ?? null,
							kind,
							catalogId,
							bringsOutside ? 1 : 0,
							connection.ownAccount ?? null,
							actor.at,
							actor.by,
							actor.at,
							actor.at,
						)
						records.created(
							"connection",
							connection.id,
							{
								owner: connection.owner,
								server: connection.server,
								label: connection.label ?? null,
								kind,
								catalogId,
								bringsOutside,
							},
							actor,
							key,
						)
						return connection.id
					}),
				),
			),

		/**
		 * What a check found, for its attempt: an older attempt's word is dropped. A pass holds the
		 * tools for a person to confirm; a failure breaks the connection, with why.
		 */
		checked: (
			id: string,
			report: {
				readonly attempt: number
				readonly ok: boolean
				readonly tools: ReadonlyArray<FoundTool>
				readonly why?: string
				readonly signedInBy?: string
			},
			at: number,
		): void =>
			sql.atomically(() => {
				const stored = row(id)
				if (
					stored === undefined ||
					stored.state !== "checking" ||
					report.attempt !== stored.attempt
				) {
					return
				}
				const key = `connection:${id}:check:${report.attempt}`
				if (!report.ok) {
					learn(
						id,
						{
							state: "broken",
							why: (report.why ?? "The check failed.").slice(0, 500),
							checking_since: null,
						},
						system(at),
						key,
					)
					return
				}
				if (!report.tools.every((tool) => Schema.is(FoundTool)(tool))) {
					learn(
						id,
						{
							state: "broken",
							why: "The server listed a tool kira can't read.",
							checking_since: null,
						},
						system(at),
						key,
					)
					return
				}
				learn(
					id,
					{
						checked: JSON.stringify(report.tools),
						checking_since: null,
						...(report.signedInBy === undefined
							? {}
							: { signed_in_by: report.signedInBy.slice(0, 200) }),
					},
					system(at),
					key,
				)
			}),

		/**
		 * What the server itself lists, asked with no key: held for a person to confirm as a check's
		 * finding is. Only for a connection still being checked that has found nothing yet; a list
		 * with a name kira can't hold is none. Nothing is switched on by it.
		 */
		listed: (id: string, tools: ReadonlyArray<FoundTool>, at: number): void =>
			sql.atomically(() => {
				const stored = row(id)
				if (
					stored === undefined ||
					stored.state !== "checking" ||
					stored.checked !== null ||
					tools.length === 0 ||
					!tools.every((tool) => Schema.is(FoundTool)(tool))
				) {
					return
				}
				learn(
					id,
					{ checked: JSON.stringify(tools), checking_since: null },
					system(at),
					`connection:${id}:listed:${stored.attempt}`,
				)
			}),

		/**
		 * A server being checked answered and said no: it is broken, with the words of what it
		 * answered, rather than left to run out of time. One no longer being checked is left alone.
		 */
		refused: (id: string, why: string, at: number): void =>
			sql.atomically(() => {
				const stored = row(id)
				if (stored === undefined || stored.state !== "checking") {
					return
				}
				learn(
					id,
					{ state: "broken", why: why.slice(0, 500), checking_since: null },
					system(at),
					`connection:${id}:check:${stored.attempt}:refused`,
				)
			}),

		/** When the first connection still being checked runs out of time; null with none being checked. */
		expiresAt: (): number | null => {
			const [soonest] = rows(
				sql,
				Schema.Struct({ since: Schema.NullOr(Schema.Int) }),
				"SELECT MIN(checking_since) AS since FROM connections WHERE state = 'checking' AND checking_since IS NOT NULL",
			)
			return soonest?.since === null || soonest === undefined ? null : soonest.since + CHECK_LASTS
		},

		/** Checks that will get no answer have failed: those past their time, or every one where nothing checks. */
		expire: (at: number, why: Unanswered = "late"): void =>
			sql.atomically(() => {
				const ended = UNANSWERED[why]
				for (const { id, attempt } of rows(
					sql,
					Schema.Struct({ id: Schema.String, attempt: Schema.Int }),
					"SELECT id, attempt FROM connections WHERE state = 'checking' AND checking_since IS NOT NULL AND checking_since <= ?",
					at - ended.after,
				)) {
					learn(
						id,
						{ state: "broken", why: ended.words, checking_since: null },
						system(at),
						`connection:${id}:check:${attempt}:${ended.key}`,
					)
				}
			}),

		/**
		 * A person confirms the tools a check found, by the list they saw: those named are listed.
		 * One whose words and reading did not change keeps its policy; a new one starts where its
		 * kind does; one left out is dropped, so it is off.
		 */
		confirm: (
			id: string,
			was: string,
			names: ReadonlyArray<string>,
			actor: Actor,
			key: string,
		): Connection =>
			shaped(
				existing(
					records.once(key, () => {
						personOnly("Connection", actor)
						const stored = mine(id, actor)
						const found = stored.checked
						if (found === null) {
							throw refusal(
								"NotAllowedHere",
								"There's nothing to confirm: check the connection first.",
							)
						}
						if (digestOfFound(found) !== was) {
							throw refusal("Changed", "The server's tools changed since you looked: look again.")
						}
						const picked = new Set(names)
						if (picked.size > TOOLS_MOST) {
							throw refusal(
								"BadInput",
								`Confirm at most ${TOOLS_MOST} tools of one server: the agent service holds no more.`,
							)
						}
						if (![...picked].every((name) => found.some((tool) => tool.name === name))) {
							throw refusal("BadInput", "Confirm only tools the check found.")
						}
						const before = new Map(toolsOf(id).map((tool) => [tool.name, tool]))
						for (const tool of found) {
							const kept = before.get(tool.name)
							const same =
								kept !== undefined &&
								kept.description === tool.description &&
								(kept.readOnly === 1) === tool.readOnly
							const listed = picked.has(tool.name)
							const policy = same
								? kept.policy
								: startingPolicy("call", { readOnly: tool.readOnly })
							sql.run(
								`INSERT INTO connection_tools (id, connection, name, description, read_only, policy, archived, input_schema, created_at, updated_at)
								VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
								ON CONFLICT (id) DO UPDATE SET description = excluded.description, read_only = excluded.read_only,
									policy = excluded.policy, archived = excluded.archived, input_schema = excluded.input_schema,
									updated_at = excluded.updated_at`,
								toolId(id, tool.name),
								id,
								tool.name,
								tool.description,
								tool.readOnly ? 1 : 0,
								policy,
								listed ? 0 : 1,
								tool.inputSchema === undefined ? null : JSON.stringify(tool.inputSchema),
								actor.at,
								actor.at,
							)
						}
						// a tool the server no longer offers is gone with it
						for (const name of before.keys()) {
							if (!found.some((tool) => tool.name === name)) {
								sql.run(
									"UPDATE connection_tools SET archived = 1, updated_at = ? WHERE id = ?",
									actor.at,
									toolId(id, name),
								)
							}
						}
						// what was confirmed, as the board read it: never a caller's word
						const confirmed = found.filter((tool) => picked.has(tool.name))
						learn(
							id,
							{
								state: "working",
								why: null,
								checked: null,
								tools_digest: digestOfFound(confirmed),
							},
							actor,
							key,
						)
						return id
					}),
				),
			),

		/**
		 * What a person may do to a connection by naming a tool on it, checked before the host is
		 * asked: theirs, not disconnected or broken, and a name a tool has. Answers the connection.
		 */
		toolToName: (id: string, name: string, actor: Actor): Connection => {
			personOnly("Connection", actor)
			const stored = mine(id, actor)
			if (stored.state === "broken") {
				throw refusal("NotAllowedHere", "This connection is broken: connect it again first.")
			}
			if (!Schema.is(FoundTool.fields.name)(name)) {
				throw refusal("BadInput", "A tool's name is letters, digits and . _ - only, up to 64.")
			}
			return shaped(stored)
		},

		/**
		 * A person confirms a tool by its name, once the host found no problem calling it through the
		 * connection's credential (the caller asked it): the tool is listed, starting where a write
		 * does, and the connection works. Never read-only: only a person says that, and none here did.
		 * Naming it again keeps its policy.
		 */
		nameTool: (id: string, name: string, actor: Actor, key: string): Connection =>
			shaped(
				existing(
					records.once(key, () => {
						personOnly("Connection", actor)
						const stored = mine(id, actor)
						if (stored.state === "broken") {
							throw refusal("NotAllowedHere", "This connection is broken: connect it again first.")
						}
						if (!Schema.is(FoundTool.fields.name)(name)) {
							throw refusal(
								"BadInput",
								"A tool's name is letters, digits and . _ - only, up to 64.",
							)
						}
						sql.run(
							`INSERT INTO connection_tools (id, connection, name, description, read_only, policy, archived, created_at, updated_at)
							VALUES (?, ?, ?, ?, 0, ?, 0, ?, ?)
							ON CONFLICT (id) DO UPDATE SET archived = 0, updated_at = excluded.updated_at`,
							toolId(id, name),
							id,
							name,
							"Named by a person, and found when it was confirmed.",
							startingPolicy("call", { readOnly: false }),
							actor.at,
							actor.at,
						)
						const listed = toolsOf(id)
							.filter((tool) => tool.archived === 0)
							.map(({ name: each, description, readOnly }) => ({
								name: each,
								description,
								readOnly: readOnly === 1,
							}))
						learn(
							id,
							{ state: "working", why: null, checked: null, tools_digest: digestOfFound(listed) },
							actor,
							key,
						)
						return id
					}),
				),
			),

		/** What the account is called; null takes the name away. */
		label: (
			id: string,
			was: string | null,
			to: string | null,
			actor: Actor,
			key: string,
		): Connection =>
			shaped(
				existing(
					records.once(key, () => {
						records.edit("connection", id, "label", was, to, actor, key)
						return id
					}),
				),
			),

		/** Whether what it reads may carry words from outside. Only a person says no. */
		bringsOutside: (id: string, was: boolean, to: boolean, actor: Actor, key: string): Connection =>
			shaped(
				existing(
					records.once(key, () => {
						records.edit("connection", id, "brings_outside", was, to, actor, key)
						return id
					}),
				),
			),

		/**
		 * A person's bot takes, or lets go of, a workspace connection's tools. Only the workspace's
		 * connections are taken: one given to a bot already is that bot's own. An agent holds at
		 * most CONNECTIONS_MOST connections, given and taken together, so a bot at the limit takes
		 * no more.
		 */
		attach: (id: string, bot: string, on: boolean, actor: Actor, key: string): Connection =>
			shaped(
				existing(
					records.once(key, () => {
						personOnly("Connection", actor)
						const stored = existing(id)
						if (stored.owner !== WORKSPACE) {
							throw refusal(
								"NotAllowedHere",
								"This connection is a bot's own: connect the workspace's instead.",
							)
						}
						if (stored.state === "disconnected") {
							throw refusal("NotAllowedHere", "This connection is disconnected.")
						}
						if (!any(sql, "SELECT 1 FROM bots WHERE id = ? AND owner = ?", bot, personFor(actor))) {
							throw refusal("NotFound", "Take a connection for one of your own bots.")
						}
						const now = stored.attached ?? []
						const taken = now.includes(bot)
						if (on === taken) {
							return id
						}
						if (on) {
							yoursAlone(sql, stored.ownAccount, actor)
						}
						if (
							on &&
							listForBot(bot).filter((each) => each.state !== "disconnected").length >=
								CONNECTIONS_MOST
						) {
							throw refusal(
								"NotAllowedHere",
								`A bot holds at most ${CONNECTIONS_MOST} connections: let one go first.`,
							)
						}
						const next = on ? [...now, bot] : now.filter((each) => each !== bot)
						records.set("connection", id, "attached", JSON.stringify(next), actor, key)
						return id
					}),
				),
			),

		/**
		 * A bot is gone: nothing takes its connections any more. The workspace's ones it took keep
		 * working for the bots that still take them.
		 */
		detachBot: (bot: string, actor: Actor, key: string): void => {
			for (const stored of rows(
				sql,
				Row,
				"SELECT " + COLUMNS + " FROM connections WHERE owner = ? AND attached IS NOT NULL",
				WORKSPACE,
			)) {
				const now = stored.attached ?? []
				if (now.includes(bot)) {
					records.set(
						"connection",
						stored.id,
						"attached",
						JSON.stringify(now.filter((each) => each !== bot)),
						actor,
						`${key}:${stored.id}`,
					)
				}
			}
		},

		/** A tool's policy: only a person sets it. */
		setPolicy: (
			id: string,
			tool: string,
			was: OutwardPolicy,
			to: OutwardPolicy,
			actor: Actor,
			key: string,
		): Connection =>
			shaped(
				existing(
					records.once(key, () => {
						open(id)
						records.edit("tool", toolId(id, tool), "policy", was, to, actor, key)
						return id
					}),
				),
			),

		/** It stopped working: the sign-in lapsed, or the server's tools changed. */
		broke: (id: string, why: string, at: number): void =>
			sql.atomically(() => {
				const stored = row(id)
				if (stored?.state !== "working") {
					return
				}
				learn(
					id,
					{ state: "broken", why: why.slice(0, 500) },
					system(at),
					`connection:${id}:broke:${at}`,
				)
			}),

		/** A person checks a broken connection again: a new attempt, which drops the older one's word. */
		reconnect: (id: string, actor: Actor, key: string): Connection =>
			shaped(
				existing(
					records.once(key, () => {
						personOnly("Connection", actor)
						const stored = mine(id, actor)
						if (stored.state !== "broken") {
							throw refusal("NotAllowedHere", "Only a broken connection is checked again.")
						}
						learn(
							id,
							{
								state: "checking",
								why: null,
								attempt: stored.attempt + 1,
								checking_since: actor.at,
								checked: null,
							},
							actor,
							key,
						)
						return id
					}),
				),
			),

		/** A person disconnects it, for good: its tools are off, and its credential goes. */
		disconnect: (id: string, actor: Actor, key: string): Connection =>
			shaped(
				existing(
					records.once(key, () => {
						personOnly("Connection", actor)
						mine(id, actor)
						end(id, actor, key)
						return id
					}),
				),
			),

		/** Ends every one the bots of a person who left still hold; whoever asks has made sure they left. */
		endOf: (person: string, actor: Actor): void => {
			for (const { id } of rows(
				sql,
				Schema.Struct({ id: Schema.String }),
				`SELECT id FROM connections WHERE state != 'disconnected'
					AND owner IN (SELECT id FROM bots WHERE owner = ?) ORDER BY id`,
				person,
			)) {
				end(id, actor, `connection:${id}:left:${actor.at}`)
			}
		},
	}
}
export type Connections = ReturnType<typeof makeConnections>
