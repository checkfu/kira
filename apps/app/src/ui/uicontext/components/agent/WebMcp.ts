/// <reference types="webmcp-types" />
import type { Scope } from "effect"
import { Data, Effect } from "effect"
import type { Json } from "./Agent.ts"

/** The browser refused a tool, such as a name another tool already holds. */
class RegisterFailed extends Data.TaggedError("RegisterFailed")<{ readonly tool: string }> {}

// Every call to `document.modelContext` lives in this file. WebMCP is a draft that still changes,
// so when it does, this is the one place to update. Types come from `webmcp-types`.

/** What an agent passes a tool: parsed JSON, checked by the tool's own Schema before use. */
export type ToolInput = { readonly [key: string]: Json }

/** A tool as this registry defines it, before WebMCP sees it. */
export interface Tool {
	readonly name: string
	readonly title: string
	readonly description: string
	readonly inputSchema: Json
	readonly outputSchema?: Json
	readonly annotations: {
		readonly readOnlyHint?: boolean
		readonly consequentialHint?: boolean
		readonly untrustedContentHint?: boolean
	}
	/** resolves with the result, or `{ error }`; never throws (agents don't see thrown messages) */
	readonly execute: (input: ToolInput, signal: AbortSignal) => Promise<Json>
}

/** Whether this page can offer tools to a browser agent: WebMCP is present and the context is secure. */
export const available = (): boolean =>
	typeof document !== "undefined" &&
	"modelContext" in document &&
	document.modelContext !== undefined

/**
 * Runs one of the page's registered tools as a browser agent would (getTools, then executeTool),
 * for demos and checks. Resolves with its parsed result, or `{ error }` without WebMCP.
 */
export const call = (name: string, input: ToolInput): Effect.Effect<Json> =>
	Effect.promise(async (): Promise<Json> => {
		const context = available() ? document.modelContext : undefined
		if (context === undefined) {
			return { error: "This browser has no WebMCP." }
		}
		const tool = (await context.getTools()).find((t) => t.name === name)
		if (tool === undefined) {
			return { error: `No tool named ${name} is registered.` }
		}
		const result = await context.executeTool(tool, input)
		return JSON.parse(result) as Json
	})

/**
 * Registers `tools` for as long as the current Scope lives; closing it aborts the registration.
 * Without WebMCP it does nothing, and the page works the same for people.
 */
export const register = (tools: ReadonlyArray<Tool>): Effect.Effect<void, never, Scope.Scope> =>
	Effect.gen(function* () {
		const context = available() ? document.modelContext : undefined
		if (context === undefined) {
			return
		}
		const controller = new AbortController()
		yield* Effect.addFinalizer(() => Effect.sync(() => controller.abort()))
		yield* Effect.forEach(
			tools,
			(tool) =>
				Effect.tryPromise({
					try: () =>
						context.registerTool(
							{
								name: tool.name,
								title: tool.title,
								description: tool.description,
								inputSchema: tool.inputSchema,
								outputSchema: tool.outputSchema,
								annotations: { ...tool.annotations },
								execute: async (input: ToolInput, { signal }: { signal: AbortSignal }) => {
									try {
										return await tool.execute(input, signal)
									} catch {
										return { error: "The tool failed unexpectedly." }
									}
								},
							} as WebMCP.ModelContextToolFromSchema,
							{ signal: controller.signal },
						),
					// a tool the browser refuses (a name clash) is left out; the others still register
					catch: () => new RegisterFailed({ tool: tool.name }),
				}).pipe(Effect.ignore),
			{ discard: true },
		)
	})
