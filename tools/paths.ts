import { createHash, randomUUID } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { setTimeout } from "node:timers/promises"
import { parseArgs } from "node:util"
import { Api } from "@kira/board/Api"
import { NodeRuntime, NodeServices } from "@effect/platform-node"
import axe from "axe-core"
import { Console, Effect, Layer, Schema } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import { RpcClient, RpcSerialization } from "effect/rpc"
import type { Locator, Page } from "playwright-core"
import * as pages from "../apps/app/scenes/pages.ts"
import { basic, lockup, states } from "../apps/app/scenes/designs.ts"
import { node, painted, savedFile } from "../apps/app/test/designArchive.ts"
import { bea } from "../apps/app/scenes/scene.ts"
import type { Scene } from "../apps/app/scenes/scene.ts"
import { browser, isRefused, SIZES } from "./Camera.ts"
import { LAYOUTS, layouts } from "./PathLayouts.ts"
import { savedSvg } from "./PathSvg.ts"
import { gone, must, seen, settled } from "./PathWalk.ts"
import type { Path } from "./PathWalk.ts"
import { LookFailed, stagedWithDoor } from "./Stage.ts"

// The main paths of the app, walked by a real keyboard and pointer on a local stage of its own: the
// whole server, with its database and its alarm, behind the app a person opens. What only a browser
// shows is here (which dialog hears Escape, where the focus goes); what a test without one can show
// is there. On each page a path visits, an accessibility checker counts what breaks which rule.

const USAGE = `bun run paths [--grep <words>] [--update]

--grep walks the paths whose name says the words.
--update writes the accessibility counts that went down; one that went up still fails.`

const KEPT = fileURLToPath(new URL("paths-accessibility.json", import.meta.url))
const OUT = fileURLToPath(new URL("../.look/paths", import.meta.url))

/** How many elements break each rule on each page, for the pages that are not clean yet. */
const Counts = Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.Int))
type Counts = typeof Counts.Type

const BOT = `agent_${"9".repeat(32)}`
const CHAT = `chat_${"9".repeat(32)}`
/** The key of the seeded bot, made up here; the board holds only its digest. */
const BOT_KEY = `kbt_${"9".repeat(64)}`

/** So many days from today, as the board keeps a day: 20270331. */
const inDays = (days: number): number => {
	const at = new Date()
	at.setDate(at.getDate() + days)
	return at.getFullYear() * 10_000 + (at.getMonth() + 1) * 100 + at.getDate()
}

/** What the paths need beyond the scenes a look has: a doc, and a bot with a key. */
const extra: Scene = {
	path: "/doc/paths_doc",
	seed: (board) => {
		board.docs.create({ id: "paths_doc", title: "Plan" }, bea(1), "paths-doc")
		board.projects.create(
			{ id: "paths_project", title: "Bake sale", start: inDays(3), target: inDays(30) },
			bea(1),
			"paths-project",
		)
		board.milestones.create(
			{ id: "paths_milestone", project: "paths_project", name: "Dough", target: inDays(12) },
			bea(1),
			"paths-milestone",
		)
		board.hosted.make({ id: BOT, name: "Ivy", emoji: "🌿", instructions: "" }, bea(1), null)
		// not trusted: a change to what it does waits for a yes. Said before its agent is made: said after,
		// the agent service is to be told, which knows no "paths-agent", and the bot is made again with a new key
		board.bots.set(BOT, "trusted", false, bea(1))
		board.hosted.made(
			BOT,
			{
				agent: "paths-agent",
				vault: "paths-vault",
				keyDigest: createHash("sha256").update(BOT_KEY).digest("hex"),
			},
			2,
		)
		board.hosted.startChat({ id: CHAT, bot: BOT, text: "Which day?", main: true }, bea(2))
		board.hosted.attach(CHAT, "paths-session", 3)
	},
}

/** The bot calls a tool at the door with a key, as an agent does: the answer's status and words. */
const asBot = async (
	door: string,
	key: string,
	tool: string,
	given: Record<string, Schema.Json>,
) => {
	const answer = await fetch(`${door}/bot/mcp`, {
		method: "POST",
		headers: {
			authorization: `Bearer ${key}`,
			"content-type": "application/json",
			accept: "application/json, text/event-stream",
		},
		body: JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			method: "tools/call",
			params: { name: tool, arguments: given },
		}),
	})
	return { status: answer.status, text: await answer.text() }
}

/** What Settings reads of the workspace's size and its last backup, asked as the app asks it. */
const sizeOf = (app: string) =>
	RpcClient.make(Api).pipe(
		Effect.flatMap((client) => client.WorkspaceSizeGet()),
		Effect.scoped,
		Effect.provide(
			RpcClient.layerProtocolHttp({
				url: `${app}/api/rpc`,
				transformClient: HttpClient.mapRequest(HttpClientRequest.setHeader("origin", app)),
			}).pipe(Layer.provide([RpcSerialization.layerNdjson, FetchHttpClient.layer])),
		),
		Effect.runPromise,
	)

/** One line of a bot's feed, as the agent service sends it. */
const said = (seq: number, type: string, text: string) =>
	`id: ${seq}\nevent: Event\ndata: ${JSON.stringify({
		_tag: "Event",
		event: {
			seq,
			id: `evt_${seq}`,
			type,
			at: "2026-12-24T10:00:00.000Z",
			text,
			tool: null,
			toolId: null,
			kind: null,
			isError: false,
			tokens: 0,
		},
	})}\n\n`

/** A message to the channel, as the app's own call says it to the server. */
const posting = (body: string) =>
	JSON.stringify({
		_tag: "Request",
		id: "1",
		tag: "MessagePost",
		payload: {
			message: {
				id: `message_${randomUUID().replaceAll("-", "")}`,
				homeType: "channel",
				home: "look_channel",
				body,
			},
			key: randomUUID(),
		},
		headers: [],
	})

/** Writes in the channel a page has open, and sends it. */
const write = async (from: Page, said: string) => {
	await from.getByPlaceholder("Message the channel").click()
	await from.keyboard.type(said)
	await from.keyboard.press("Enter")
}

/** Sends a message from a person's page past every button of it; answers what the server said. */
const post = async (from: Page, body: string) =>
	from.evaluate(async (said) => {
		const answer = await fetch("/api/rpc", {
			method: "POST",
			headers: { "content-type": "application/ndjson" },
			body: `${said}\n`,
		})
		return answer.text()
	}, posting(body))

/** Opens an address in a page, and waits until `ready` is seen and the page is at rest. */
const opened = async (on: Page, address: string, ready: Locator) => {
	await on.goto(address, { timeout: 120_000 })
	await ready.first().waitFor({ state: "visible", timeout: 60_000 })
	await settled(on)
}

const fillOf = (layer: Locator) => layer.evaluate((node) => getComputedStyle(node).backgroundColor)

const PATHS: ReadonlyArray<Path> = [
	{
		name: "files an issue, and it is there after a reload",
		walk: async ({ page, open, checked }) => {
			await open("/issues", page.getByText("Write the announcement"))
			await checked("issues")
			await page.keyboard.press("c")
			const dialog = page.locator("[role=dialog][data-open]")
			await seen(dialog)
			await checked("new issue")
			await page.keyboard.type("Order the cake")
			await page.keyboard.press("ControlOrMeta+Enter")
			await gone(dialog)
			await page.reload()
			await seen(page.getByText("Order the cake"))
			await page.getByText("Order the cake").first().click()
			await page.waitForURL(/\/issue\//u)
			await checked("issue")
		},
	},
	{
		name: "makes a cycle, and its page says how it stands",
		walk: async ({ page, open, checked }) => {
			const make = page.getByRole("button", { name: "New cycle", exact: true })
			await open("/cycles", page.getByText("No cycles yet"))
			await checked("cycles")
			await make.click()
			await seen(page.getByRole("textbox", { name: "Name" }))
			await checked("new cycle")
			await page.keyboard.press("Enter")
			await page.waitForURL(/\/cycle\//u)
			await seen(page.getByText("0 of 0 issues done"))
			await checked("cycle")
			await seen(page.getByRole("link", { name: "Cycles", exact: true }).first())
		},
	},
	{
		name: "writes a doc, and its words are there after a reload",
		walk: async ({ page, open, checked }) => {
			await open("/doc/paths_doc", page.getByRole("textbox").last())
			await page.locator("[contenteditable=true]").last().click()
			await page.keyboard.type("We leave on Friday.")
			await page.waitForTimeout(1500)
			await page.reload()
			await seen(page.getByText("We leave on Friday."))
			await checked("doc")
		},
	},
	{
		name: "sends a message in a channel",
		walk: async ({ page, open, checked }) => {
			await open("/chat/look_channel", page.getByText("I'll take the first."))
			await page.getByPlaceholder("Message the channel").click()
			await page.keyboard.type("And I the second. Thanks @bea@example.com")
			await page.keyboard.press("Enter")
			await seen(page.getByText("And I the second."))
			await page.reload()
			await seen(page.getByText("And I the second."))
			await seen(page.locator('[title="bea@example.com"]').first())
			await checked("channel")
		},
	},
	{
		name: "two people in a channel: each sees what the other writes, and the server refuses a viewer",
		walk: async ({ page, open, openAs }) => {
			const channel = "/chat/look_channel"
			const words = "I'll take the first."
			await open(channel, page.getByText(words))
			const milo = await openAs("member", channel, (theirs) => theirs.getByText(words))
			const vera = await openAs("viewer", channel, (theirs) => theirs.getByText(words))
			// a page that loads again forgets this: what comes after came to the page as it stood
			for (const each of [page, milo, vera]) {
				await each.evaluate(() => {
					document.documentElement.dataset["stayed"] = "yes"
				})
			}
			await write(milo, "Milo is here.")
			await seen(page.getByText("Milo is here."))
			await seen(vera.getByText("Milo is here."))
			await write(page, "And so is Bea.")
			await seen(milo.getByText("And so is Bea."))
			for (const each of [page, milo, vera]) {
				must(
					await each.evaluate(() => document.documentElement.dataset["stayed"] === "yes"),
					"A page was loaded again",
				)
			}
			// the same words asked of the server itself, past every button: a member's are taken
			const taken = await post(milo, "Milo, past the page.")
			must(taken.includes('"Success"'), `A member was refused: ${taken}`)
			await seen(page.getByText("Milo, past the page."))
			const refused = await post(vera, "Vera, past the page.")
			must(
				refused.includes('"NotYours"') && refused.includes("not change it"),
				`A viewer was not refused by the server: ${refused}`,
			)
			await page.reload()
			await seen(page.getByText("Milo, past the page."))
			must(
				(await page.getByText("Vera, past the page.").count()) === 0,
				"What the viewer sent was kept",
			)
		},
	},
	{
		name: "edits a table's cell",
		walk: async ({ page, open, checked }) => {
			await open("/table/look_table", page.getByText("New York"))
			await checked("table")
			await page.getByText("New York").first().dblclick()
			await page.keyboard.press("ControlOrMeta+a")
			await page.keyboard.type("Boston")
			await page.keyboard.press("Enter")
			await page.waitForTimeout(1000)
			await page.reload()
			await seen(page.getByText("Boston"))
			must((await page.getByText("New York").count()) === 0, "The old value is still there")
		},
	},
	{
		name: "downloads a table as a sheet",
		walk: async ({ page, open }) => {
			await open("/table/look_table", page.getByText("Katherine"))
			await page.getByRole("button", { name: "More", exact: true }).click()
			const saved = page.waitForEvent("download")
			await page.getByRole("menuitem", { name: "Download as CSV" }).click()
			const file = await saved
			must(file.suggestedFilename() === "Guests.csv", "The file has another name")
			const text = readFileSync(await file.path(), "utf8")
			must(text.includes("Name,City\r\n"), "The file does not begin with its columns")
			must(text.includes("Katherine,Hampton\r\n"), "A row is missing from the file")
		},
	},
	{
		name: "downloads a list of issues as a sheet",
		walk: async ({ page, open }) => {
			await open("/issues", page.getByText("Write the announcement"))
			await page.getByRole("button", { name: "Display", exact: true }).click()
			const saved = page.waitForEvent("download")
			await page.getByRole("button", { name: "Download as CSV" }).click()
			const file = await saved
			must(file.suggestedFilename() === "Issues.csv", "The file has another name")
			const text = readFileSync(await file.path(), "utf8")
			must(text.includes("Write the announcement"), "An issue is missing from the file")
		},
	},
	{
		name: "an owner makes a member an admin, and it stands after a reload",
		walk: async ({ page, open, checked }) => {
			const role = page.getByLabel("Role of Ada")
			await open("/settings/members", role)
			// the words below are for a workspace whose members all are plain ones: Vera is one here too
			await page.getByLabel("Role of Vera").selectOption("member")
			await seen(page.getByText("Make someone an admin below", { exact: false }))
			await checked("settings: members")
			await role.selectOption("admin")
			await gone(page.getByText("Make someone an admin below", { exact: false }))
			await page.reload()
			await seen(role)
			must((await role.inputValue()) === "admin", "The role was not kept")
		},
	},
	{
		name: "downloads all docs, and the workspace, each as one zip",
		walk: async ({ page, open, checked }) => {
			const everything = page.getByRole("link", { name: "Export workspace" })
			// the size is the workspace's own answer: it is awake, and the downloads need not wait for it
			await open("/settings/backup", page.getByText("Last daily backup"))
			await checked("settings: backup")
			for (const [link, named, holds] of [
				[page.getByRole("link", { name: "Download all docs" }), /^kira-docs-.*\.zip$/u, ".md"],
				[everything, /^kira-export-.*\.zip$/u, "Issues.csv"],
			] as const) {
				const saved = page.waitForEvent("download")
				await link.click()
				const file = await saved
				must(named.test(file.suggestedFilename()), "The file has another name")
				const zip = readFileSync(await file.path())
				must(zip.includes(holds) && zip.includes("PK\u0005\u0006"), "The zip is not whole")
			}
		},
	},
	{
		name: "a primary button stays readable in dark mode while hovered",
		walk: async ({ page, open, checked }) => {
			await page.emulateMedia({ colorScheme: "dark" })
			const save = page.getByRole("button", { name: "Save draft", exact: true })
			await open("/automations/new", save)
			await checked("new automation in dark mode")
			await save.hover()
			await checked("new automation in dark mode on hover")
		},
	},
	{
		name: "answers what a bot asked at the door, and what it held is done",
		walk: async ({ page, door, open, checked }) => {
			const words = "Water the plants every Monday."
			const asked = await asBot(door, BOT_KEY, "act", {
				command: "InstructionsSet",
				input: { text: words },
			})
			must(asked.text.includes("waits for"), `The bot was not told to wait: ${asked.text}`)
			const row = page.getByRole("link", { name: /Change what it should do/u })
			await open("/inbox", row)
			await checked("inbox")
			await row.first().click()
			const approve = page.getByRole("button", { name: "Approve", exact: true })
			await approve.first().click()
			await gone(approve)
			await open(`/bots/yours/${BOT}`, page.getByText(words))
			await checked("bot")
		},
	},
	{
		name: "Settings says how kira reaches a device while it is closed",
		walk: async ({ page, open, checked }) => {
			await open(
				"/settings/notifications",
				page.getByRole("switch", { name: "When kira is closed" }),
			)
			await checked("settings: notifications")
		},
	},
	{
		name: "a design's Share opens the dialog for a public link, and Settings lists it",
		// no kind has a view for a stranger yet, so what the server would answer is given here
		walk: async ({ page, open, checked }) => {
			await page.route("**/api/links", (route) =>
				route.fulfill({
					json: {
						on: true,
						offers: ["design"],
						links: [
							{
								id: "link_1",
								item: { kind: "design", id: basic.path.slice("/design/".length) },
								title: "Home screen",
								version: null,
								madeBy: "bea@example.com",
								madeAt: 1,
								expiresAt: null,
								openedAt: 2,
							},
						],
					},
				}),
			)
			const share = page.getByRole("button", { name: "Share", exact: true })
			await open(basic.path, share)
			await share.click()
			await page.getByRole("menuitem", { name: "Anyone with the link can view…" }).click()
			await seen(page.getByRole("button", { name: "Make another link" }))
			await checked("share outside")
			await open("/settings/workspace", page.getByRole("switch", { name: "Allow public links" }))
			await checked("settings: public links")
		},
	},
	{
		name: "Settings connects GitHub by a form that GitHub is sent",
		walk: async ({ page, open, checked }) => {
			// a local stage has no public address, so what a deployment would answer is given here
			await page.route("**/api/github", (route) =>
				route.fulfill({ json: { app: null, cannot: null, byHand: false } }),
			)
			const form = { action: "https://github.com/settings/apps/new?state=word", manifest: "{}" }
			await page.route("**/api/github/begin", (route) => route.fulfill({ json: form }))
			await page.route("https://github.com/**", (route) =>
				route.fulfill({ contentType: "text/html", body: "<h1>GitHub's own page</h1>" }),
			)
			const connect = page.getByRole("button", { name: "Connect GitHub" })
			await open("/settings/github", connect)
			await checked("settings: GitHub")
			const sent = page.waitForRequest(form.action)
			await connect.click()
			must((await sent).postData() === "manifest=%7B%7D", "GitHub was not sent the app to be made")
			await seen(page.getByRole("heading", { name: "GitHub's own page" }))
		},
	},
	{
		name: "a frame is played in place, follows an edit without starting over, and Escape goes back",
		walk: async ({ page, open }) => {
			const words = page.locator("[data-plane] [data-kind=text]").first()
			await open(basic.path, words)
			await words.click()
			const picked = page.locator("[role=application][data-selected]")
			await seen(picked)
			const layer = await picked.getAttribute("data-selected")
			await page.keyboard.press("ControlOrMeta+Enter")
			const played = page
				.frameLocator("iframe[title='Playing Card']")
				.getByText("Ship the launch", { exact: true })
			await seen(played)
			// a mark on the element itself, which one drawn anew would not have
			await played.evaluate((node) => Object.assign(node, { kept: true }))
			const opacity = page.getByLabel("Opacity", { exact: true })
			await opacity.fill("50")
			await opacity.press("Enter")
			// (what the stage draws of a frame being played is under it, unseen)
			await page
				.locator("[data-plane] [data-kind=text][style*='opacity']")
				.waitFor({ state: "attached" })
			const after = await played.evaluate((node) => ({
				kept: "kept" in node,
				opacity: getComputedStyle(node).opacity,
			}))
			must(after.opacity === "0.5", `The edit was not played: opacity ${after.opacity}`)
			must(after.kept, "The frame was drawn anew by an edit")
			await played.click()
			await page.keyboard.press("Escape")
			await gone(page.locator("iframe[title='Playing Card']"))
			await seen(page.locator(`[role=application][data-selected="${layer}"]`))
		},
	},
	{
		name: "a presented button responds to the pointer and its disabled neighbor stays disabled",
		walk: async ({ page, open }) => {
			await open(states.path, page.locator("[data-plane] [data-layer]").first())
			await page.getByRole("button", { name: "Present", exact: true }).click()
			const frame = page.frameLocator("iframe[title='Invitations']")
			const invite = frame.getByRole("button", { name: "Invite a teammate" })
			const sent = frame.getByRole("button", { name: "Invitation sent" })
			await seen(invite)
			must(await sent.isDisabled(), "An invitation already sent can be sent again")
			await invite.hover()
			must((await fillOf(invite)) === "rgb(30, 64, 175)", "The button did not show its hover fill")
			await page.mouse.down()
			try {
				must(
					(await fillOf(invite)) === "rgb(23, 37, 84)",
					"The button did not show its pressed fill",
				)
			} finally {
				await page.mouse.up()
			}
			await sent.hover()
			must((await fillOf(sent)) === "rgb(100, 116, 139)", "The disabled button changed on hover")
			await page.keyboard.press("Escape")
			await gone(page.locator("iframe[title='Invitations']"))
		},
	},
	{
		name: "a control is put on a design, and typed in where the design is presented",
		walk: async ({ page, open }) => {
			const words = page.locator("[data-plane] [data-kind=text]").first()
			await open(basic.path, words)
			await words.click()
			await seen(page.locator("[role=application][data-selected]"))
			// picked twice, the tool puts one in the frame at once
			for (const _ of ["in hand", "added"]) {
				await page.getByRole("button", { name: "Add control", exact: true }).click()
				await page.getByRole("menuitem", { name: "Text field", exact: true }).click()
			}
			const control = page.locator("[data-plane] [data-kind=control]")
			await seen(control)
			await control.click()
			await page.keyboard.press("Escape")
			await page.getByRole("button", { name: "Present", exact: true }).click()
			const field = page
				.frameLocator("iframe[title='Card']")
				.getByRole("textbox", { name: "Text field" })
			await field.click()
			// a space and an arrow would step to the next frame
			await page.keyboard.type("Ann L")
			await page.keyboard.press("ArrowLeft")
			await page.keyboard.type("x")
			must((await field.inputValue()) === "Ann xL", "The keys did not go to the field")
			await page.keyboard.press("Escape")
			await gone(page.locator("iframe[title='Card']"))
		},
	},
	{
		name: "a layer is given a motion, played once on the still canvas, and moves where it is presented",
		walk: async ({ page, open }) => {
			// the paths ask for less motion, as the pictures do; this one is of what moves
			await page.emulateMedia({ reducedMotion: "no-preference" })
			const words = page.locator("[data-plane] [data-kind=text]").first()
			await open(basic.path, words)
			await words.click()
			await seen(page.locator("[role=application][data-selected]"))
			const layer = await page.locator("[role=application]").getAttribute("data-selected")
			const picked = page.locator(`[data-plane] [data-layer="${layer}"]`)
			await page.getByRole("button", { name: "Add animation", exact: true }).click()
			await page.getByRole("menuitem", { name: "Spin", exact: true }).click()
			const play = page.getByRole("button", { name: "Play", exact: true })
			await seen(play)
			const moving = () => picked.evaluate((node) => node.getAnimations().length)
			must((await moving()) === 0, "The canvas moves before it is asked to")
			await play.click()
			must((await moving()) === 1, "Play moved nothing")
			await page.waitForFunction(
				(id) =>
					document.querySelector(`[data-plane] [data-layer="${id}"]`)?.getAnimations().length === 0,
				layer,
			)
			await page.keyboard.press("Escape")
			await page.getByRole("button", { name: "Present", exact: true }).click()
			const shown = page.frameLocator("iframe[title='Card']").locator(`[data-layer="${layer}"]`)
			await seen(shown)
			must(
				(await shown.evaluate((node) => getComputedStyle(node).animationName)) === "spin" &&
					(await shown.evaluate((node) => node.getAnimations().length)) === 1,
				"It does not move where it is presented",
			)
			await page.keyboard.press("Escape")
			await gone(page.locator("iframe[title='Card']"))
		},
	},
	{
		name: "a page's file is brought into a design with its style sheet, as a frame of layers",
		walk: async ({ page, open }) => {
			await open(basic.path, page.locator("[data-plane] [data-layer]").first())
			await page.getByLabel("Import a page").setInputFiles([
				{
					name: "index.html",
					mimeType: "text/html",
					buffer: Buffer.from(
						'<title>Shop</title><link rel="stylesheet" href="css/site.css"><script>document.title = "ran"</script><div class="bar"><b>Shop</b><button class="buy">Buy</button></div>',
					),
				},
				{
					name: "site.css",
					mimeType: "text/css",
					buffer: Buffer.from(
						":root{--brand:rgb(200, 30, 60)}.bar{display:flex;gap:12px}.buy{background:var(--brand);border:0}",
					),
				},
			])
			const shop = page.locator("[data-plane] [data-name='Shop']")
			await seen(shop)
			const buy = shop.locator("[data-name='buy']")
			must((await fillOf(buy)) === "rgb(200, 30, 60)", "The style sheet's color did not come")
			must(
				(await shop
					.locator("[data-name='bar']")
					.evaluate((node) => getComputedStyle(node).display)) === "flex",
				"The bar does not lay out what is in it",
			)
		},
	},
	{
		name: "a design file saved from another app is read, and opens as a new design that says what came",
		walk: async ({ page, open }) => {
			const picks = page.getByLabel("Open file", { exact: true })
			await open("/designs", page.getByRole("button", { name: "New design" }).last())
			await picks.setInputFiles({
				name: "Shop.abc",
				mimeType: "application/octet-stream",
				buffer: Buffer.from(
					savedFile([
						node(2, 1, "FRAME", {
							name: "Checkout",
							size: { x: 320, y: 200 },
							fillPaints: painted(1, 0, 0),
						}),
					]),
				),
			})
			const dialog = page.getByRole("dialog", { name: "Open Shop.abc" })
			await seen(dialog.getByText("This opens as one new design."))
			await dialog.getByRole("button", { name: "Open", exact: true }).click()
			await page.waitForURL(/\/design\/doc_/u)
			await seen(page.locator("[data-plane] [data-kind][data-name='Checkout']"))
			await page.getByRole("button", { name: "Comments 1", exact: true }).click()
			await seen(page.getByText("Opened from Shop.abc: 1 page, 1 layer"))
		},
	},
	{
		name: "a skill is written, given to a bot, and still the bot's when its page is opened again",
		walk: async ({ page, open }) => {
			const add = page.getByRole("button", { name: "New skill" })
			await open("/bots/skills", add)
			await add.click()
			const form = page.getByRole("form", { name: "New skill" })
			await form.getByLabel("Name").fill("weekly-report")
			await form.getByLabel("When to use it").fill("When someone asks for the report")
			await form.getByLabel("Instructions").fill("Say it in five lines.")
			await form.getByRole("button", { name: "Save skill" }).click()
			await seen(page.getByRole("button", { name: "weekly-report" }))
			const given = page.getByRole("switch", { name: /weekly-report/u })
			const on = page.getByRole("switch", { name: /weekly-report/u, checked: true })
			await open(`/bots/yours/${BOT}/settings`, given)
			await given.click()
			await seen(on)
			await open(`/bots/yours/${BOT}/settings`, on)
		},
	},
	{
		name: "a bot's settings say it can run on a machine of its person's, and lead to connecting one",
		walk: async ({ page, open }) => {
			const connect = page
				.getByRole("region", { name: "Where it runs" })
				.getByRole("link", { name: "connect a machine" })
			await open(`/bots/yours/${BOT}/settings`, connect)
			await connect.click()
			await page.waitForURL(/\/code\/machines/u)
		},
	},
	{
		name: "a bot's settings say it has no folder on its person's computer until they give it one, and lead to connecting it",
		walk: async ({ page, open }) => {
			const folders = page.getByRole("region", { name: "Folders on your computer" })
			const connect = folders.getByRole("link", { name: "connect your computer" })
			await open(`/bots/yours/${BOT}/settings`, connect)
			await seen(folders.getByText("It has none until you give it one."))
			await connect.click()
			await page.waitForURL(/\/code\/machines/u)
		},
	},
	{
		name: "a shared note is written for every bot, and still there when its page is opened again",
		walk: async ({ page, open, checked }) => {
			const add = page.getByRole("button", { name: "New note" })
			await open("/bots/shared-notes", add)
			await add.click()
			const form = page.getByRole("form", { name: "New shared note" })
			await form.getByLabel("What every bot should know").fill("Answer in one line.")
			await form.getByRole("button", { name: "Save note" }).click()
			await open("/bots/shared-notes", page.getByRole("button", { name: "rules.md" }))
			await checked("shared notes")
		},
	},
	{
		name: "what every bot did is one list, and the files they saved another",
		walk: async ({ page, open, checked }) => {
			await open("/bots/activity", page.getByRole("radio", { name: "Refused" }))
			await checked("every bot's activity")
			await open("/bots/library", page.getByRole("region", { name: "Library" }))
			await checked("saved files")
		},
	},
	{
		// a triple click, which ends past the reply, offered no Quote, and Q was kept by the scroller
		name: "a bot's reply picked by a triple click is quoted by the button and by Q",
		walk: async ({ page, open }) => {
			await page.route("**/api/bots/chats/*/feed*", (route) =>
				route.fulfill({
					contentType: "text/event-stream",
					body:
						said(1, "user.message", "Which day?") +
						said(2, "agent.message", "Friday suits everyone.") +
						said(3, "session.status_idle", "end_turn"),
				}),
			)
			const reply = page.locator("[data-quotable]")
			await open(`/bots/chats/${CHAT}`, reply)
			const box = page.locator("main textarea")
			const quoted = () =>
				page.waitForFunction(
					() =>
						document.querySelector<HTMLTextAreaElement>("main textarea")?.value ===
						"> Friday suits everyone.\n\n",
				)
			const words = reply.getByText("Friday suits everyone.")
			await words.click({ clickCount: 3 })
			await page.getByRole("button", { name: "Quote", exact: true }).click()
			await quoted()
			await box.fill("")
			await words.click({ clickCount: 3 })
			await seen(page.getByRole("button", { name: "Quote", exact: true }))
			await page.keyboard.press("q")
			await quoted()
		},
	},
	{
		// SEEN (#3776): Escape did nothing in a confirmation opened over a dialog
		name: "Escape closes a confirmation, and then the dialog under it",
		walk: async ({ page, open, checked }) => {
			const add = page.getByRole("button", { name: "Add key for OpenAI" })
			await open("/settings/models", add)
			await checked("settings: AI models")
			await add.click()
			// the page behind it has a field of the same name, for pictures
			const key = page.getByRole("dialog", { name: "OpenAI key" }).getByLabel("OpenAI key")
			await seen(key)
			await checked("add a model key")
			await page.keyboard.press("Escape")
			await gone(key)
			await add.click()
			await key.fill("sk-made-up-for-this-path")
			await page.keyboard.press("Enter")
			const remove = page.getByRole("button", { name: "Remove OpenAI key" })
			await remove.click()
			const confirm = page.getByRole("dialog", { name: "Remove the OpenAI key?" })
			await seen(confirm)
			await checked("remove a model key")
			await page.keyboard.press("Escape")
			await gone(confirm)
			await seen(remove)
			await page.keyboard.press("Escape")
			await gone(remove)
		},
	},
	{
		name: "a project's target is dragged on the timeline, and one Undo puts it back",
		walk: async ({ page, open, checked }) => {
			const target = page.getByRole("slider", { name: "Target of Bake sale" })
			const day = async () => Number(await target.getAttribute("aria-valuenow"))
			await open("/projects?view=timeline", target)
			await checked("timeline")
			const before = await day()
			const aWeekLater = async () => {
				const box = await target.boundingBox()
				if (box === null) {
					throw new Error("The bar's end is not drawn")
				}
				await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
				await page.mouse.down()
				// five pixels a day
				await page.mouse.move(box.x + box.width / 2 + 35, box.y + box.height / 2, { steps: 5 })
				await page.mouse.up()
				await page.waitForTimeout(1000)
				must((await day()) === before + 7, "The target is not a week later")
			}
			await aWeekLater()
			await page.keyboard.press("ControlOrMeta+z")
			await seen(page.getByText("Undone"))
			await page.waitForTimeout(1000)
			must((await day()) === before, "Undo did not put the target back")
			await aWeekLater()
			await page.reload()
			await seen(target)
			must((await day()) === before + 7, "The target was not kept")
		},
	},
	savedSvg,
	...LAYOUTS,
	// the last: whoever walks these may only look from here on
	{
		name: "an owner makes someone else one and themself a viewer, who reads and is offered nothing to change",
		walk: async ({ page, open, checked }) => {
			const ada = page.getByLabel("Role of Ada")
			await open("/settings/members", ada)
			await ada.selectOption("owner")
			// an owner's own role may be lowered once there is another
			const mine = page.getByLabel("Role of Bea")
			await mine.selectOption("viewer")
			const make = page.getByRole("button", { name: "Make viewer" })
			await seen(make)
			await make.click()
			const line = page.getByText("You can look at this workspace, not change it.", {
				exact: false,
			})
			await gone(mine)
			await open("/issues", line)
			must(
				(await page.getByRole("button", { name: "New issue" }).count()) === 0,
				"New issue is offered",
			)
			await checked("issues, to a viewer")
			await page
				.getByRole("link", { name: /Write the announcement/u })
				.first()
				.click()
			const title = page.getByRole("textbox", { name: "Title" })
			await seen(title)
			must(!(await title.isEditable()), "The title takes words")
		},
	},
]

/** What the built server answers those who come to it without the app: Workspace.ts and KiraServer.ts, run. */
const SERVER: ReadonlyArray<{
	readonly name: string
	readonly holds: (at: { readonly app: string; readonly door: string }) => Promise<void>
}> = [
	{
		name: "server: an address of the API that is none is Not Found, never the app",
		holds: async ({ app }) => {
			const answer = await fetch(`${app}/api/no-such-thing`)
			must(answer.status === 404, `It answered ${answer.status}`)
		},
	},
	{
		name: "server: a bot's own key opens the door, a made-up one and none do not",
		holds: async ({ door }) => {
			const own = await asBot(door, BOT_KEY, "whoami", {})
			must(own.status === 200 && own.text.includes("Ivy"), `Its own: ${own.status} ${own.text}`)
			const other = await asBot(door, `kbt_${"8".repeat(64)}`, "whoami", {})
			must(other.status === 401, `A made-up one: ${other.status} ${other.text}`)
			const none = await fetch(`${door}/bot/mcp`, { method: "POST" })
			must(none.status === 401, `None: ${none.status}`)
		},
	},
	{
		name: "server: a machine with no sign-in is refused at the door",
		holds: async ({ door }) => {
			for (const path of ["/machine/line", "/machine/sessions"]) {
				const answer = await fetch(`${door}${path}`)
				must(answer.status === 401, `${path} answered ${answer.status}`)
			}
		},
	},
	{
		// the daily backup is due as the workspace wakes with someone in it, and only its alarm makes it
		name: "server: the workspace's alarm rings with no page open, and its clocks do their work",
		holds: async ({ app }) => {
			for (let tries = 0; tries < 20; tries += 1) {
				if ((await sizeOf(app)).backup !== null) {
					return
				}
				await setTimeout(500)
			}
			throw new Error("No daily backup was kept in ten seconds")
		},
	},
]

/** Counts of the elements that break each rule on the page as it is now. */
const breaks = async (page: Page): Promise<Record<string, number>> => {
	await settled(page)
	await page.evaluate(axe.source)
	const found = await page.evaluate(async () => {
		// here `axe` is the page's own, put there by the line above
		const { violations } = await axe.run(document, {
			runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
			resultTypes: ["violations"],
		})
		return violations.map(({ id, help, nodes }) => ({
			id,
			help,
			where: nodes.map((node) => `${node.target.join(" ")}  ${node.html.slice(0, 160)}`),
		}))
	})
	mkdirSync(OUT, { recursive: true })
	for (const each of found) {
		details.set(each.id, [
			...(details.get(each.id) ?? []),
			`${each.help}\n${each.where.join("\n")}`,
		])
	}
	return Object.fromEntries(found.map(({ id, where }) => [id, where.length]))
}
const details = new Map<string, ReadonlyArray<string>>()

const { values } = parseArgs({
	args: process.argv.slice(2),
	options: { grep: { type: "string" }, update: { type: "boolean" } },
})

const named = ({ name }: { readonly name: string }) =>
	name.toLowerCase().includes((values.grep ?? "").toLowerCase())

/** What the counts say beside those kept: each rule that breaks more often, and each that breaks less. */
const compared = (kept: Counts, now: Counts) => {
	const worse: Array<string> = []
	const better: Array<string> = []
	for (const [page, rules] of Object.entries(now)) {
		const before = kept[page] ?? {}
		for (const rule of new Set([...Object.keys(rules), ...Object.keys(before)])) {
			const [was, is] = [before[rule] ?? 0, rules[rule] ?? 0]
			if (is !== was) {
				;(is > was ? worse : better).push(`${page}: ${rule} ${was} -> ${is}`)
			}
		}
	}
	return { worse, better }
}

/** Hears a promise that failed with nobody waiting for it: Node would end the whole run for one. */
let strayed: (why: unknown) => void = () => {}
process.on("unhandledRejection", (why) => strayed(why))

/** Does the work, and fails it for a promise it left behind that failed: the ones after it still run. */
const alone = async (work: () => Promise<void>) => {
	const stray = Promise.withResolvers<never>()
	strayed = stray.reject
	await Promise.race([work(), stray.promise])
}

const main = Effect.gen(function* () {
	if (![...SERVER, ...PATHS].some(named)) {
		return yield* new LookFailed({ message: `No path is called that.\n${USAGE}` })
	}
	const at = yield* stagedWithDoor(
		"paths",
		[pages.issues, pages.chat, pages.table, basic, lockup, states, extra, layouts],
		{
			standin: true,
			people: ["member", "viewer", "removed"],
		},
	)
	const open = yield* browser
	const counts = new Map<string, Record<string, number>>()
	const failed: Array<string> = []
	const tried = (name: string, work: () => Promise<void>) =>
		Effect.gen(function* () {
			const began = performance.now()
			const why = yield* Effect.promise(() => work().then(() => null, String))
			const took = `${((performance.now() - began) / 1000).toFixed(1)} s`
			yield* Console.log(`${why === null ? "  ok  " : " FAIL "} ${name} (${took})`)
			if (why !== null) {
				failed.push(name)
				yield* Console.log(why)
			}
		})
	for (const { name, holds } of SERVER.filter(named)) {
		yield* tried(name, () => alone(() => holds(at)))
	}
	// a checker that finds nothing anywhere proves nothing: it is shown a page that breaks two rules first
	yield* tried("the accessibility checker finds what is wrong", async () => {
		const page = await open.newPage()
		await page.setContent(
			'<html lang="en"><title>x</title><img src="x"><p style="color:#bbb;background:#fff">Faint</p></html>',
		)
		const found = await breaks(page)
		await page.close()
		details.clear()
		must(
			found["image-alt"] === 1 && found["color-contrast"] === 1,
			`It found ${JSON.stringify(found)}`,
		)
	})
	for (const path of PATHS.filter(named)) {
		yield* tried(path.name, async () => {
			const context = await open.newContext({
				viewport: SIZES[path.size ?? "wide"],
				hasTouch: path.size === "phone",
				isMobile: path.size === "phone",
				reducedMotion: "reduce",
				locale: "en-US",
				timezoneId: "UTC",
			})
			context.setDefaultTimeout(10_000)
			const page = await context.newPage()
			const threw: Array<string> = []
			// of every page of the walk, another person's too
			context.on("weberror", (thrown) => {
				const error = thrown.error()
				threw.push(error.stack ?? error.message)
			})
			context.on("console", (line) => {
				if (isRefused(line.text())) {
					threw.push(line.text())
				}
			})
			try {
				await alone(() =>
					path.walk({
						page,
						...at,
						open: (address, ready) => opened(page, at.app + address, ready),
						openAs: async (who, address, ready) => {
							const theirs = await context.newPage()
							await opened(theirs, `${at.as[who] ?? ""}${address}`, ready(theirs))
							return theirs
						},
						checked: async (name) => {
							counts.set(name, await breaks(page))
						},
					}),
				)
				must(threw.length === 0, `The page threw:\n${threw.join("\n")}`)
			} catch (error) {
				mkdirSync(OUT, { recursive: true })
				const kept = `${OUT}/${PATHS.indexOf(path)}`
				await page.screenshot({ path: `${kept}.png` })
				writeFileSync(`${kept}.txt`, await page.locator("body").ariaSnapshot())
				throw error
			} finally {
				await context.close()
			}
		})
	}
	const kept = yield* Schema.decodeEffect(Schema.fromJsonString(Counts))(readFileSync(KEPT, "utf8"))
	const now = Object.fromEntries(counts)
	const { worse, better } = compared(kept, now)
	if (worse.length > 0) {
		failed.push("accessibility")
		yield* Console.log(`\nNew accessibility problems:\n  ${worse.join("\n  ")}`)
	}
	mkdirSync(OUT, { recursive: true })
	writeFileSync(
		`${OUT}/accessibility.txt`,
		[...details].map(([rule, where]) => `${rule}: ${where.join("\n")}`).join("\n\n"),
	)
	if (better.length > 0) {
		yield* Console.log(
			`\nFewer accessibility problems${values.update === true ? ", kept" : ": keep them so with --update"}:\n  ${better.join("\n  ")}`,
		)
	}
	if (failed.length > 0) {
		return yield* new LookFailed({ message: `${failed.length} failed: ${failed.join("; ")}` })
	}
	if (values.update === true) {
		writeFileSync(KEPT, `${JSON.stringify({ ...kept, ...now }, null, "\t")}\n`)
	}
}).pipe(Effect.scoped)

NodeRuntime.runMain(
	main.pipe(
		Effect.tapError((error) => Console.error(`failed: ${error.message}`)),
		Effect.provide(NodeServices.layer),
	),
)
