import * as RpcMiddleware from "effect/rpc/RpcMiddleware"
import type { CurrentStamp } from "@kira/kit/Stamp"
import { Unauthorized } from "../Session.middleware.ts"

export class Membership extends RpcMiddleware.Service<Membership, { requires: CurrentStamp }>()(
	"Kira/Membership",
	{ error: Unauthorized },
) {}
