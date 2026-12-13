import type { Board } from "@kira/board/Board"
import { PLAIN_HEADERS } from "@kira/board/Handlers"
import { Effect, Layer, Schema } from "effect"
import { McpServer, Tool, Toolkit } from "effect/ai"
import { doorMcp } from "../../src/DoorTools.ts"

// The door as the MCP conformance suite meets it: the real door (doorMcp, and the older
// revisions around it where it is served), with the suite's own test tools, resources and
// prompts beside it. These live here, in a test, and nowhere a workspace is served from: no real
// door has them, and none of them reads or writes the board.

/** A 1x1 red PNG. */
const PNG =
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=="

/** A WAV of one silent sample. */
const WAV = "UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA=="

/** Base64 as the bytes it holds. */
const bytes = (base64: string) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))

const Nothing = Schema.Struct({})

const SimpleText = Tool.make("test_simple_text", {
	description: "Answers a fixed text",
	parameters: Tool.EmptyParams,
	success: Schema.String,
})
const ImageContent = Tool.make("test_image_content", {
	description: "Answers a picture",
	parameters: Tool.EmptyParams,
	success: Nothing,
})
const AudioContent = Tool.make("test_audio_content", {
	description: "Answers a sound",
	parameters: Tool.EmptyParams,
	success: Nothing,
})
const EmbeddedResource = Tool.make("test_embedded_resource", {
	description: "Answers a resource",
	parameters: Tool.EmptyParams,
	success: Nothing,
})
const MixedContent = Tool.make("test_multiple_content_types", {
	description: "Answers a text, a picture and a resource",
	parameters: Tool.EmptyParams,
	success: Nothing,
})
const ErrorHandling = Tool.make("test_error_handling", {
	description: "Always fails",
	parameters: Tool.EmptyParams,
	success: Schema.String,
	failure: Schema.String,
})
const SchemaKeywords = Tool.dynamic("json_schema_2020_12_tool", {
	description: "Tool with JSON Schema 2020-12 features",
	parameters: {
		$schema: "https://json-schema.org/draft/2020-12/schema",
		type: "object",
		$defs: {
			address: {
				type: "object",
				properties: { street: { type: "string" }, city: { type: "string" } },
			},
		},
		properties: { name: { type: "string" }, address: { $ref: "#/$defs/address" } },
		additionalProperties: false,
	},
	success: Schema.String,
})

const TestTools = Toolkit.make(
	SimpleText,
	ImageContent,
	AudioContent,
	EmbeddedResource,
	MixedContent,
	ErrorHandling,
	SchemaKeywords,
)

const testHandlers = TestTools.toLayer({
	test_simple_text: () => Effect.succeed("This is a simple text response for testing."),
	test_image_content: () => Effect.succeed({}),
	test_audio_content: () => Effect.succeed({}),
	test_embedded_resource: () => Effect.succeed({}),
	test_multiple_content_types: () => Effect.succeed({}),
	test_error_handling: () => Effect.fail("This tool intentionally returns an error for testing"),
	json_schema_2020_12_tool: () => Effect.succeed("Received."),
})

const testTools = McpServer.toolkit(TestTools, {
	content: {
		test_image_content: () => [{ type: "image", data: bytes(PNG), mimeType: "image/png" }],
		test_audio_content: () => [{ type: "audio", data: bytes(WAV), mimeType: "audio/wav" }],
		test_embedded_resource: () => [
			{
				type: "resource",
				resource: {
					uri: "test://embedded-resource",
					mimeType: "text/plain",
					text: "This is an embedded resource content.",
				},
			},
		],
		test_multiple_content_types: () => [
			{ type: "text", text: "Multiple content types test:" },
			{ type: "image", data: bytes(PNG), mimeType: "image/png" },
			{
				type: "resource",
				resource: {
					uri: "test://mixed-content-resource",
					mimeType: "application/json",
					text: JSON.stringify({ test: "data", value: 123 }),
				},
			},
		],
	},
}).pipe(Layer.provide(testHandlers))

const testResources = Layer.mergeAll(
	McpServer.resource({
		uri: "test://static-text",
		name: "Static text",
		description: "A fixed text",
		mimeType: "text/plain",
		content: Effect.succeed("This is the content of the static text resource."),
	}),
	McpServer.resource({
		uri: "test://static-binary",
		name: "Static binary",
		description: "A fixed picture",
		mimeType: "image/png",
		content: Effect.succeed(bytes(PNG)),
	}),
	McpServer.resource`test://template/${Schema.String}/data`({
		name: "Template",
		description: "Data for an id",
		mimeType: "application/json",
		content: (_uri, id) =>
			Effect.succeed(JSON.stringify({ id, templateTest: true, data: `Data for ID: ${id}` })),
	}),
)

const testPrompts = Layer.mergeAll(
	McpServer.prompt({
		name: "test_simple_prompt",
		description: "A fixed prompt",
		content: () => Effect.succeed("This is a simple prompt for testing."),
	}),
	McpServer.prompt({
		name: "test_prompt_with_arguments",
		description: "A prompt of its two arguments",
		parameters: { arg1: Schema.String, arg2: Schema.String },
		content: ({ arg1, arg2 }) =>
			Effect.succeed(`Prompt with arguments: arg1='${arg1}', arg2='${arg2}'`),
	}),
	McpServer.prompt({
		name: "test_prompt_with_embedded_resource",
		description: "A prompt holding a resource",
		parameters: { resourceUri: Schema.String },
		content: ({ resourceUri }) =>
			Effect.succeed([
				{
					role: "user" as const,
					content: {
						type: "resource" as const,
						resource: {
							uri: resourceUri,
							mimeType: "text/plain",
							text: "Embedded resource content for testing.",
						},
					},
				},
				{
					role: "user" as const,
					content: { type: "text" as const, text: "Please process the embedded resource above." },
				},
			]),
	}),
	McpServer.prompt({
		name: "test_prompt_with_image",
		description: "A prompt holding a picture",
		content: () =>
			Effect.succeed([
				{
					role: "user" as const,
					content: { type: "image" as const, data: bytes(PNG), mimeType: "image/png" },
				},
				{
					role: "user" as const,
					content: { type: "text" as const, text: "Please analyze the image above." },
				},
			]),
	}),
)

/** The real door on `board`, with the suite's test tools, resources and prompts beside it. */
export const conformanceDoor = (board: Board) =>
	Layer.mergeAll(testTools, testResources, testPrompts).pipe(
		Layer.provideMerge(doorMcp(board, PLAIN_HEADERS)),
	)
