import { SentSecret } from "@kira/board/SecretRefs"
import { Schema } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"
import { CodeRefused } from "./CodeApi.ts"

/**
 * What the app asks kira's server about the key that pays for the pictures bots make. The agent
 * service makes none, so kira's server asks for them itself and keeps this key, sealed. No answer
 * holds its value.
 */

/** The key as a page shows it: who gave it and when. */
export const PictureKeyShown = Schema.Struct({
	/** false where this deployment has nothing to seal a key with */
	canKeep: Schema.Boolean,
	key: Schema.NullOr(Schema.Struct({ by: Schema.String, at: Schema.Int })),
})
export type PictureKeyShown = typeof PictureKeyShown.Type

const PictureKeyGroup = HttpApiGroup.make("pictureKey")
	.add(
		HttpApiEndpoint.get("read", "/api/pictures/key", {
			success: PictureKeyShown,
			error: CodeRefused,
		}),
	)
	.add(
		HttpApiEndpoint.put("set", "/api/pictures/key", {
			payload: Schema.Struct({ value: SentSecret }),
			success: Schema.Void,
			error: CodeRefused,
		}),
	)
	.add(
		HttpApiEndpoint.delete("remove", "/api/pictures/key", {
			success: Schema.Void,
			error: CodeRefused,
		}),
	)

export class PictureKeyApi extends HttpApi.make("kira-picture-key").add(PictureKeyGroup) {}
