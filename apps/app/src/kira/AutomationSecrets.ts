import { Api } from "@kira/board/Api"
import { NewSecret, SecretName, SecretValue } from "@kira/board/SecretRefs"
import { Effect, pipe, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { Command, UiRpc } from "effect/ui"
import { AutomationOf, AutomationsOf } from "./Automations.ts"
import {
	and,
	Failure,
	held,
	KiraClient,
	problemOf,
	refreshed,
	Settled,
	withClient,
} from "./Client.ts"

// The secrets a person's automations sign in with, as the screens read and change them. A value
// goes one way: to the server, which hands it on to the agent service. Nothing here reads one.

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

/** Adds a secret, or gives one a new value. */
export class KeepSecret extends Command.Service<KeepSecret>()("kira/KeepSecret", {
	args: {
		to: Schema.Union([
			Schema.TaggedStruct("Add", { secret: NewSecret }),
			Schema.TaggedStruct("Replace", { name: SecretName }),
		]),
		value: SecretValue,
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
						? keeping(http, PATH, { ...to.secret, value })
						: keeping(http, `${PATH}/${to.name}`, { value }),
		),
	)
}

/** Takes a secret away. */
export class RemoveSecret extends Command.Service<RemoveSecret>()("kira/RemoveSecret", {
	args: { name: SecretName },
	success: Schema.Struct({ name: SecretName }),
	error: Failure,
	invalidates: () => [AutomationSecretsOf, AutomationsOf, AutomationOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ name }) =>
					UiRpc.wrap(client.AutomationSecretRemove({ name })),
		),
	)
}

export const AutomationSecretsData = pipe(
	refreshed(AutomationSecretsOf),
	and(held(KeepSecret)),
	and(held(RemoveSecret)),
)

export type { AutomationSecret } from "@kira/board/SecretRefs"
