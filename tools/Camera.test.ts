import { NodeServices } from "@effect/platform-node"
import { Effect } from "effect"
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { chromium } from "playwright-core"
import { looked } from "./Camera.ts"

const fixture = (script: string) =>
	"data:text/html," +
	encodeURIComponent(
		`<div id="app"><button hidden>Test to here</button><p>Loading this page</p></div><script>${script}</script>`,
	)

await test("capture waits for seeded content once, before a script can navigate", async (t) => {
	const open = await chromium.launch()
	t.after(() => open.close())
	const ready = 'button:has-text("Test to here")'
	const delayed = fixture(
		`setTimeout(()=>document.querySelector("p").innerHTML="<button>Test to here</button>",1800)`,
	)
	for (const size of ["wide", "phone"] as const) {
		const seen = await Effect.runPromise(
			looked(open, delayed, size, {
				ready,
				act: async (page) => {
					assert.ok(await page.locator(ready).last().isVisible())
					await page.setContent("<main>Another route</main>")
				},
				part: "main",
			}).pipe(Effect.provide(NodeServices.layer)),
		)
		assert.ok(seen.picture.length > 0)
	}
	const diagnostics = mkdtempSync(join(tmpdir(), "look-"))
	t.after(() => rmSync(diagnostics, { recursive: true, force: true }))
	await assert.rejects(
		Effect.runPromise(
			looked(open, fixture('console.warn("still waiting")'), "phone", {
				ready,
				diagnostics,
				timeout: 300,
			}).pipe(Effect.provide(NodeServices.layer)),
		),
		/Test to here/u,
	)
	assert.match(readFileSync(join(diagnostics, "phone-failed.json"), "utf8"), /still waiting/u)
	assert.ok(readFileSync(join(diagnostics, "phone-failed.png")).length > 0)
})
