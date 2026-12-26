import type { Locator } from "playwright-core"
import { person } from "@kira/board/Values"
import { basic } from "../apps/app/scenes/designs.ts"
import { BEA, bea } from "../apps/app/scenes/scene.ts"
import type { Scene } from "../apps/app/scenes/scene.ts"
import { gone, must, seen } from "./PathWalk.ts"
import type { Path } from "./PathWalk.ts"

// Where things are drawn, measured in the browser that draws them. Each was seen wrong once, by a
// person, and a test that has no browser could only hold the words of the style that fixed it.

const ADA = "ada@example.com"
const LONG =
	"The plan for the launch of the new page, with everything that is still left to do in it"

/** What the layouts need: a doc with headings, a long name, a thread, and a notice from someone else. */
export const layouts: Scene = {
	path: "/doc/layout_doc",
	seed: (board) => {
		const ada = (minute: number) => person(ADA, bea(minute).at)
		board.people.invite(ADA, bea(1))
		board.people.join(ADA, "Ada", ada(2))
		board.docs.create(
			{ id: "layout_doc", title: LONG, text: "# One\n\n## Two\n\n### Three\n\nWords." },
			bea(3),
			"layout-doc",
		)
		board.channels.create({ id: "layout_channel", title: "plans" }, bea(3), "layout-channel")
		for (const [id, body, parent] of [
			["layout_first", "Who brings the cake?", null],
			["layout_second", "And the candles?", null],
			["layout_reply", "I do.", "layout_first"],
		] as const) {
			board.messages.post(
				{ id, homeType: "channel", home: "layout_channel", body, parent },
				bea(4),
				id,
			)
		}
		board.emoji.set("layout_first", "👍", true, bea(5))
		board.issues.file({ id: "layout_issue", title: LONG }, bea(5), "layout-issue")
		board.tables.create({ id: "layout_table", title: "Every guest" }, bea(5), "layout-table")
		board.tables.addField(
			"layout_table",
			{ id: "g", name: "Guest", kind: "text" },
			bea(5),
			"layout-g",
		)
		for (let n = 0; n < 60; n += 1) {
			board.tables.addRow(
				{ id: `layout_row_${n}`, table: "layout_table", cells: { g: `Guest ${n}` } },
				bea(5),
				`layout-row-${n}`,
			)
		}
		board.projects.create({ id: "layout_code", title: "Web", code: true }, bea(5), "layout-code")
		board.projects.edit(
			"layout_code",
			"repo",
			null,
			"https://github.com/acme/web",
			bea(5),
			"layout-repo",
		)
		board.pullRequests.seen(
			{
				repo: "acme/web",
				number: 7,
				title: `${LONG}, for everyone`,
				url: "https://github.com/acme/web/pull/7",
				state: "open",
				body: "",
				branch: "feature",
				head: "a".repeat(40),
				author: "sam-dev",
			},
			bea(5).at,
		)
		// given to Bea by someone else, which her inbox says
		board.issues.edit("layout_issue", "assignee", null, BEA, ada(6), "layout-given")
		board.messages.post(
			{
				id: "layout_mention",
				homeType: "issue",
				home: "layout_issue",
				body: `@${BEA} Check the launch date`,
			},
			ada(7),
			"layout-mention",
		)
	},
}

const boxOf = async (what: Locator) => {
	await seen(what)
	const box = await what.first().boundingBox()
	if (box === null) {
		throw new Error(`${what.toString()} is not drawn`)
	}
	return { ...box, right: box.x + box.width, bottom: box.y + box.height }
}
type Box = Awaited<ReturnType<typeof boxOf>>

const overlap = (one: Box, other: Box) =>
	one.x < other.right && other.x < one.right && one.y < other.bottom && other.y < one.bottom

const styleOf = (what: Locator, property: string) =>
	what.first().evaluate((node, name) => getComputedStyle(node).getPropertyValue(name), property)
const pixels = async (what: Locator, property: string) =>
	Number.parseFloat(await styleOf(what, property))

/** Whether no line is drawn around it: it has none, or one nobody can see. */
const ringless = async (what: Locator) =>
	(await styleOf(what, "border-top-width")) === "0px" ||
	/, 0\)$|^transparent$|\/ 0\)$/u.test(await styleOf(what, "border-top-color"))

/** How far across and down a finger may land and still press this, through its middle. */
const reachOf = async (what: Locator) => {
	await seen(what)
	await what.first().scrollIntoViewIfNeeded()
	return what.first().evaluate((node) => {
		const box = node.getBoundingClientRect()
		const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
		const pressed = (dx: number, dy: number) => {
			const hit = document.elementFromPoint(x + dx, y + dy)
			return hit !== null && (node.contains(hit) || hit.closest("label")?.contains(node) === true)
		}
		const run = (dx: number, dy: number) => {
			let far = 0
			while (far < 60 && pressed(dx * (far + 1), dy * (far + 1))) {
				far += 1
			}
			return far
		}
		return { across: run(1, 0) + run(-1, 0) + 1, down: run(0, 1) + run(0, -1) + 1 }
	})
}

export const LAYOUTS: ReadonlyArray<Path> = [
	{
		// SEEN: past twenty rows the name was cut in half, and past a page of them it was gone
		name: "a table with more rows than fit still shows its name whole",
		walk: async ({ page, open }) => {
			await open("/table/layout_table", page.getByText("Guest 0", { exact: true }))
			const name = page.getByRole("textbox", { name: "Title" })
			const [tall, line] = [(await boxOf(name)).height, await pixels(name, "line-height")]
			must(tall >= line, `The name is ${tall}px tall, and a line of it ${line}px`)
		},
	},
	{
		// SEEN: a design's header ran 17px past the edge, and approval cards past the list's
		name: "phone: no page has a control past the screen's edge",
		size: "phone",
		walk: async ({ page, open }) => {
			for (const [address, ready] of [
				["/issues", "Write the announcement"],
				["/inbox", LONG],
				["/doc/layout_doc", "Words."],
				["/chat/layout_channel", "And the candles?"],
				["/table/look_table", "Ada"],
				["/code/pulls", "for everyone"],
				[basic.path, "Home screen"],
			] as const) {
				await open(address, page.getByText(ready).filter({ visible: true }))
				const past = await page.evaluate(() => {
					const scrolls = (node: Element | null): boolean =>
						node !== null &&
						(/auto|scroll/u.test(getComputedStyle(node).overflowX) || scrolls(node.parentElement))
					return [...document.querySelectorAll("a, button, input, textarea")].flatMap((node) => {
						const { left, right } = node.getBoundingClientRect()
						return right > innerWidth + 0.5 &&
							left < innerWidth &&
							node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
							!scrolls(node.parentElement)
							? [node.getAttribute("aria-label") ?? node.textContent]
							: []
					})
				})
				must(past.length === 0, `${address} has past its edge: ${past.join(", ")}`)
			}
		},
	},
	{
		// SEEN: the name ran past the edge by its mark's width, and the whole page moved under a finger
		name: "phone: a project's page does not move sideways",
		size: "phone",
		walk: async ({ page, open }) => {
			const name = page.getByRole("textbox", { name: "Project name" })
			await open("/project/look_launch", name)
			const { x, width } = await boxOf(name)
			must(x + width <= 390, `The name ends at ${x + width}px of 390`)
		},
	},
	{
		// SEEN: a new issue's notice lay over the bar at the bottom, and a tap on Chat did nothing; the
		// notice that the app is offline lay over it too
		name: "phone: a notice sits above the bar at the bottom, and so does the offline one",
		size: "phone",
		walk: async ({ page, open }) => {
			await open("/issues", page.getByText("Write the announcement"))
			await page.getByRole("button", { name: "New issue" }).first().click()
			const dialog = page.locator("[role=dialog][data-open]")
			await seen(dialog)
			await page.keyboard.type("Buy the candles")
			await page.keyboard.press("ControlOrMeta+Enter")
			const chat = page.getByRole("link", { name: "Chat", exact: true })
			const filed = page.getByText(/^Filed KIR-\d+$/u).filter({ visible: true })
			must(!overlap(await boxOf(filed), await boxOf(chat)), "The notice lies over the bar")
			await chat.click()
			await page.waitForURL(/\/chat/u)
			await page.context().setOffline(true)
			const offline = page.getByText(/You.re offline/u)
			must(
				!overlap(await boxOf(offline), await boxOf(chat)),
				"The offline notice lies over the bar",
			)
			await page.context().setOffline(false)
		},
	},
	{
		// SEEN: the drawer stayed open over the channel just made in it, and took every tap
		name: "phone: a channel made in the drawer opens with the drawer shut",
		size: "phone",
		walk: async ({ page, open }) => {
			await open("/chat/layout_channel", page.getByText("And the candles?"))
			await page.getByRole("button", { name: "Show chat" }).click()
			await page.getByRole("button", { name: "New channel" }).first().click()
			await page.keyboard.type("cakes")
			await page.keyboard.press("Enter")
			await gone(page.getByText("And the candles?"))
			await page.getByPlaceholder("Message the channel").click({ timeout: 5000 })
			await page.keyboard.type("First")
			const wrote = await page.getByPlaceholder("Message the channel").inputValue()
			must(wrote === "First", `The composer holds "${wrote}"`)
		},
	},
	{
		// SEEN (KIR-226): rows, fields and round buttons a finger missed
		name: "phone: a finger has 44px for a row, a field, a round button and a fold",
		size: "phone",
		walk: async ({ page, open }) => {
			const small: Array<string> = []
			const wants = async (name: string, what: Locator, across = 44) => {
				const reach = await reachOf(what)
				if (reach.across < across || reach.down < 44) {
					small.push(`${name} ${reach.across}x${reach.down}`)
				}
			}
			await open("/issues", page.getByText("Write the announcement"))
			await wants("an issue's row", page.getByRole("link", { name: /Write the announcement/u }))
			await wants("Filter", page.getByRole("button", { name: "Filter", exact: true }))
			await wants("Display", page.getByRole("button", { name: "Display", exact: true }))
			await open("/chat/layout_channel", page.getByText("And the candles?"))
			await wants("the composer", page.getByPlaceholder("Message the channel"))
			await wants("a thread's line", page.getByRole("button", { name: /1 reply/u }))
			await open("/bots/yours", page.getByRole("link", { name: /^Ivy/u }).filter({ visible: true }))
			await page.getByRole("button", { name: "New bot" }).filter({ visible: true }).click()
			const dialog = page.locator("[role=dialog][data-open]")
			await wants("a new bot's name", dialog.getByRole("textbox").first())
			await wants("its switch", dialog.getByRole("switch"))
			await wants("Cancel", dialog.getByRole("button", { name: "Cancel" }))
			// a fold's line has its height from base.css, wherever one is
			const folds = page.locator("summary").filter({ visible: true })
			await open("/settings/mcp", folds.first())
			for (const fold of await folds.all()) {
				await wants(`the fold ${await fold.innerText()}`, fold)
			}
			must(small.length === 0, `Too small: ${small.join(", ")}`)
		},
	},
	{
		// SEEN: the row's faded time lay over its tools and took their clicks. A click here is made at the
		// point on the screen, and fails when something else is there
		name: "an inbox row's Done is pressed where the time was, and leaves the words where they are",
		walk: async ({ page, open }) => {
			const row = page.getByRole("listitem").filter({ hasText: LONG })
			await open("/inbox", row)
			await seen(page.getByRole("link", { name: /Check the launch date/u }))
			const words = row.getByText(LONG)
			const before = await boxOf(words)
			await row.hover()
			const done = row.getByRole("button", { name: /^Done/u })
			const after = await boxOf(words)
			must(before.width === after.width, `The title went from ${before.width} to ${after.width}`)
			must(before.height > 30, `The title is one line of ${before.height}px, cut`)
			await done.click({ timeout: 5000 })
			await gone(row)
		},
	},
	{
		// SEEN: a bar of actions floated over the message above it; and a popup opened from it took no
		// click once the pointer had left the message
		name: "a message's bar stays at its own message, and a popup of it can be pressed",
		walk: async ({ page, open }) => {
			await open("/chat/layout_channel", page.getByText("And the candles?"))
			const second = page.locator("#message-layout_second, [id$=layout_second]").first()
			const bar = second.getByRole("toolbar", { name: "Message actions" })
			// unseen, it takes no pointer: it does not hover its message in place of the one under it
			must((await styleOf(bar, "pointer-events")) === "none", "The unseen bar takes the pointer")
			await second.hover()
			const [message, actions] = [await boxOf(second), await boxOf(bar)]
			must(actions.y >= message.y - 0.5, `The bar is ${message.y - actions.y}px above its message`)
			await bar.getByRole("button", { name: "Add a reaction" }).click()
			const plus = bar.getByRole("button", { name: "+1" })
			await seen(plus)
			await page.mouse.move(5, 5)
			await plus.click({ timeout: 5000 })
			await seen(second.getByRole("button", { name: /👍/u }))
		},
	},
	{
		// SEEN: a body's heading was larger than the title above it; a reply line larger than its message
		name: "a doc's title is its largest text, and a reply line is no larger than its message",
		walk: async ({ page, open }) => {
			await open("/doc/layout_doc", page.getByText("Words."))
			const sizes = [
				await pixels(page.getByRole("textbox", { name: "Title" }), "font-size"),
				await pixels(page.getByRole("heading", { name: "One", exact: true }), "font-size"),
				await pixels(page.getByRole("heading", { name: "Two", exact: true }), "font-size"),
				await pixels(page.getByRole("heading", { name: "Three", exact: true }), "font-size"),
				await pixels(page.getByText("Words."), "font-size"),
			]
			must(
				sizes.every((size, n) => n === 0 || size < (sizes[n - 1] ?? 0)),
				`Title, headings and words are ${sizes.join(", ")}`,
			)
			await open("/chat/layout_channel", page.getByText("And the candles?"))
			const line = await pixels(page.getByRole("button", { name: /1 reply/u }), "font-size")
			const words = await pixels(page.getByText("And the candles?"), "font-size")
			must(line <= words, `The reply line is ${line}px beside words of ${words}px`)
		},
	},
	{
		// SEEN: star, follow and copy wore a ring at rest and More did not, and More was 24px beside 28
		name: "the round buttons of a record's bar are one size, with no ring at rest",
		walk: async ({ page, open }) => {
			for (const address of [
				"/issue/KIR-1",
				"/project/look_launch",
				"/doc/layout_doc",
				"/table/look_table",
				"/chat/layout_channel",
			]) {
				const more = page.getByRole("main").getByRole("button", { name: /^More/u })
				await open(address, more)
				const star = page.getByRole("main").getByRole("button", { name: /^(Star|Pinned|Copy)/u })
				for (const button of [more, star]) {
					const { width, height } = await boxOf(button)
					must(width === 28 && height === 28, `${address}: a button of ${width}x${height}`)
					must(await ringless(button), `${address}: a button with a ring`)
				}
			}
		},
	},
	{
		// SEEN: Chat's search was an outlined box among quiet rows
		name: "Chat's search is a quiet row until the caret is in it",
		walk: async ({ page, open }) => {
			const search = page.getByRole("searchbox", { name: "Search messages" })
			await open("/chat/layout_channel", search)
			must(await ringless(search), "It has a ring at rest")
			await search.click()
			// it fades in
			await page.waitForTimeout(500)
			must(!(await ringless(search)), "It has no ring with the caret in it")
		},
	},
	{
		name: "a pull request is read, approved and merged on its own page",
		walk: async ({ page, open, checked }) => {
			// the stage has no code host: what kira's server would say of it, said here
			const head = "a".repeat(40)
			const now = {
				repo: "acme/web",
				number: 7,
				stands: "open",
				into: "main",
				head,
				checks: "passing",
			}
			const file = {
				path: "src/login.ts",
				kind: "changed",
				lines: { added: 1, removed: 1 },
				mark: "m",
			}
			await page.route("**/api/github", (route) =>
				route.fulfill({ json: { app: null, cannot: null, you: "bea-dev", byHand: true } }),
			)
			const pull = "**/api/pulls/acme/web/7"
			await page.route(pull, (route) =>
				route.fulfill({ json: { now, body: "What it is for.", work: { files: [file], more: 0 } } }),
			)
			await page.route(`${pull}/now`, (route) => route.fulfill({ json: now }))
			await page.route(`${pull}/file?*`, (route) =>
				route.fulfill({ json: { _tag: "Shown", before: "one\n", after: "two\n" } }),
			)
			await page.route(`${pull}/{review,merge}`, (route) => route.fulfill({ status: 204 }))

			await open("/code/pulls", page.getByText("for everyone"))
			await page.getByRole("link", { name: /for everyone$/u }).click()
			await page.waitForURL(/\/code\/pull\/acme\/web\/7$/u)
			await seen(page.getByText("What it is for."))
			await page.getByRole("button", { name: /src\/login\.ts/u }).click()
			await seen(page.getByText("two", { exact: true }))
			await checked("code: a pull request")
			await page.getByRole("button", { name: "Approve", exact: true }).click()
			await seen(page.getByText("You approved it on GitHub."))
			await page.getByRole("button", { name: "Merge", exact: true }).click()
			const merged = page.waitForRequest(/\/api\/pulls\/acme\/web\/7\/merge$/u)
			await page
				.getByRole("dialog", { name: /^Merge pull request/u })
				.getByRole("button", { name: "Merge", exact: true })
				.click()
			must((await merged).postData()?.includes(head) === true, "It merged another commit")
		},
	},
	{
		name: "a pull request on the page of them all starts a session on it",
		walk: async ({ page, open, checked }) => {
			await open("/code/pulls", page.getByText("for everyone"))
			await checked("code: pull requests")
			await page.getByRole("radio", { name: "Failing checks" }).click()
			await gone(page.getByText("for everyone"))
			await page.getByRole("radio", { name: "All open" }).click()
			await page.getByRole("link", { name: "Work on this, #7" }).click()
			await page.waitForURL(/\/code\/project\/layout_code\?pull=7$/u)
			await seen(page.getByRole("main").getByText("#7", { exact: true }))
		},
	},
]
