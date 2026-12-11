import * as RpcMiddleware from "effect/rpc/RpcMiddleware"
import * as Schema from "effect/Schema"
import type { CurrentStamp } from "@kira/kit/Stamp"

export class Unauthorized extends Schema.TaggedError<
	Unauthorized,
	{ readonly brand: unique symbol }
>()("Unauthorized", {}) {}

export class Session extends RpcMiddleware.Service<Session, { provides: CurrentStamp }>()(
	"Kira/Session",
	{ error: Unauthorized },
) {}

export const ACTOR_HEADER = "x-kira-actor"

/** Set only by Kira's own app worker, after it checks an external agent's OAuth token. */
export const AGENT_HEADER = "x-kira-agent"
