import * as Cloudflare from "@alchemy.run/cloudflare"
import type { VersionSeen } from "@kira/board/Deploys"
import type { Seen } from "@kira/board/Errors"
import type * as Effect from "effect/Effect"

/**
 * The server as other Workers know it: its name and the methods they may call over a service
 * binding. Its making, which binds the workspace and the machines' objects, is in KiraServer.ts,
 * so a Worker that imports this hosts none of them; only the server does.
 */
export class KiraServer extends Cloudflare.Worker<
	KiraServer,
	{
		/** Errors Kira's collector took from Workers' traces, for the workspace to group. */
		readonly errorsSeen: (batch: ReadonlyArray<Seen>) => Effect.Effect<void>
		/** Worker versions Kira's collector saw serve calls: each a deploy the first time. */
		readonly deploysSeen: (batch: ReadonlyArray<VersionSeen>) => Effect.Effect<void>
	}
>()("KiraServer") {}
