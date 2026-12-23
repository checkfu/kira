import { Effect, Redacted, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiHttpApi } from "effect/ui"
import { HttpClient, HttpClientRequest } from "effect/http"
import { ModelKeysApi, ModelProviderDefinition } from "@kira/wire/ModelKeysApi"
import { AppCommand } from "./AppCommand.ts"
import { CodeModels, call } from "./CodeRun.ts"
import { ModelKeysClient } from "./ModelKeysClient.ts"

// What the app asks of a workspace's model keys, kept apart from the page that shows them, so
// the page's code is only fetched when its section is opened. A key is typed once, sent to
// kira's server, which sends it to the agent service, and kept by no one in kira.

/** What the page reads of the keys and of the service that keeps them. */
export class ModelKeysOf extends UiHttpApi.QueryService<ModelKeysOf>()("kira/ModelKeysOf", {
	api: ModelKeysApi,
	client: ModelKeysClient,
	group: "modelKeys",
	endpoint: "list",
	// a key is saved and its row is read right after; the answer is cheap
	staleTime: "10 seconds",
}) {}

/** Whether this workspace has an agent service, as the read of its keys says; undefined until it has. */
export const hasAgentService = (
	keys: AsyncResult.AsyncResult<{ readonly service: { readonly connected: boolean } }, unknown>,
): boolean | undefined => (AsyncResult.isSuccess(keys) ? keys.value.service.connected : undefined)

/** Saves a key for a provider, or replaces the one this workspace saved. */
export class SetModelKey extends AppCommand.Service<SetModelKey>()("kira/SetModelKey", {
	args: {
		provider: Schema.String,
		value: Schema.Redacted(Schema.String),
		definition: Schema.optionalKey(ModelProviderDefinition),
	},
	success: Schema.Void,
	/** the server's words for why not */
	error: Schema.String,
	// the pickers read what the service can run: they have it the moment a key is kept
	invalidates: () => [CodeModels, ModelKeysOf],
}) {
	static readonly layer = this.toLayer(
		Effect.map(Effect.service(HttpClient.HttpClient), (http) => {
			const send = (
				provider: string,
				body: { value: string; definition?: ModelProviderDefinition },
			) =>
				call(
					http,
					HttpClientRequest.put(`/api/models/keys/${encodeURIComponent(provider)}`).pipe(
						HttpClientRequest.bodyJsonUnsafe(body),
					),
					Schema.Unknown,
				)
			return ({ provider, value, definition }) =>
				send(provider, {
					value: Redacted.value(value),
					...(definition === undefined ? {} : { definition }),
				}).pipe(Effect.asVoid)
		}),
	)
}

/** Takes one key away — this workspace's own, or one saved on the agent service. */
export class RemoveModelKey extends AppCommand.Service<RemoveModelKey>()("kira/RemoveModelKey", {
	args: { provider: Schema.String, id: Schema.String },
	success: Schema.Void,
	error: Schema.String,
	invalidates: () => [CodeModels, ModelKeysOf],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ provider, id }: { readonly provider: string; readonly id: string }) =>
					call(
						http,
						HttpClientRequest.delete(
							`/api/models/keys/${encodeURIComponent(provider)}/${encodeURIComponent(id)}`,
						),
						Schema.Unknown,
					).pipe(Effect.asVoid),
		),
	)
}
