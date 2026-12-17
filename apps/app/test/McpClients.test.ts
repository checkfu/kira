import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { parse } from "smol-toml"
import { assert, describe, it } from "vitest"
import { showToast, ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { CopySettled, CopyText } from "../src/Clipboard.ts"
import { CLIENTS, ConnectClients, MCP_GAP } from "../src/settings/McpClients.ts"
import { DOOR_LOCAL_COMMAND } from "../src/settings/Mcp.ts"

// Every app Settings offers is one entry of data: its text for an address holds the address, and
// the entries that are a settings file read back as what they say they are.

const SAMPLE = "https://door.example.com/mcp"

describe("the apps that connect", () => {
	it("names each app once", () => {
		const names = CLIENTS.map((client) => client.name)
		assert.deepStrictEqual(names, [...new Set(names)])
		assert.isAbove(names.length, 6)
	})

	for (const client of CLIENTS) {
		it(`${client.name}: its text holds the address, and reads as ${client.kind}`, () => {
			const text = client.text(SAMPLE)
			assert.include(text, SAMPLE)
			if (client.kind === "json") {
				assert.include(JSON.stringify(JSON.parse(text)), SAMPLE)
			}
			if (client.kind === "toml") {
				assert.include(JSON.stringify(parse(text)), SAMPLE)
			}
			// the gap stands in for an address the page does not know, in the same places
			assert.include(client.text(MCP_GAP), MCP_GAP)
		})
	}

	it("puts the address where each app's own file reads it", () => {
		const by = (name: string) => CLIENTS.find((client) => client.name === name)?.text(SAMPLE) ?? ""
		assert.deepStrictEqual(JSON.parse(by("Cursor")), { mcpServers: { kira: { url: SAMPLE } } })
		assert.deepStrictEqual(JSON.parse(by("VS Code")), {
			servers: { kira: { type: "http", url: SAMPLE } },
		})
		assert.deepStrictEqual(parse(by("Codex, config file")), {
			mcp_servers: { kira: { url: SAMPLE } },
		})
		assert.strictEqual(by("Claude Code"), `claude mcp add --transport http kira ${SAMPLE}`)
	})
})

describe("the blocks of the apps", () => {
	const start = (mcp: string | null) => HtmlScene.make(ConnectClients, { mcp })
	const scene = (mcp: string | null, work: (s: Effect.Success<ReturnType<typeof start>>) => void) =>
		Effect.runSync(Effect.scoped(Effect.map(start(mcp), work)))

	it("shows a block for each app with its text, and Copy puts that block's text on the clipboard", () => {
		scene(SAMPLE, (s) => {
			for (const client of CLIENTS) {
				s.expect(HtmlLocator.role("region", { name: client.name }))
					.toExist()
					.expect(HtmlLocator.role("region", { name: client.name }))
					.toHaveText(new RegExp(client.name))
			}
			s.expect(HtmlLocator.role("button", { name: /^Copy for / })).toHaveCount(CLIENTS.length)
			for (const client of CLIENTS) {
				const title = `${client.name} setup copied`
				s.click(HtmlLocator.role("button", { name: `Copy for ${client.name}` }))
					.expectExact(CopyText.make({ text: client.text(SAMPLE), title }))
					.resolve(CopyText, CopySettled.make({ title, copied: true }))
					.sent(ToastProvider, showToast({ id: `copy:${title}`, title, variant: "success" }))
			}
		})
	})

	it("shows a gap where the address goes, and nothing to copy", () => {
		scene(null, (s) => {
			s.expect(Locator.text(DOOR_LOCAL_COMMAND))
				.toExist()
				.expect(HtmlLocator.role("button", { name: /^Copy/ }))
				.toBeAbsent()
		})
	})
})
