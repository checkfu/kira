import * as RpcMiddleware from "effect/rpc/RpcMiddleware"
import type { CurrentStamp } from "@kira/kit/Stamp"
import { Unauthorized } from "@kira/kit/Refusal"

export class Membership extends RpcMiddleware.Service<Membership, { requires: CurrentStamp }>()(
	"Kira/Membership",
	{ error: Unauthorized },
) {}
