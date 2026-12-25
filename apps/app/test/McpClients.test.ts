import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { parse } from "smol-toml"
import { assert, describe, it } from "vitest"
import { showToast, ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { CopySettled, CopyText } from "../src/Clipboard.ts"
import {
	clientsOf,
	COMMON_CLIENTS,
	ConnectClients,
	DOOR_LOCAL_COMMAND,
	MCP_GAP,
} from "../src/settings/McpClients.ts"
import { doorLabels } from "../src/settings/locale/en/door.ts"
import { mcpClientsLabels } from "../src/settings/locale/en/mcpClients.ts"

// Every app Settings offers is one entry of data: its text for an address holds the address, and
// the entries that are a settings file read back as what they say they are.

/** Each app, in English: read with no words of another language above it. */
const CLIENTS = clientsOf({})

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

describe("the address and the blocks of the apps", () => {
	const DOOR = "https://door.example.com"
	const start = () => HtmlScene.make(ConnectClients, {})
	const scene = (work: (s: Effect.Success<ReturnType<typeof start>>) => void) =>
		Effect.runSync(Effect.scoped(Effect.map(start(), work)))

	// SEEN by the captain: a deployed workspace was told about `bun run dev`
	it("shows the address with its copy button when the door's address is known", () => {
		scene((s) => {
			s.loaded("door", { url: DOOR })
				.expect(Locator.text(`${DOOR}/mcp`))
				.toExist()
				.expect(HtmlLocator.role("button", { name: "Copy" }))
				.toHaveCount(1)
				.expect(Locator.text("bun", { exact: false }))
				.toBeAbsent()
				.expect(Locator.text(doorLabels["settings.door.unknown"]))
				.toBeAbsent()
				// the sign-in is the same for every app, and said once
				.expect(Locator.text(mcpClientsLabels["settings.mcpClients.once"]))
				.toHaveCount(1)
		})
	})

	it("shows the two most used apps first, and the rest after Other apps, then folds them again", () => {
		scene((s) => {
			s.loaded("door", { url: DOOR })
				.expect(HtmlLocator.role("button", { name: /^Copy for / }))
				.toHaveCount(COMMON_CLIENTS)
			for (const client of CLIENTS.slice(COMMON_CLIENTS)) {
				s.expect(HtmlLocator.role("region", { name: client.name })).toBeAbsent()
			}
			s.click(HtmlLocator.role("button", { name: "Other apps" }))
				.expect(HtmlLocator.role("button", { name: /^Copy for / }))
				.toHaveCount(CLIENTS.length)
				.click(HtmlLocator.role("button", { name: "Fewer apps" }))
				.expect(HtmlLocator.role("button", { name: /^Copy for / }))
				.toHaveCount(COMMON_CLIENTS)
		})
	})

	// SEEN in onboarding: one command-line client was offered, and every other app had to work out its own way
	it("shows a block for each app with its text, and Copy puts that block's text on the clipboard", () => {
		scene((s) => {
			s.loaded("door", { url: DOOR }).click(HtmlLocator.role("button", { name: "Other apps" }))
			for (const client of CLIENTS) {
				s.expect(HtmlLocator.role("region", { name: client.name })).toExist()
			}
			s.expect(HtmlLocator.role("button", { name: /^Copy for / })).toHaveCount(CLIENTS.length)
			for (const client of CLIENTS) {
				const title = `${client.name} setup copied`
				s.click(HtmlLocator.role("button", { name: `Copy for ${client.name}` }))
					.expectExact(CopyText.make({ text: client.text(`${DOOR}/mcp`), title }))
					.resolve(CopyText, CopySettled.make({ title, copied: true }))
					.sent(ToastProvider, showToast({ id: `copy:${title}`, title, variant: "success" }))
			}
		})
	})

	// SEEN by a newcomer on a fresh clone: they are whoever set it up, and were told to ask them
	it("tells a run on this machine where the address is, with the blocks' gap and the setting", () => {
		scene((s) => {
			s.loaded("door", { url: null, local: true })
				.expect(Locator.text(doorLabels["settings.door.localPrinted"]))
				.toExist()
				.expect(Locator.text(DOOR_LOCAL_COMMAND))
				.toExist()
				.expect(Locator.text(doorLabels["settings.door.localSets"]))
				.toExist()
				.expect(Locator.text(doorLabels["settings.door.unknown"]))
				.toBeAbsent()
				// a text with a gap in it is not one to copy
				.expect(HtmlLocator.role("button", { name: /^Copy/ }))
				.toBeAbsent()
		})
		// told its door, a local run shows it as any run does; and a deployed one is as it was
		scene((s) => {
			s.loaded("door", { url: "http://localhost:1337", local: true })
				.expect(Locator.text("http://localhost:1337/mcp"))
				.toExist()
				.expect(Locator.text(doorLabels["settings.door.localPrinted"]))
				.toBeAbsent()
		})
	})

	it("says who knows the address when this kira has not said it, and offers no block", () => {
		scene((s) => {
			s.loaded("door", { url: null, local: false })
				.expect(HtmlLocator.role("status"))
				.toHaveText(doorLabels["settings.door.unknown"])
				.expect(HtmlLocator.role("button", { name: /^Copy/ }))
				.toBeAbsent()
				.expect(HtmlLocator.role("region", { name: "Claude Code" }))
				.toBeAbsent()
				// nothing a person on a deployed workspace cannot act on: no README, no commands
				.expect(Locator.text("README", { exact: false }))
				.toBeAbsent()
				.expect(Locator.text(doorLabels["settings.door.localPrinted"]))
				.toBeAbsent()
		})
	})
})
