import type { CodeEvent } from "../src/CodeFeed.ts"

/** One event of a session on a machine; `changed` names the file a call changed. */
export const event = (seq: number, type: string, text: string, changed?: string): CodeEvent => ({
	seq,
	id: `e${seq}`,
	type,
	at: "2026-01-01T00:00:00Z",
	text,
	tool: null,
	toolId: null,
	kind: null,
	isError: false,
	tokens: 0,
	...(changed === undefined
		? {}
		: { change: { path: changed, edits: [], whole: false, cut: false } }),
})
