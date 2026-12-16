import { Refused } from "./Refused.ts"
import type { Actor } from "./Values.ts"
import { Context, Schema } from "effect"
import { RpcMiddleware } from "effect/rpc"

export const Key = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200))

export const Take = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 200 }))

export const page = <S extends Schema.Top>(entry: S) =>
	Schema.Struct({ entries: Schema.Array(entry), cursor: Schema.NullOr(Schema.String) })

/** Who is here: people, bots, machines, what they may do, and what waits for a yes. */
/** Whoever made a call, as the gate admitted them: a member, or the bot acting for one. */
export class Caller extends Context.Service<Caller, Actor>()("kira/board/Caller") {}

/**
 * The gate every call passes but `Me`, `Join` and `BackupRestore` (Gate.ts): it admits the caller,
 * checks they may send this call, and gives it to the handler as `Caller`. Implemented once, in
 * `handlers`. The calls added after `.middleware(Gated)` below are the ones it does not cover.
 */
export class Gated extends RpcMiddleware.Service<Gated, { provides: Caller }>()(
	"kira/board/Gated",
	{
		error: Refused,
	},
) {}
