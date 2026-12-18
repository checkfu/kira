import { assert, describe, it } from "vitest"
import { modelProvider } from "../src/Code.ts"

// KIR-832: a model is said with whose it is, and the route it is reached by where the host names one.

describe("whose a model is", () => {
	it("is told by its family, with no route", () => {
		assert.strictEqual(modelProvider("claude-sonnet-5-5"), "Anthropic")
		assert.strictEqual(modelProvider("gpt-6.2-sol"), "OpenAI")
		assert.strictEqual(modelProvider("gemini-3-pro"), "Google Gemini")
		assert.strictEqual(modelProvider("glm-5"), "Z.ai")
	})

	it("is told by its route where the route is a provider", () => {
		assert.strictEqual(modelProvider("anthropic/model-1"), "Anthropic")
		assert.strictEqual(modelProvider("openai/anything"), "OpenAI")
	})

	it("says the route it is reached by, after whose it is", () => {
		assert.strictEqual(
			modelProvider("cloudflare-ai-gateway/claude-sonnet-5-5"),
			"Anthropic via AI Gateway",
		)
		assert.strictEqual(modelProvider("openrouter/gpt-6.2-sol"), "OpenAI via OpenRouter")
	})

	it("is nothing where nothing says, and guesses none", () => {
		assert.isNull(modelProvider("something-new"))
		// a route alone says how it is reached
		assert.strictEqual(modelProvider("vercel/something-new"), "Vercel")
	})
})
