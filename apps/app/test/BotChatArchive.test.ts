import { makeBoard } from "@kira/board/Board"
import { Refused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { Command, Component, Router } from "effect/ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator, Scene } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { BotChatPage, CONVERSATION_NOTE } from "../src/bots/ChatPage.ts"
import { Composer } from "../src/ui/uicontext/components/Composer.ts"
import { Menu } from "../src/ui/uicontext/components/Menu.ts"
import { DialogFrame } from "../src/ui/uicontext/components/Dialog.ts"
import { FollowLink } from "../src/ui/uicontext/components/app/FollowLink.ts"
import { MoveDraft } from "../src/ui/uicontext/components/KeptDraft.ts"
import { EditBotChat } from "../src/Kira.ts"
import { AppRoute } from "../src/routes.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { BEA } from "./world.ts"

// A chat's own page names it and puts it away: its title is typed straight into its header, as a
// record's is into its page, and archiving asks first, saying what it means, then leaves the
// person on its bot's page.

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`
const ME = { email: BEA, name: "Bea", prefix: "KIR" }

const asked = Command.match({ onSuccess: () => "settled", onFailure: () => "failed" })
const title = HtmlLocator.role("textbox", { name: "Title" })
const button = (name: string) => HtmlLocator.role("button", { name })
const question = HtmlLocator.role("dialog", { name: "Archive this chat?" })

/** Bea's chat with Max, as the board reads it: archived or not. */
const made = (archived: boolean, main = false) => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
	board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
	board.hosted.startChat(
		{ id: CHAT, bot: MAX, text: "What is stuck?", ...(main ? { main: true } : {}) },
		person(BEA, 5),
	)
	if (archived) {
		board.editChat(CHAT, "archived", false, true, person(BEA, 6), "a1")
	}
	return { chat: board.hosted.ownChat(CHAT, person(BEA, 7)), bots: board.hosted.of(BEA) }
}

/** What was half written in the chat goes to its bot's page. */
const moved = MoveDraft.make({
	from: `${BEA}:bot-chat:${CHAT}`,
	to: `${BEA}:new-chat:${MAX}`,
}).pipe(Command.as("moved"))

const pick = (value: string) => ({ _tag: "RequestedPick", value }) as const

const page = (archived: boolean, main = false) => {
	const { chat, bots } = made(archived, main)
	return Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) =>
		s
			.loaded("pins", [])
			.loaded("thinking", false)
			.loaded("chat", chat)
			.loaded("costs", [])
			.loaded("bots", bots)
			.loaded("shared", [])
			.loaded("approvals", [])
			.loaded("me", ME),
	)
}

const play = (
	archived: boolean,
	work: (s: Effect.Success<ReturnType<typeof page>>) => void,
	main = false,
) => Effect.runSync(Effect.scoped(Effect.map(page(archived, main), work)))

describe("a chat renamed from its page", () => {
	it("sends the name typed once it is left, trimmed, with the name it had", () => {
		const { chat } = made(false)
		play(false, (s) => {
			s.expect(title)
				.toHaveValue("What is stuck?")
				.type(title, "  Stuck work ")
				.change(title, "  Stuck work ")
				.expectExact(
					EditBotChat.make({
						id: CHAT,
						field: "title",
						was: "What is stuck?",
						to: "Stuck work",
					}).pipe(asked),
				)
				.resolve(EditBotChat, { ...chat, title: "Stuck work" })
		})
	})

	it("asks nothing when the name is left as it was or emptied, and says why a rename failed", () => {
		play(false, (s) => {
			s.type(title, "What is stuck?")
				.change(title, "What is stuck?")
				.expectNone()
				.type(title, "   ")
				.change(title, "   ")
				.expectNone()
				// emptied, it reads its name again
				.expect(title)
				.toHaveValue("What is stuck?")
				.type(title, "Stuck work")
				.change(title, "Stuck work")
				.fail(EditBotChat, new Refused({ tag: "Changed", message: "It was renamed meanwhile." }))
				.expect(Locator.text("It was renamed meanwhile."))
				.toExist()
		})
	})
})

describe("the menu of a person's conversation with their bot", () => {
	it("leads to the earlier conversations on the bot's page", () => {
		play(
			false,
			(s) => {
				s.childEmit(Menu, "chat-more", pick("earlier"))
					.expectExact(FollowLink.make({ href: `/bots/yours/${MAX}#earlier` }).pipe(Command.asNoop))
					.resolve(FollowLink, "navigated")
			},
			true,
		)
	})
})

describe("a chat archived from its page", () => {
	it("asks first, saying it leaves the lists and what the bot did stays; a cancel asks nothing", () => {
		play(false, (s) => {
			s.expect(question)
				.toBeAbsent()
				.childEmit(Menu, "chat-more", pick("archive"))
				.expectMount(DialogFrame({}))
				.expect(question)
				.toHaveText(/It leaves your lists/u)
				.expect(question)
				.toHaveText(/What the bot did in kira stays/u)
				.click(Locator.inside(question, button("Cancel")))
				.expectNone()
				.expect(question)
				.toBeAbsent()
		})
	})

	it("says that it stops the work in hand, only while there is some", () => {
		for (const main of [false, true]) {
			const asks = main
				? HtmlLocator.role("dialog", { name: "Start this conversation afresh?" })
				: question
			const { chat } = made(false, main)
			play(
				false,
				(s) => {
					s.childEmit(Menu, "chat-more", pick("archive"))
						.expectMount(DialogFrame({}))
						.expect(asks)
						.toHaveText(/^(?!.*this stops it)/su)
						.loaded("chat", chat && { ...chat, standing: "working" })
						.expect(asks)
						.toHaveText(/It is working now: this stops it\./u)
				},
				main,
			)
		}
	})

	it("archived, leaves the person on its bot's page", () => {
		const { chat } = made(false)
		play(false, (s) => {
			s.childEmit(Menu, "chat-more", pick("archive"))
				.expectMount(DialogFrame({}))
				.click(Locator.inside(question, button("Archive")))
				.expectExact(
					EditBotChat.make({ id: CHAT, field: "archived", was: false, to: true }).pipe(asked),
				)
				.resolve(EditBotChat, { ...chat, archived: true })
				.expectExact(moved)
				.resolve(MoveDraft, Component.noop)
				.expectExact(
					Router.push(AppRoute, AppRoute.HostedBot({ params: { id: MAX } })).pipe(
						Command.as("there"),
					),
				)
				.resolve(Router.Push, "navigated")
		})
	})

	it("says why it could not be archived, and stays", () => {
		play(false, (s) => {
			s.childEmit(Menu, "chat-more", pick("archive"))
				.expectMount(DialogFrame({}))
				.click(Locator.inside(question, button("Archive")))
				.expectExact(
					EditBotChat.make({ id: CHAT, field: "archived", was: false, to: true }).pipe(asked),
				)
				.fail(EditBotChat, new Refused({ tag: "Unavailable", message: "Not now." }))
				.expect(question)
				.toBeAbsent()
				.expect(Locator.text("Not now."))
				.toExist()
		})
	})

	// SEEN with a long job asked of an archived chat: kira stops what goes on in one, and said nothing
	it("takes no words while it is archived, and says to restore it first", () => {
		const { chat } = made(true)
		play(true, (s) => {
			const told = Locator.text("This conversation is archived. Restore it to write in it.")
			// a scene draws nothing of a child, so the box is counted
			const boxes = () => Scene.children(s.view, Composer).length
			s.expect(told).toExist()
			assert.strictEqual(boxes(), 0)
			s.loaded("chat", { ...chat, archived: false })
				.expect(told)
				.toBeAbsent()
			assert.strictEqual(boxes(), 1)
		})
	})

	it("opened again, it says it is archived, keeps its name as it was, and can be restored", () => {
		const { chat } = made(true)
		play(true, (s) => {
			s.expect(Locator.text("Archived"))
				.toExist()
				.expect(title)
				.toHaveAttribute("readonly", "")
				.click(button("Restore"))
				.expectExact(
					EditBotChat.make({ id: CHAT, field: "archived", was: true, to: false }).pipe(asked),
				)
				.resolve(EditBotChat, { ...chat, archived: false })
		})
	})
})

describe("a bot's one conversation, from its page", () => {
	const reset = HtmlLocator.role("dialog", { name: "Start this conversation afresh?" })

	it("has no title of its own and no Archive: it says what the service does, and offers Reset", () => {
		play(
			false,
			(s) => {
				s.expect(title)
					.toBeAbsent()
					.expect(Locator.text("Your conversation"))
					.toExist()
					.expect(Locator.text(CONVERSATION_NOTE))
					.toExist()
					.childEmit(Menu, "chat-more", pick("settings"))
					.expectExact(
						FollowLink.make({ href: `/bots/yours/${MAX}/settings` }).pipe(Command.asNoop),
					)
					.resolve(FollowLink, "navigated")
			},
			true,
		)
	})

	it("asks first, saying what stays and what does not, then clears its mark and leaves the person on the bot's page", () => {
		const { chat } = made(false, true)
		play(
			false,
			(s) => {
				s.childEmit(Menu, "chat-more", pick("archive"))
					.expectMount(DialogFrame({}))
					.expect(reset)
					.toHaveText(
						/keeps its memory, its kept files, its automations and watches, and the files it saved/u,
					)
					.expect(reset)
					.toHaveText(/working files stay readable under Earlier conversations/u)
					.click(Locator.inside(reset, button("Cancel")))
					.expectNone()
					.childEmit(Menu, "chat-more", pick("archive"))
					.expectMount(DialogFrame({}))
					.click(Locator.inside(reset, button("Reset")))
					.expectExact(
						EditBotChat.make({ id: CHAT, field: "main", was: true, to: false }).pipe(asked),
					)
					.resolve(EditBotChat, { ...chat, main: false })
					.expectExact(moved)
					.resolve(MoveDraft, Component.noop)
					.expectExact(
						Router.push(AppRoute, AppRoute.HostedBot({ params: { id: MAX } })).pipe(
							Command.as("there"),
						),
					)
					.resolve(Router.Push, "navigated")
			},
			true,
		)
	})

	it("is only the conversation's: an earlier chat keeps its title and its Archive", () => {
		play(false, (s) => {
			s.expect(title).toExist()
		})
	})
})
