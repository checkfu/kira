import { BotId } from "@kira/board/Bots"
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"
import { CodeRefused } from "./CodeApi.ts"
import { SecretsListed } from "./ProjectApi.ts"

/**
 * What the app asks kira's server about a bot's own secrets: the names, the hosts each may be sent
 * to, by whom and when. Its person's alone: anyone else is told there is no such bot. A value is
 * never in an answer.
 */
const BotSecretsGroup = HttpApiGroup.make("botSecrets").add(
	HttpApiEndpoint.get("secrets", "/api/bots/:bot/secrets", {
		params: { bot: BotId },
		success: SecretsListed,
		error: CodeRefused,
	}),
)

export class BotSecretApi extends HttpApi.make("kira-bot-secrets").add(BotSecretsGroup) {}
