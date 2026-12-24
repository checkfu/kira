import { Api } from "@kira/board/Api"
import { NewSecret, SecretName, SecretValue } from "@kira/board/SecretRefs"
import { Effect, Redacted, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { UiRpc } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { AutomationOf, AutomationsOf } from "./Automations.ts"
import { Failure, held, KiraClient, problemOf, refreshed, Settled, together } from "./Client.ts"

// The secrets a person's automations sign in with, as the screens read and change them. A value
// goes one way: to the server, which hands it on to the agent service — but for a webhook's
// signing secret, which the server keeps itself, by the automation whose check reads it. Nothing
// here reads one.

/** The reader's own, by name. */
export class AutomationSecretsOf extends UiRpc.QueryService<AutomationSecretsOf>()(
	"kira/AutomationSecrets",
	{ group: Api, client: KiraClient, tag: "AutomationSecretList", staleTime: "1 minute" },
) {}

const PATH = "/api/automations/secrets"

/** Sends a value; answers why it was not kept, in the server's words, or null when it was. */
const keeping = (http: HttpClient.HttpClient, path: string, body: unknown) =>
	http.execute(HttpClientRequest.post(path).pipe(HttpClientRequest.bodyJsonUnsafe(body))).pipe(
		Effect.flatMap((response) =>
			response.status < 300
				? Effect.succeed(null)
				: Effect.map(problemOf(response), (said) => said ?? "That secret couldn't be saved."),
		),
		Effect.map((error) => ({ error })),
		Effect.orElseSucceed(() => ({ error: "Couldn't reach the workspace. Try again." })),
	)

/** What a bot of the reader's has asked them for and they have not answered. */
export class SecretAsksOf extends UiRpc.QueryService<SecretAsksOf>()("kira/SecretAsks", {
	group: Api,
	client: KiraClient,
	tag: "SecretAsks",
	staleTime: "10 seconds",
}) {}

/**
 * Gives what a bot asked for, by the ask's id: the server keeps it as the ask named it, so only
 * the value goes. Answers why it was not kept, or null.
 */
export class GiveAsked extends AppCommand.Service<GiveAsked>()("kira/GiveAsked", {
	args: { id: Schema.String, bot: Schema.String, value: Schema.Redacted(SecretValue) },
	success: Settled,
	invalidates: ({ bot }) => [AutomationSecretsOf, SecretAsksOf.entry({ bot })],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, value }) =>
					keeping(http, `${PATH}/asked/${id}`, { value: Redacted.value(value) }),
		),
	)
}

/** Says no to a bot's ask. */
export class DeclineAsked extends UiRpc.CommandService<DeclineAsked>()("kira/DeclineAsked", {
	group: Api,
	client: KiraClient,
	tag: "SecretAskDecline",
	args: { id: Schema.String, bot: Schema.String },
	request: ({ id }) => ({ payload: { id } }),
	invalidates: ({ bot }) => [SecretAsksOf.entry({ bot })],
}) {}

/** Adds a secret, or gives one a new value. */
export class KeepSecret extends AppCommand.Service<KeepSecret>()("kira/KeepSecret", {
	args: {
		to: Schema.Union([
			Schema.TaggedStruct("Add", { secret: NewSecret }),
			Schema.TaggedStruct("Replace", { name: SecretName }),
		]),
		value: Schema.Redacted(SecretValue),
	},
	success: Settled,
	invalidates: () => [AutomationSecretsOf, AutomationsOf, AutomationOf],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ to, value }) =>
					to._tag === "Add"
						? keeping(http, PATH, { ...to.secret, value: Redacted.value(value) })
						: keeping(http, `${PATH}/${to.name}`, { value: Redacted.value(value) }),
		),
	)
}

/** Takes a secret away. */
export class RemoveSecret extends UiRpc.CommandService<RemoveSecret>()("kira/RemoveSecret", {
	group: Api,
	client: KiraClient,
	tag: "AutomationSecretRemove",
	invalidates: () => [AutomationSecretsOf, AutomationsOf, AutomationOf],
}) {}
/**
 * Keeps the signing secret an automation's webhook check verifies deliveries by, given in the
 * trigger card. The value goes to the server's own keeping, by the automation, and nowhere else:
 * a signature is checked at the door, on the server, and the value is never shown again.
 */
export class KeepWebhookSecret extends AppCommand.Service<KeepWebhookSecret>()(
	"kira/KeepWebhookSecret",
	{
		args: { automation: Schema.String, name: SecretName, value: Schema.Redacted(SecretValue) },
		success: Settled,
		error: Failure,
		invalidates: () => [AutomationOf],
	},
) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ automation, name, value }) =>
					keeping(http, `${PATH}/for/${encodeURIComponent(automation)}`, {
						name,
						value: Redacted.value(value),
					}),
		),
	)
}

export const AutomationSecretsData = together(
	refreshed(AutomationSecretsOf, "AutomationSecretList"),
	refreshed(SecretAsksOf, "SecretAsks"),
	held(KeepSecret),
	held(GiveAsked),
	held(DeclineAsked),
	held(RemoveSecret),
	held(KeepWebhookSecret),
)

export type { AutomationSecret } from "@kira/board/SecretRefs"
