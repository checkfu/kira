import { Effect, Schema, SchemaTransformation } from "effect"
import { SentSecret } from "@kira/board/SecretRefs"
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"
import { CodeRefused, listOf } from "./CodeApi.ts"

/**
 * What the app asks Kira's server about a workspace's model keys, declared once: the server
 * answers from this and the app calls through it (UIX-11). A key goes through Kira once, on to
 * the agent service's vault of provider keys, and every answer says of one only what the service
 * keeps — never a value.
 */

/** What a provider's id looks like: the agent service's own rule for one. */
export const ModelProviderId = Schema.String.check(
	Schema.isMinLength(1),
	Schema.isMaxLength(64),
	Schema.isPattern(/^[a-z][a-z0-9-]*$/u),
)

/** A key as a page shows it: who set it and when, never its value. */
export const ModelKeyShown = Schema.Struct({
	id: Schema.String,
	label: Schema.String,
	by: Schema.NullOr(Schema.String),
	at: Schema.NullOr(Schema.String),
})
export type ModelKeyShown = typeof ModelKeyShown.Type

/** How a provider stands: a key of this workspace's, the service's own key, or none at all. */
export const ModelKeyState = Schema.Literals(["key", "service_key", "none"])
export type ModelKeyState = typeof ModelKeyState.Type

/** One provider's row: what keys it has (never values), and how many models run on them. */
export const ModelProviderShown = Schema.Struct({
	/** the provider's id on the agent service; a workspace's own for a custom provider */
	id: Schema.String,
	label: Schema.String,
	state: ModelKeyState,
	/** how many models the service lists for the provider's keys; 0 when none is saved */
	models: Schema.Finite.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
	/** the key this workspace saved, when there is one */
	key: Schema.optionalKey(ModelKeyShown),
	/** keys saved elsewhere — the service's dashboard, the CLI — each its own to take away */
	others: listOf(ModelKeyShown),
	/** curated, indexed, or custom: how the service knows the provider */
	source: Schema.optionalKey(Schema.NullOr(Schema.String)),
	/** the address a provider of the workspace's own is called at */
	baseUrl: Schema.optionalKey(Schema.NullOr(Schema.String)),
})
export type ModelProviderShown = typeof ModelProviderShown.Type

/** What a page reads of the keys and of the service that keeps them. */
export const ModelKeysListed = Schema.Struct({
	service: Schema.Struct({
		connected: Schema.Boolean,
		/** the service's release, as it says it; nothing when it says none */
		release: Schema.optionalKey(Schema.NullOr(Schema.String)),
		/** whether its release takes keys from Kira; read as true from a Kira built before it was said */
		canKeepKeys: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(true))),
	}),
	providers: listOf(ModelProviderShown),
})
export type ModelKeysListed = typeof ModelKeysListed.Type

/** How a provider of the workspace's own is called: its words for one. */
export const ModelProviderDefinition = Schema.Struct({
	name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
	base_url: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(2048)),
	format: Schema.Literals(["openai-completions", "openai-responses", "anthropic-messages"]),
	auth: Schema.optionalKey(
		Schema.Union([
			Schema.Struct({ type: Schema.Literals(["bearer"]) }),
			Schema.Struct({ type: Schema.Literals(["header"]), name: Schema.String }),
		]),
	),
})
export type ModelProviderDefinition = typeof ModelProviderDefinition.Type

/** What a person gives for a key: its value, and, for a provider of their own, how it is called. */
export const GivenModelKey = Schema.Struct({
	value: SentSecret,
	definition: Schema.optionalKey(ModelProviderDefinition),
})
export type GivenModelKey = typeof GivenModelKey.Type

const ModelKeysGroup = HttpApiGroup.make("modelKeys")
	.add(
		/** Every provider's keys, live ones, and how the service that keeps them stands. */
		HttpApiEndpoint.get("list", "/api/models/keys", {
			success: ModelKeysListed,
			error: CodeRefused,
		}),
	)
	.add(
		/** Saves a key for a provider, or replaces this workspace's own. */
		HttpApiEndpoint.put("set", "/api/models/keys/:provider", {
			params: { provider: ModelProviderId },
			payload: GivenModelKey,
			success: Schema.Void,
			error: CodeRefused,
		}),
	)
	.add(
		/** Takes one key away, this workspace's own or one saved elsewhere. */
		HttpApiEndpoint.delete("remove", "/api/models/keys/:provider/:id", {
			params: { provider: ModelProviderId, id: Schema.String },
			success: Schema.Void,
			error: CodeRefused,
		}),
	)

/** Everything the app asks Kira's server about model keys that is declared here so far. */
export class ModelKeysApi extends HttpApi.make("kira-model-keys").add(ModelKeysGroup) {}

/** The models the service can run, sent as `{ models }` and read as `{ id, provider }` pairs. */
export const ModelsWithProviders = Schema.Struct({
	models: listOf(Schema.Struct({ id: Schema.String, provider: Schema.String })).pipe(
		Schema.decodeTo(
			Schema.Array(Schema.Struct({ id: Schema.String, provider: Schema.String })),
			SchemaTransformation.transform({
				decode: ({ models }) => models,
				encode: (models) => ({ models }),
			}),
		),
	),
})
