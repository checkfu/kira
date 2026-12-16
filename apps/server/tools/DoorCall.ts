// One call of a stage's MCP door as its signed-in caller, as an older app makes it: no session, the
// revision in a header. The token is only sent, never printed.
import type { Answer, Fields } from "./RehearseRewind.ts"

const PROTOCOL = "2025-06-18"

/** The message in a door's answer, which may come as one event of a stream: its data line. */
const messageIn = (body: string) =>
	body.startsWith("event:") || body.startsWith("data:")
		? (body
				.split("\n")
				.findLast((line) => line.startsWith("data:"))
				?.slice(5)
				.trim() ?? "")
		: body

export const doorCall = (url: string, token: string) => {
	let ids = 0
	return async (tool: "act" | "get", args: Fields): Promise<Answer> => {
		ids += 1
		try {
			const response = await fetch(url, {
				method: "POST",
				headers: {
					"content-type": "application/json",
					accept: "application/json, text/event-stream",
					"mcp-protocol-version": PROTOCOL,
					authorization: `Bearer ${token}`,
				},
				body: JSON.stringify({
					jsonrpc: "2.0",
					id: ids,
					method: "tools/call",
					params: { name: tool, arguments: args },
				}),
			})
			const body = await response.text()
			if (!response.ok) {
				return { ok: false, text: `${response.status}` }
			}
			const message: { result?: { content?: Array<{ text?: string }>; isError?: boolean } } =
				JSON.parse(messageIn(body))
			return {
				ok: message.result?.isError !== true,
				text: message.result?.content?.[0]?.text ?? "",
			}
		} catch {
			return { ok: false, text: "no answer, or one that was not JSON" }
		}
	}
}
