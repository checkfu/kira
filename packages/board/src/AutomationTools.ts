import type { Schema } from "effect"
import type { Connection } from "./Connections.ts"
import { isRecord } from "./JsonValues.ts"

// A tool step calls one tool of a connected app. The graph cannot name the credential that signs
// the call: the host knows it, and Kira keeps no copy of its id. So the node carries placeholders
// the runner replaces as it sends, by asking the host which credential in the bot's vault is for
// the connection's server.

type Json = Schema.Json

/** What stands for a connection's server in a tool node's target: this and the connection's id. */
const TOOL_SERVER_AT = "kira-tool-server:"
/** What stands for the bot's vault, and for the credential in it, until the runner puts them in. */
export const TOOL_VAULT_AT = "kira-tool-vault"
export const TOOL_CREDENTIAL_AT = "kira-tool-credential"

/** The placeholder for a connection's server. */
export const toolServerAt = (connection: string) => `${TOOL_SERVER_AT}${connection}`

/** The connection a placeholder names, when it is one. */
export const connectionAtOf = (text: unknown): string | undefined =>
	typeof text === "string" && text.startsWith(TOOL_SERVER_AT)
		? text.slice(TOOL_SERVER_AT.length)
		: undefined

/**
 * Why a tool step can't run, or null: it names a connection and a tool outright, the connection is
 * one of the bot the automation runs as and is working, the tool is one a person confirmed on it,
 * and its input is an object of the tool's arguments.
 */
export const toolProblem = (
	found: Connection | undefined,
	connection: string | null,
	tool: string | null,
	bot: string,
	input: Json,
): string | null => {
	if (connection === null || tool === null) {
		return "Name its connection and its tool: one left to be filled in when it runs can't be checked."
	}
	if (found === undefined) {
		return `There is no connection ${connection} here.`
	}
	// the workspace's own connections are everyone's; a bot's own stay its person's through the
	// default bot it names (as rows saved before the owner model did)
	if (found.owner !== "workspace" && found.owner !== bot) {
		return "That connection is not this workspace's, and not the bot's the automation runs as."
	}
	switch (found.state) {
		case "checking":
			return "Its connection has not been checked yet."
		case "broken":
			return `Its connection is broken${found.why === null ? "" : `: ${found.why}`}. Fix it, or pick another.`
		case "disconnected":
			return "Its connection was disconnected."
		case "working":
			break
	}
	if (!found.tools.some((each) => each.name === tool)) {
		return `${tool} is not a tool a person confirmed on this connection.`
	}
	return isRecord(input) ? null : "Its input must be an object: the tool's arguments by name."
}

const parsed = (address: string): URL | undefined => {
	try {
		return new URL(address)
	} catch {
		return undefined
	}
}

/** A path without its trailing slashes: "/" is nothing. */
const pathOf = (url: URL): string => url.pathname.replace(/\/+$/u, "")

/**
 * Whether a credential's target covers a server's address. Parsed, never compared as text: the same
 * scheme, host and port (a default port is none), then the path: the same, or, for a prefix, one
 * the target's path begins on a "/" boundary. So `https://api.example.com` covers
 * `https://api.example.com/mcp` and does not cover `https://api.example.com.other.net`.
 */
export const covers = (target: string, server: string, how: "exact" | "prefix"): boolean => {
	const [one, other] = [parsed(target), parsed(server)]
	if (one === undefined || other === undefined) {
		return false
	}
	if (
		one.protocol !== other.protocol ||
		one.hostname.toLowerCase() !== other.hostname.toLowerCase() ||
		one.port !== other.port
	) {
		return false
	}
	const [from, at] = [pathOf(one), pathOf(other)]
	return how === "exact" ? at === from : at === from || at.startsWith(`${from}/`)
}
