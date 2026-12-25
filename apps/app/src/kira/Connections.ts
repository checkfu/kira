import { Api } from "@kira/board/Api"
import { OutwardPolicy } from "@kira/board/Outward"
import { Fixed } from "@kira/board/Standing"
import { Id } from "@kira/board/Values"
import { Clock, Effect, Schema } from "effect"
import { UiRpc } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { KiraClient, withClient, Failure, together, held, refreshed } from "./Client.ts"
import { HostedBots } from "./HostedBots.ts"

// Connections, as the screens read and change them: the outside servers agents were given, the
// tools a person confirmed on each, and each change through its RPC under a key of its own.

/** Every connection, newest first; disconnected ones last. */
export class ConnectionsOf extends UiRpc.QueryService<ConnectionsOf>()("kira/Connections", {
	group: Api,
	client: KiraClient,
	tag: "Connections",
	staleTime: "30 seconds",
}) {}

/** The apps a bot of the reader's has offered to use, and they have not answered or not finished connecting. */
export class ConnectionOffersOf extends UiRpc.QueryService<ConnectionOffersOf>()(
	"kira/ConnectionOffers",
	{ group: Api, client: KiraClient, tag: "ConnectionOffers", staleTime: "10 seconds" },
) {}

/** Has the bot take the one the workspace has already; answers whether its tools are confirmed. */
export class TakeOffered extends AppCommand.Service<TakeOffered>()("kira/TakeOffered", {
	args: { id: Schema.String },
	success: Schema.Struct({ working: Schema.Boolean }),
	error: Failure,
	invalidates: () => [ConnectionsOf, ConnectionOffersOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id }) =>
					Effect.map(
						UiRpc.wrap(keyed((key) => client.ConnectionOfferTake({ id, key }))),
						({ state }) => ({ working: state === "working" }),
					),
		),
	)
}

/** Says not now to a bot's offer. */
export class DeclineOffered extends UiRpc.CommandService<DeclineOffered>()("kira/DeclineOffered", {
	group: Api,
	client: KiraClient,
	tag: "ConnectionOfferDecline",
	invalidates: () => [ConnectionOffersOf],
}) {}

/** Gives one of the person's own agents a server, to be checked. Answers the new connection's id. */
export class StartConnection extends AppCommand.Service<StartConnection>()("kira/StartConnection", {
	args: {
		owner: Schema.String,
		server: Schema.String,
		bringsOutside: Schema.Boolean,
		/** the person's own address, when it is their own account */
		ownAccount: Schema.NullOr(Schema.String),
		/** what it connects to: an MCP server, or an API app of the catalogue; "mcp" from before */
		kind: Schema.Literals(["mcp", "api"]).pipe(
			Schema.optional,
			Schema.withDecodingDefaultType(Effect.succeed("mcp" as const)),
		),
		/** the catalogue entry an API app was made from; null for an MCP server */
		catalogId: Schema.NullOr(Schema.String).pipe(
			Schema.optional,
			Schema.withDecodingDefaultType(Effect.succeed(null)),
		),
		/** what this account is called, where another of the same app is connected; null for none */
		label: Schema.NullOr(Schema.String),
		/** what the one connected before is called from now on; null leaves it as it is */
		other: Schema.NullOr(Schema.Struct({ id: Id, label: Schema.String })),
		/** the bot's offer it is begun for: that bot takes it */
		offer: Schema.optional(Schema.String),
		/** the person's bot it is connected for: that bot takes it */
		bot: Schema.optional(Schema.String),
	},
	success: Id,
	error: Failure,
	invalidates: () => [ConnectionsOf, ConnectionOffersOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ other, offer, bot, ...connection }) =>
					Effect.tap(newId("connection"), (id) =>
						Effect.andThen(
							other === null
								? Effect.void
								: UiRpc.wrap(
										keyed((key) =>
											client.ConnectionLabel({ id: other.id, was: null, to: other.label, key }),
										),
									),
							UiRpc.wrap(
								keyed((key) =>
									client.ConnectionStart({ connection: { id, ...connection }, offer, bot, key }),
								),
							),
						),
					),
		),
	)
}

/** What a connection's account is called; null takes the name away. */
export class LabelConnection extends AppCommand.Service<LabelConnection>()("kira/LabelConnection", {
	args: { id: Id, was: Schema.NullOr(Schema.String), to: Schema.NullOr(Schema.String) },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [ConnectionsOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, was, to }) =>
					Effect.asVoid(UiRpc.wrap(keyed((key) => client.ConnectionLabel({ id, was, to, key })))),
		),
	)
}

/** Whether one of the person's bots takes a workspace connection's tools. */
export class ConnectionAttach extends AppCommand.Service<ConnectionAttach>()(
	"kira/ConnectionAttach",
	{
		args: { id: Id, bot: Id, on: Schema.Boolean },
		success: Schema.Void,
		error: Failure,
		// what a bot asks for goes by the apps it has
		invalidates: () => [ConnectionsOf, HostedBots],
	},
) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, bot, on }) =>
					Effect.asVoid(UiRpc.wrap(keyed((key) => client.ConnectionAttach({ id, bot, on, key })))),
		),
	)
}

/** Confirms the tools a check found, by the list the person saw. */
export class ConfirmTools extends AppCommand.Service<ConfirmTools>()("kira/ConfirmTools", {
	args: { id: Id, was: Schema.String, tools: Schema.Array(Schema.String) },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [ConnectionsOf, ConnectionOffersOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, was, tools }) =>
					Effect.asVoid(
						UiRpc.wrap(keyed((key) => client.ConnectionConfirm({ id, was, tools, key }))),
					),
		),
	)
}

/**
 * Confirms one tool by its name. The agent service is asked first, and the tool is listed only when
 * it finds no problem calling it through the connection's credential.
 */
export class NameTool extends AppCommand.Service<NameTool>()("kira/NameTool", {
	args: { id: Id, tool: Schema.String },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [ConnectionsOf, ConnectionOffersOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, tool }) =>
					Effect.asVoid(UiRpc.wrap(keyed((key) => client.ConnectionToolName({ id, tool, key })))),
		),
	)
}

/** A tool's policy, from what the person saw to what they picked. */
export class SetToolPolicy extends AppCommand.Service<SetToolPolicy>()("kira/SetToolPolicy", {
	args: { connection: Id, tool: Schema.String, was: OutwardPolicy, to: OutwardPolicy },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [ConnectionsOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ connection, tool, was, to }) =>
					Effect.asVoid(
						UiRpc.wrap(keyed((key) => client.ToolPolicySet({ connection, tool, was, to, key }))),
					),
		),
	)
}

/** Whether what a connection reads may carry words from outside, from what the person saw. */
export class SetBringsOutside extends AppCommand.Service<SetBringsOutside>()(
	"kira/SetBringsOutside",
	{
		args: { id: Id, was: Schema.Boolean, to: Schema.Boolean },
		success: Schema.Void,
		error: Failure,
		invalidates: () => [ConnectionsOf, HostedBots],
	},
) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, was, to }) =>
					Effect.asVoid(
						UiRpc.wrap(keyed((key) => client.ConnectionBringsOutside({ id, was, to, key }))),
					),
		),
	)
}

/** Checks a broken connection again. */
export class ReconnectTool extends AppCommand.Service<ReconnectTool>()("kira/ReconnectTool", {
	args: { id: Id },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [ConnectionsOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id }) =>
					Effect.asVoid(UiRpc.wrap(keyed((key) => client.ConnectionReconnect({ id, key })))),
		),
	)
}

/** Disconnects a connection for good. */
export class DisconnectTool extends AppCommand.Service<DisconnectTool>()("kira/DisconnectTool", {
	args: { id: Id },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [ConnectionsOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id }) =>
					Effect.asVoid(UiRpc.wrap(keyed((key) => client.ConnectionDisconnect({ id, key })))),
		),
	)
}

/** A connection's standing approvals, active first. */
export class StandingsOf extends UiRpc.QueryService<StandingsOf>()("kira/Standings", {
	group: Api,
	client: KiraClient,
	tag: "StandingList",
	staleTime: "30 seconds",
}) {}

/** Lets a bot use one tool without asking, within the fields fixed, for so many uses and days. */
export class GrantStanding extends AppCommand.Service<GrantStanding>()("kira/GrantStanding", {
	args: {
		connection: Id,
		bot: Schema.String,
		tool: Schema.String,
		fixed: Fixed,
		uses: Schema.Int,
		days: Schema.Int,
	},
	success: Schema.Void,
	error: Failure,
	invalidates: ({ connection }) => [StandingsOf.entry({ connection })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ connection, bot, tool, fixed, uses, days }) =>
					Effect.asVoid(
						Effect.flatMap(Effect.zip(newId("standing"), Clock.currentTimeMillis), ([id, now]) =>
							UiRpc.wrap(
								keyed((key) =>
									client.StandingGrant({
										standing: {
											id,
											bot,
											connection,
											tool,
											fixed,
											uses,
											expiresAt: now + days * 86_400_000,
										},
										key,
									}),
								),
							),
						),
					),
		),
	)
}

/** Takes a standing approval back. */
export class RevokeStanding extends AppCommand.Service<RevokeStanding>()("kira/RevokeStanding", {
	args: { connection: Id, id: Id },
	success: Schema.Void,
	error: Failure,
	invalidates: ({ connection }) => [StandingsOf.entry({ connection })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id }) =>
					Effect.asVoid(UiRpc.wrap(keyed((key) => client.StandingRevoke({ id, key })))),
		),
	)
}

/** Everything connections need, read and changed. */
export const ConnectionsData = together(
	refreshed(ConnectionsOf, "Connections"),
	refreshed(ConnectionOffersOf, "ConnectionOffers"),
	held(TakeOffered),
	held(DeclineOffered),
	held(StartConnection),
	held(LabelConnection),
	held(ConnectionAttach),
	held(ConfirmTools),
	held(NameTool),
	held(SetToolPolicy),
	held(SetBringsOutside),
	held(ReconnectTool),
	held(DisconnectTool),
	refreshed(StandingsOf, "StandingList"),
	held(GrantStanding),
	held(RevokeStanding),
)
