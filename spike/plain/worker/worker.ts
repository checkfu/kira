/**
 * The board in a Durable Object: the workspace's one SQLite database, and a
 * socket that tells every open screen the number of the last change.
 * Only for the spike: one route per call, no sign-in.
 */
import { DurableObject } from "cloudflare:workers"
import { makeBoard, Refused, SCHEMA } from "../Board.ts"
import type { Board, Stamp } from "../Board.ts"

export class BoardObject extends DurableObject {
	readonly board: Board
	constructor(ctx: DurableObjectState, env: unknown) {
		super(ctx, env)
		const sql = ctx.storage.sql
		for (const statement of SCHEMA.split(/;\s*\n(?=CREATE|--|\s*$)/u)) {
			if (statement.trim() !== "") sql.exec(statement)
		}
		this.board = makeBoard({
			all: (query, ...binds) => sql.exec(query, ...binds).toArray() as never,
			run: (query, ...binds) => void sql.exec(query, ...binds),
			atomically: (work) => ctx.storage.transactionSync(work),
		})
	}

	async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url)
		if (request.headers.get("upgrade") === "websocket") {
			const pair = new WebSocketPair()
			this.ctx.acceptWebSocket(pair[1])
			pair[1].send(String(this.board.pulse()))
			return new Response(null, { status: 101, webSocket: pair[0] })
		}
		const stamp: Stamp = { by: "ada@example.com", agent: null, at: Date.now() }
		const body = request.method === "POST" ? ((await request.json()) as Record<string, never>) : {}
		try {
			const answer = this.call(url.pathname, body, stamp)
			if (request.method === "POST") {
				for (const socket of this.ctx.getWebSockets()) socket.send(String(this.board.pulse()))
			}
			return Response.json(answer ?? null)
		} catch (error) {
			if (error instanceof Refused) return Response.json({ refused: error.tag }, { status: 409 })
			throw error
		}
	}

	call(path: string, body: Record<string, never>, stamp: Stamp) {
		const { board } = this
		switch (path) {
			case "/file":
				return board.file(body["input"], stamp, body["key"])
			case "/edit":
				return board.edit(body["id"], body["field"], body["was"], body["to"], stamp, body["key"])
			case "/undo":
				return board.undo(body["seq"], stamp, body["key"])
			case "/list":
				return board.list(body["filter"] ?? {}, body["page"] ?? { take: 50 })
			case "/counts":
				return board.counts(body["filter"] ?? {})
			case "/get":
				return board.get(body["number"])
			default:
				return { pulse: board.pulse() }
		}
	}
}

export default {
	fetch: (request: Request, env: { BOARD: DurableObjectNamespace }) =>
		env.BOARD.get(env.BOARD.idFromName("workspace")).fetch(request),
}
