import * as Schema from "effect/Schema"

/**
 * The tool servers a project gives its sessions, beside kira's own, in the words kira and a machine
 * share. A project names one of the workspace's connections, whose address, sign-in and tools are kept
 * there, or a program that runs on a person's own machine.
 *
 * No value of a secret is ever here: `from` names the environment variable of the machine that holds
 * it. Anyone in the workspace may change a project, and an entry says where a machine's owner's
 * secrets go or what runs on their computer, so a machine uses one only once its owner said yes to
 * that very entry there (the connector's Agreed.ts).
 *
 * Schemas only, like SetupWords.ts, so the connector takes the words without taking the board.
 */

export const SERVERS_MOST = 10
const VALUES_MOST = 10
const ARGS_MOST = 50

/** An environment variable's name. */
const Variable = Schema.String.check(Schema.isPattern(/^[A-Za-z_][A-Za-z0-9_]{0,99}$/u))
const HeaderName = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,100}$/u))
const Line = Schema.String.check(Schema.isMaxLength(1000), Schema.isPattern(/^[^\p{Cc}]*$/u))

/** What an agent calls a server by. kira's own is "kira". */
const ServerName = Schema.String.check(
	Schema.isPattern(/^(?!kira$)[a-z0-9](?:[a-z0-9_-]{0,38}[a-z0-9])?$/u),
)
export const isServerName = Schema.is(ServerName)

const Values = Schema.Array(Schema.Struct({ name: Variable, from: Variable })).check(
	Schema.isMaxLength(VALUES_MOST),
)
const Headers = Schema.Array(Schema.Struct({ header: HeaderName, from: Variable })).check(
	Schema.isMaxLength(VALUES_MOST),
)

/** What says which program to run, and with what. */
const PROGRAM = {
	command: Line.check(Schema.isPattern(/^\S.{0,499}$/u)),
	args: Schema.Array(Line).check(Schema.isMaxLength(ARGS_MOST)),
	values: Values,
}

/** One entry of a project's list. One that is not `on` is kept, and given to no session. */
export const ProjectServer = Schema.Union([
	Schema.TaggedStruct("Connection", {
		connection: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80)),
		/** on a machine alone, the variables there that fill headers: the connection's own sign-in never leaves the agent service */
		values: Headers,
		on: Schema.Boolean,
	}),
	Schema.TaggedStruct("Program", {
		name: ServerName,
		...PROGRAM,
		on: Schema.Boolean,
	}),
])
export type ProjectServer = typeof ProjectServer.Type

/** What names an entry in its list, and in what a session was started without. */
export const serverKey = (server: ProjectServer): string =>
	server._tag === "Program" ? `program:${server.name}` : `connection:${server.connection}`

export const ProjectServers = Schema.Array(ProjectServer).check(
	Schema.isMaxLength(SERVERS_MOST),
	Schema.makeFilter(
		(servers) =>
			new Set(servers.map(serverKey)).size === servers.length ||
			"A tool server is in the list twice.",
	),
)

const read = Schema.decodeUnknownOption(Schema.fromJsonString(ProjectServers))

/** A project's `tool_servers` field: JSON text that reads as its list. */
export const ToolServersText = Schema.String.check(
	Schema.isMaxLength(20_000),
	Schema.makeFilter((text) => read(text)._tag === "Some" || "Those tool servers can't be read."),
)

/** What a project's field holds; none for no text, or for one that can't be read. */
export const toolServersIn = (text: string | null | undefined): ReadonlyArray<ProjectServer> => {
	const found = text === null || text === undefined ? undefined : read(text)
	return found?._tag === "Some" ? found.value : []
}

/** The field's text for a list; null for an empty one. */
export const toolServersText = (servers: ReadonlyArray<ProjectServer>): string | null =>
	servers.length === 0 ? null : JSON.stringify(servers)

/** A server as a machine is told of it, and as its owner is asked about it there. */
export const MachineServer = Schema.Union([
	Schema.TaggedStruct("Http", { name: Schema.String, url: Schema.String, values: Headers }),
	Schema.TaggedStruct("Program", {
		name: ServerName,
		command: Schema.String,
		args: Schema.Array(Schema.String),
		values: Values,
	}),
])
export type MachineServer = typeof MachineServer.Type

interface Connected {
	readonly id: string
	readonly server: string
	readonly kind: "mcp" | "api"
	readonly state: string
	readonly signedInBy: string | null
}

/** Why an entry is of no use on a machine, whoever allows it there; null when it can be used. */
export const notOnMachines = (
	server: ProjectServer,
	connections: ReadonlyArray<Connected>,
): "gone" | "needs_value" | null => {
	if (server._tag === "Program") {
		return null
	}
	const found = connections.find(({ id }) => id === server.connection)
	return found === undefined || found.kind !== "mcp" || found.state === "disconnected"
		? "gone"
		: // its key, or its sign-in through the browser, rests with the agent service and never comes back
			found.signedInBy !== null && server.values.length === 0
			? "needs_value"
			: null
}

/** What an agent on a machine calls a connection's server: its host, as a name. */
const nameFrom = (address: string): string =>
	(URL.parse(address)?.hostname ?? "server")
		.replaceAll(/[^a-z0-9]+/gu, "_")
		.slice(0, 36)
		.replaceAll(/^_+|_+$/gu, "")

/** The entries a session's person left out of it when starting it, by `serverKey`. */
export const LeftOut = Schema.Array(Schema.String.check(Schema.isMaxLength(120))).check(
	Schema.isMaxLength(SERVERS_MOST),
)

const readLeftOut = Schema.decodeUnknownOption(Schema.fromJsonString(LeftOut))
export const leftOutText = (without: ReadonlyArray<string> | undefined): string | null =>
	without === undefined || without.length === 0 ? null : JSON.stringify(without)
export const leftOutIn = (text: string | null | undefined): ReadonlyArray<string> => {
	const found = text === null || text === undefined ? undefined : readLeftOut(text)
	return found?._tag === "Some" ? found.value : []
}

/**
 * The servers a machine's sessions of a project may be given: the ones that are on and of use there,
 * less those left out of one. Each has the name the whole list gives it, which its owner said yes to.
 */
export const machineServers = (
	servers: ReadonlyArray<ProjectServer>,
	connections: ReadonlyArray<Connected>,
	without: ReadonlyArray<string> = [],
): ReadonlyArray<MachineServer> => {
	const taken = new Set([
		"kira",
		...servers.flatMap((server) => (server._tag === "Program" ? [server.name] : [])),
	])
	return servers.flatMap((server): ReadonlyArray<MachineServer> => {
		if (!server.on || notOnMachines(server, connections) !== null) {
			return []
		}
		if (server._tag === "Program") {
			const { name, command, args, values } = server
			return without.includes(serverKey(server))
				? []
				: [{ _tag: "Program", name, command, args, values }]
		}
		const url = connections.find(({ id }) => id === server.connection)?.server ?? ""
		const first = nameFrom(url)
		let name = first
		for (let next = 2; taken.has(name); next += 1) {
			name = `${first}_${next}`
		}
		taken.add(name)
		return without.includes(serverKey(server))
			? []
			: [{ _tag: "Http", name, url, values: server.values }]
	})
}

/** A tool a server listed, in its own words: outside text, on one line and cut short. */
export const ServerTool = Schema.Struct({ name: Schema.String, description: Schema.String })
export type ServerTool = typeof ServerTool.Type
/** Whether two are one tool in the same words: what its person read is all that a yes to it covers. */
export const isSameTool = (one: ServerTool, other: ServerTool): boolean =>
	one.name === other.name && one.description === other.description
export const ServerTools = Schema.Array(ServerTool).check(Schema.isMaxLength(200))

/** What trying a server on a machine came to. */
export const ServerTried = Schema.Union([
	Schema.TaggedStruct("Lists", { tools: ServerTools }),
	/** its owner has not said yes to this very entry there: nothing was run or asked */
	Schema.TaggedStruct("NotAllowed", {}),
	/** these variables hold nothing where the connector runs */
	Schema.TaggedStruct("Unset", { variables: Schema.Array(Schema.String) }),
	Schema.TaggedStruct("Failed", { detail: Schema.String }),
])
export type ServerTried = typeof ServerTried.Type

export const ProgramId = Schema.String.check(Schema.isPattern(/^program_[0-9a-f]{32}$/u))

/**
 * What a bot calls a program of its person's by. None begins as kira's own does: a call of kira's tools
 * is known on a machine by that name, and is not asked about there.
 */
const ProgramName = ServerName.check(Schema.isPattern(/^(?!kira)/u))

/** What of a bot's program is run, and by what name the bot has it. */
export const BotProgramRuns = Schema.Struct({ name: ProgramName, ...PROGRAM })

/** The program a person gives a bot of theirs that runs on their machine (BotPrograms.ts). It never changes: another is added in its place. */
export const NewBotProgram = Schema.Struct({
	id: ProgramId,
	bot: Schema.String.check(Schema.isMaxLength(80)),
	/** The computer shown when the draft was opened. Earlier clients omitted it. */
	machine: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(80))),
	...BotProgramRuns.fields,
})
export type NewBotProgram = typeof NewBotProgram.Type

/** It as its machine is told of it, for the machine's owner to allow and to try. */
export const OwnProgram = Schema.Struct({
	id: ProgramId,
	server: Schema.TaggedStruct("Program", {
		name: ProgramName,
		command: Schema.String,
		args: Schema.Array(Schema.String),
		values: Values,
	}),
})
export type OwnProgram = typeof OwnProgram.Type

/** And as a bot's conversation there is given it: with the tools its person confirmed, and no others. */
export const GivenProgram = Schema.Struct({ ...OwnProgram.fields, tools: ServerTools })
export type GivenProgram = typeof GivenProgram.Type
