import { PrefixShown } from "@kira/board/Prefixes"
import { Api } from "@kira/board/Api"
import { AppCommand } from "../AppCommand.ts"
import { stillOpen } from "../StillOpen.ts"
import { Effect, Option, Redacted, Schema } from "effect"
import { Query, UiRpc } from "effect/ui"
import {
	KiraClient,
	withClient,
	Failure,
	Settled,
	settledBy,
	refusalWords,
	together,
	held,
	refreshed,
	UNREACHED,
} from "./Client.ts"
import { IssueCounts, IssueGet, ProjectGet, Issues, Projects } from "./Issues.ts"

export class SignedOut extends Schema.TaggedError<SignedOut, { readonly brand: unique symbol }>()(
	"SignedOut",
	{},
) {}

/**
 * The person signed in, and the workspace's prefix, once they have joined.
 * Someone the gate let in who hasn't joined yet is SignedOut here: the
 * welcome screen (Welcome.ts) asks them to join.
 */
export class GetMe extends Query.Service<GetMe>()("kira/GetMe", {
	success: Schema.Struct({
		email: Schema.String,
		name: Schema.String,
		prefix: Schema.String,
		/** the prefixes it had before, which still name its issues; left out, none */
		formerPrefixes: Schema.optionalKey(Schema.Array(Schema.String)),
		/** whether a tracker can be imported from; left out, it can't */
		tracker: Schema.optionalKey(Schema.Boolean),
	}),
	error: SignedOut,
	staleTime: "1 hour",
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) => () =>
				client.Me().pipe(
					Effect.mapError(() => new SignedOut()),
					Effect.flatMap(({ email, name, prefix, formerPrefixes, tracker }) =>
						name === null
							? Effect.fail(new SignedOut())
							: Effect.succeed({ email, name, prefix, formerPrefixes, tracker }),
					),
				),
		),
	)
}

/** Who the gate let in, joined or not: what the welcome screen needs. */
export class Whoami extends UiRpc.QueryService<Whoami>()("kira/Whoami", {
	group: Api,
	client: KiraClient,
	tag: "Me",
	staleTime: "1 hour",
}) {}

/**
 * Joins the workspace under a name. Who they are is read again, so the app takes the screen from
 * the welcome as soon as the board reads them as a member, with no reload of the page between
 * (Welcome.ts reads the rest of what the screens hold again).
 */
export class JoinWorkspace extends AppCommand.Service<JoinWorkspace>()("kira/JoinWorkspace", {
	args: { name: Schema.String, prefix: Schema.optional(Schema.String) },
	success: Settled,
	invalidates: () => [Whoami, GetMe],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ name, prefix }) =>
					settledBy(client.Join(prefix === undefined ? { name } : { name, prefix }), (error) =>
						refusalWords(error, UNREACHED),
					),
		),
	)
}

/** How much the workspace's database holds. */
export class WorkspaceSizeOf extends UiRpc.QueryService<WorkspaceSizeOf>()("kira/WorkspaceSize", {
	group: Api,
	client: KiraClient,
	tag: "WorkspaceSizeGet",
	staleTime: "1 minute",
	// File checks run on the alarm without a workspace pulse. Only the open Backup section watches.
	refetchInterval: (result) =>
		Option.exists(stillOpen(result), ({ files }) => (files?.waiting ?? 0) > 0)
			? "15 seconds"
			: undefined,
}) {}

export class People extends UiRpc.QueryService<People>()("kira/People", {
	group: Api,
	client: KiraClient,
	tag: "People",
	staleTime: "1 minute",
}) {}

export class Bots extends UiRpc.QueryService<Bots>()("kira/Bots", {
	group: Api,
	client: KiraClient,
	tag: "Bots",
	staleTime: "1 minute",
}) {}

/** Every connected bot in the workspace, by name: whom a message can name. */
export class BotNames extends UiRpc.QueryService<BotNames>()("kira/BotNames", {
	group: Api,
	client: KiraClient,
	tag: "BotNames",
	staleTime: "1 minute",
}) {}

/** People outside the team, by name: who wrote what an import or a bridge brought in. */
export class Contacts extends UiRpc.QueryService<Contacts>()("kira/Contacts", {
	group: Api,
	client: KiraClient,
	tag: "Contacts",
	staleTime: "1 minute",
}) {}

/** How many contacts a page reads for their names: the most one call answers. */
export const CONTACTS_A_READ = 500

/** The newest refused commands: who sent each, which command and why. */
export class RefusalsOf extends UiRpc.QueryService<RefusalsOf>()("kira/Refusals", {
	group: Api,
	client: KiraClient,
	tag: "Refusals",
	staleTime: "10 seconds",
}) {}

export class DisconnectBot extends UiRpc.CommandService<DisconnectBot>()("kira/DisconnectBot", {
	group: Api,
	client: KiraClient,
	tag: "BotDisconnect",
	invalidates: () => [Bots, BotNames],
}) {}

/** Makes a key for a script of the person's: a connected app of theirs, and the key, answered this once. */
export class MakeScriptKey extends AppCommand.Service<MakeScriptKey>()("kira/MakeScriptKey", {
	args: { name: Schema.String },
	success: Schema.Redacted(Schema.String),
	error: Failure,
	invalidates: () => [Bots, BotNames],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ name }) =>
					UiRpc.wrap(Effect.map(client.ScriptKeyMake({ name }), ({ key }) => Redacted.make(key))),
		),
	)
}

/**
 * The signed-in person names themselves anew. Who they are is read again, and the people with
 * them: the rail, Members and every author line show the new name at once.
 */
export class RenameMe extends UiRpc.CommandService<RenameMe>()("kira/RenameMe", {
	group: Api,
	client: KiraClient,
	tag: "PersonRename",
	invalidates: () => [GetMe, Whoami, People],
}) {}

/** The issue prefix, what the next issue will be called, and the prefixes it had before. */
export class WorkspacePrefixOf extends UiRpc.QueryService<WorkspacePrefixOf>()(
	"kira/WorkspacePrefix",
	{ group: Api, client: KiraClient, tag: "WorkspacePrefix", staleTime: "1 minute" },
) {}

/**
 * Changes the issue prefix: every issue takes the new key, and the old one keeps working. `was` is
 * the prefix the person saw. Who they are is read again, which carries the prefix every screen shows.
 */
export class SetPrefix extends AppCommand.Service<SetPrefix>()("kira/SetPrefix", {
	args: { to: Schema.String, was: Schema.String },
	success: PrefixShown,
	error: Failure,
	invalidates: () => [GetMe, Whoami, WorkspacePrefixOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ to, was }) =>
					UiRpc.wrap(keyed((key) => client.WorkspacePrefixSet({ to, was, key }))),
		),
	)
}

/** Invites an address: it may join within 7 days. */
export class InvitePerson extends UiRpc.CommandService<InvitePerson>()("kira/InvitePerson", {
	group: Api,
	client: KiraClient,
	tag: "PersonInvite",
	invalidates: () => [People],
}) {}

/** Gives a member another role. */
export class SetPersonRole extends UiRpc.CommandService<SetPersonRole>()("kira/SetPersonRole", {
	group: Api,
	client: KiraClient,
	tag: "PersonSetRole",
	invalidates: () => [People],
}) {}

/** Takes an invitation back before its person signs in. */
export class WithdrawInvite extends UiRpc.CommandService<WithdrawInvite>()("kira/WithdrawInvite", {
	group: Api,
	client: KiraClient,
	tag: "PersonWithdraw",
	invalidates: () => [People],
}) {}

/** Deletes now what a removed person's bots can sign in to. */
export class EndSignIns extends UiRpc.CommandService<EndSignIns>()("kira/EndSignIns", {
	group: Api,
	client: KiraClient,
	tag: "PersonEndSignIns",
	invalidates: () => [People],
}) {}

/**
 * Removes a member: their bots disconnect, their issues are unassigned, their projects left without a
 * lead, and the automations that run as them turn off, offered to `automationsTo`.
 */
export class RemovePerson extends AppCommand.Service<RemovePerson>()("kira/RemovePerson", {
	args: { email: Schema.String, automationsTo: Schema.optional(Schema.String) },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [People, Bots, BotNames, Issues, IssueCounts, Projects, IssueGet, ProjectGet],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ email, automationsTo }) =>
					UiRpc.wrap(
						keyed((key) =>
							client.PersonRemove({
								email,
								key,
								...(automationsTo === undefined ? {} : { automationsTo }),
							}),
						),
					),
		),
	)
}

/** Changes one of a person's choices about their own bot: paused, may write, trusted. */
export class SetBot extends UiRpc.CommandService<SetBot>()("kira/SetBot", {
	group: Api,
	client: KiraClient,
	tag: "BotSet",
	invalidates: () => [Bots, BotNames],
}) {}

/** This file's services, who is here: the person signed in, people, bots, backups. */
export const WorkspaceData = together(
	// read again by a refresh
	refreshed(People, "People"),
	refreshed(WorkspacePrefixOf, "WorkspacePrefix"),
	refreshed(WorkspaceSizeOf, "WorkspaceSizeGet"),
	refreshed(Bots, "Bots"),
	refreshed(BotNames, "BotNames"),
	refreshed(Contacts, "Contacts"),
	refreshed(RefusalsOf, "Refusals"),
	// the rest: commands, and GetMe and Whoami, read once a page: who is signed in doesn't change with the board
	held(GetMe),
	held(Whoami),
	held(JoinWorkspace),
	held(DisconnectBot),
	held(MakeScriptKey),
	held(RenameMe),
	held(SetPrefix),
	held(InvitePerson),
	held(SetPersonRole),
	held(WithdrawInvite),
	held(EndSignIns),
	held(RemovePerson),
	held(SetBot),
)
