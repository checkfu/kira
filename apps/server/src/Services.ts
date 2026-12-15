import type { Board as TheBoard } from "@kira/board/Board"
import * as Context from "effect/Context"
import type * as Effect from "effect/Effect"

// What the server's pieces ask of the workspace they live in, as services, in place of the same
// things threaded through each one's parameters. A piece reads what it needs where it is made
// (`yield* Board`), and a test gives it just that. Pieces move here one at a time, leaves first; the
// rest take them as parameters still. The one place the services are made is the workspace's own
// start (Workspace.ts).
//
// The agents' host is not here yet: its client has four members that are functions of no argument
// returning an Effect (models, environments, vaults, forks), which the lint rule on service shapes
// refuses. They become plain Effects first (CFU-14), and Host follows as a service.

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
