import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { Router } from "effect/ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { describe, it } from "vitest"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { GroupAfterRemoval, RemoveGroupMember } from "../src/bots/GroupCalls.ts"
import { BotGroupPage } from "../src/bots/GroupPage.ts"
import { AppRoute } from "../src/routes.ts"
import { DialogFrame } from "../src/ui/uicontext/components/Dialog.ts"
import { BEA } from "./world.ts"

// A bot taken out of a conversation: where the person goes is read from what the server answered,
// not from the roster the page had read before the change.

const MAX = `agent_${"a".repeat(32)}`
const SAM = `agent_${"b".repeat(32)}`
const GROUP = `group_${"1".repeat(24)}`
const LANE = `chat_${"1".repeat(32)}`

const standing = () => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	for (const [id, name] of [
		[MAX, "Max"],
		[SAM, "Sam"],
	] as const) {
		board.hosted.make({ id, name, emoji: "🦊", instructions: "" }, person(BEA, 2), null)
		board.hosted.made(id, { agent: `a-${name}`, vault: "v", keyDigest: name }, 3)
	}
	board.hosted.startChat({ id: LANE, bot: MAX, text: "Hello" }, person(BEA, 4))
	board.botGroups.create(
		{ id: GROUP, title: "Planning", bots: [MAX, SAM], lead: MAX, chats: [LANE] },
		person(BEA, 5),
		"k-g",
	)
	return board
}

describe("taking a bot out of a conversation", () => {
	it("goes to the chat of the bot left when the server says the group was put away", () =>
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotGroupPage, { id: GROUP }), (s) => {
					const board = standing()
					s.loaded("group", board.botGroups.view(GROUP, person(BEA, 6)))
						.loaded("bots", [])
						.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
						.expectMount(DialogFrame({}))
						.click(HtmlLocator.role("button", { name: "Take Sam out" }))
						.expectExact(RemoveGroupMember)
						.resolve(
							RemoveGroupMember,
							GroupAfterRemoval.make({
								archived: true,
								members: [{ bot: MAX, chat: LANE }],
							}),
						)
						.expectHas(Router.replace(AppRoute, AppRoute.BotChat({ params: { id: LANE } })))
						.resolve(Router.Replace, "navigated")
				}),
			),
		))

	it("stays where it is when the server says the group goes on, whatever the page had read", () =>
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotGroupPage, { id: GROUP }), (s) => {
					const board = standing()
					// the page read two members; another tab had added a third before this press
					s.loaded("group", board.botGroups.view(GROUP, person(BEA, 6)))
						.loaded("bots", [])
						.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
						.expectMount(DialogFrame({}))
						.click(HtmlLocator.role("button", { name: "Take Sam out" }))
						.resolve(
							RemoveGroupMember,
							GroupAfterRemoval.make({
								archived: false,
								members: [
									{ bot: MAX, chat: LANE },
									{ bot: `agent_${"c".repeat(32)}`, chat: null },
								],
							}),
						)
				}),
			),
		))

	it("has a button that opens Add a bot: without one a member could never be added", () =>
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotGroupPage, { id: GROUP }), (s) => {
					const board = standing()
					const spare = {
						id: `agent_${"c".repeat(32)}`,
						name: "Zed",
						emoji: "🐸",
						instructions: "",
						model: null,
						owner: BEA,
						mayWrite: true,
						state: "ready" as const,
						offered: false,
						failure: null,
						behind: false,
						createdAt: 1,
						paused: false,
						shared: false,
						people: [],
						remadeAt: null,
						purpose: "",
						draft: null,
						effort: null,
						mode: "free" as const,
						toolsOff: [],
						sites: [],
						pictures: false,
						mayManage: false,
						engine: null,
						machineFolders: [],
						backups: [],
						skills: [],
					}
					s.loaded("group", board.botGroups.view(GROUP, person(BEA, 6)))
						.loaded("bots", [spare])
						.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
						.expectMount(DialogFrame({}))
						.expect(HtmlLocator.role("button", { name: "Add a bot" }))
						.toExist()
				}),
			),
		))
})
