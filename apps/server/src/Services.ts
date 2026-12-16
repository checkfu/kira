import type { Board as TheBoard } from "@kira/board/Board"
import * as Context from "effect/Context"
import type * as Effect from "effect/Effect"
import type { Checkfu } from "./Checkfu.ts"
import type { HostMoved as TheHostMoved } from "./HostMoved.ts"

// What the server's pieces ask of the workspace they live in, as services, in place of the same
// things threaded through each one's parameters. A piece reads what it needs where it is made
// (`yield* Board`), and a test gives it just that. Pieces move here one at a time, leaves first; the
// rest take them as parameters still. The one place the services are made is the workspace's own
// start (Workspace.ts).

/** The workspace's board: every record of it, and the rules that change them. */
export class Board extends Context.Service<Board, TheBoard>()("@kira/server/Services/Board") {}

/** How the workspace tells its open pages that the board moved. */
export class Pulse extends Context.Service<
	Pulse,
	{
		/** The board changed: open pages are told. */
		readonly tell: Effect.Effect<void>
	}
>()("@kira/server/Services/Pulse") {}

/** When the agent service last said a session moved, for the clocks that otherwise ask it on a timer (HostMoved.ts). */
export class HostMoved extends Context.Service<HostMoved, TheHostMoved>()(
	"@kira/server/Services/HostMoved",
) {}

/**
 * The agents' host, where this workspace has one: its client, every call a span of its own. A
 * workspace with none does not provide it, and a piece that can do without asks for it as an option
 * (`Effect.serviceOption(Host)`). A test gives a partial one, `Layer.mock(Host)({ message })`.
 */
export class Host extends Context.Service<Host, Checkfu>()("@kira/server/Services/Host") {}
