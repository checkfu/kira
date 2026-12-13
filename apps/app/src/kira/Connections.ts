import { Api } from "@kira/board/Api"
import { OutwardPolicy } from "@kira/board/Outward"
import { Id } from "@kira/board/Values"
import { pipe, Effect, Schema } from "effect"
import { Command, UiRpc } from "effect/ui"
import { KiraClient, withClient, Failure, and, held, refreshed } from "./Client.ts"

// Connections, as the screens read and change them: the outside servers agents were given, the
// tools a person confirmed on each, and each change through its RPC under a key of its own.

/** Every connection, newest first; disconnected ones last. */
export class ConnectionsOf extends UiRpc.QueryService<ConnectionsOf>()("kira/Connections", {
	group: Api,
	client: KiraClient,
	tag: "Connections",
	staleTime: "30 seconds",
}) {}

/** Gives one of the person's own agents a server, to be checked. Answers the new connection's id. */
export class StartConnection extends Command.Service<StartConnection>()("kira/StartConnection", {
	args: { owner: Schema.String, server: Schema.String, bringsOutside: Schema.Boolean },
	success: Id,
	error: Failure,
	invalidates: () => [ConnectionsOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ owner, server, bringsOutside }) =>
					Effect.tap(newId("connection"), (id) =>
						UiRpc.wrap(
							keyed((key) =>
								client.ConnectionStart({ connection: { id, owner, server, bringsOutside }, key }),
							),
						),
					),
		),
	)
}

/** Confirms the tools a check found, by the list the person saw. */
export class ConfirmTools extends Command.Service<ConfirmTools>()("kira/ConfirmTools", {
	args: { id: Id, was: Schema.String, tools: Schema.Array(Schema.String) },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [ConnectionsOf],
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

/** A tool's policy, from what the person saw to what they picked. */
export class SetToolPolicy extends Command.Service<SetToolPolicy>()("kira/SetToolPolicy", {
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

/** Checks a broken connection again. */
export class ReconnectTool extends Command.Service<ReconnectTool>()("kira/ReconnectTool", {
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
export class DisconnectTool extends Command.Service<DisconnectTool>()("kira/DisconnectTool", {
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

/** Everything connections need, read and changed. */
export const ConnectionsData = pipe(
	refreshed(ConnectionsOf),
	and(held(StartConnection)),
	and(held(ConfirmTools)),
	and(held(SetToolPolicy)),
	and(held(ReconnectTool)),
	and(held(DisconnectTool)),
)
