import { PictureKeyApi } from "@kira/wire/PictureKeyApi"
import { Context, Effect, Layer, Redacted, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { HttpApiClient } from "effect/http-api"
import { UiHttpApi } from "effect/ui"
import { AppCommand } from "./AppCommand.ts"
import { call } from "./CodeRun.ts"

// What the app asks of the key that pays for the pictures bots make: typed once, sent to kira's
// server, which keeps it sealed, and never shown again.

const PATH = "/api/pictures/key"

export class PictureKeyClient extends Context.Service<
	PictureKeyClient,
	HttpApiClient.ForApi<typeof PictureKeyApi>
>()("kira/PictureKeyClient") {
	static readonly layer = Layer.effect(PictureKeyClient, HttpApiClient.make(PictureKeyApi))
}

/** Whether there is one, by whom and since when. */
export class PictureKeyOf extends UiHttpApi.QueryService<PictureKeyOf>()("kira/PictureKeyOf", {
	api: PictureKeyApi,
	client: PictureKeyClient,
	group: "pictureKey",
	endpoint: "read",
	staleTime: "10 seconds",
}) {}

/** Gives one, in place of the one before. */
export class SetPictureKey extends AppCommand.Service<SetPictureKey>()("kira/SetPictureKey", {
	args: { value: Schema.Redacted(Schema.String) },
	success: Schema.Void,
	/** the server's words for why not */
	error: Schema.String,
	invalidates: () => [PictureKeyOf],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ value }: { readonly value: Redacted.Redacted }) =>
					call(
						http,
						HttpClientRequest.put(PATH).pipe(
							HttpClientRequest.bodyJsonUnsafe({ value: Redacted.value(value) }),
						),
						Schema.Unknown,
					).pipe(Effect.asVoid),
		),
	)
}

export class RemovePictureKey extends AppCommand.Service<RemovePictureKey>()(
	"kira/RemovePictureKey",
	{
		args: {},
		success: Schema.Void,
		error: Schema.String,
		invalidates: () => [PictureKeyOf],
	},
) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) => () =>
				call(http, HttpClientRequest.delete(PATH), Schema.Unknown).pipe(Effect.asVoid),
		),
	)
}
