import { BotFile, BotFileLooked } from "@kira/board/BotFile"
import type { BotsBrought, FileBot, FileWatch } from "@kira/board/BotFile"
import { eventWords } from "@kira/board/BotWatches"
import { cautionsIn } from "@kira/board/SkillImport"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Command, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Asked, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import { plural } from "../Plural.ts"
import { AppRoute } from "../routes.ts"
import { capitalized, cronWords } from "../ScheduleWords.ts"
import { Button, buttonStyle } from "../ui/uicontext/components/Button.ts"
import { Dialog, DialogBody } from "../ui/uicontext/components/Dialog.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx, visuallyHidden } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { answersWords } from "./GroupSettings.ts"
import { BringBots, LookAtBotFile } from "./BringCalls.ts"
import { BotFace } from "./Face.ts"
import { part } from "./parts.ts"
import { everyWords } from "./Watches.ts"

// Bots brought in from a file. A file is words from outside, whoever handed it over: all of it is
// shown before anything is made, and what is made starts careful, with nothing running.

const styles = stylex.create({
	section: { marginBlockStart: 24 },
	title: { margin: 0, marginBlockEnd: 8, fontSize: font.base, fontWeight: 600 },
	pick: {
		cursor: "pointer",
		outline: { default: "none", ":focus-within": `2px solid ${color.focusRing}` },
		outlineOffset: -1,
	},
	review: { display: "flex", flexDirection: "column", gap: space.lg },
	bot: { display: "flex", flexDirection: "column", gap: space.sm },
	name: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		margin: 0,
		fontSize: font.base,
		fontWeight: 600,
	},
	words: { margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere", color: color.fg },
	list: { margin: 0, paddingInlineStart: space.lg },
	line: { margin: 0 },
})

const BringMessage = UiSchema.TaggedEnum({
	Picked: { file: Schema.instanceOf(File) },
	Looked: { file: BotFile, looked: BotFileLooked },
	Closed: {},
	Confirmed: {},
	Brought: { bot: Schema.String, group: Schema.NullOr(Schema.String) },
	Failed: { reason: Schema.String },
})

/** What starts a watch, in words. */
const startsOn = (watch: FileWatch): string => {
	switch (watch.kind) {
		case "phrase":
			return `When a message says "${watch.phrase}"`
		case "event": {
			const words = eventWords(watch.event)
			const holding = watch.filters.length === 0 ? "" : ` (${watch.filters.join(", ")})`
			return `When ${words.charAt(0).toLowerCase()}${words.slice(1)}${holding}`
		}
		case "hook":
			return "When a webhook is delivered, to an address you make"
		case "page":
			return `When ${watch.page.pick === undefined ? "" : `a line that says "${watch.page.pick}" on `}${watch.page.url} changes, read ${everyWords(watch.page.every)}`
	}
}

/** What in a bot's words a person should look at first. */
const cautionsOf = (bot: FileBot): ReadonlyArray<string> => [
	...new Set(
		[
			bot.name,
			bot.purpose,
			bot.instructions,
			...[...bot.tasks, ...bot.watches].map(({ prompt }) => prompt),
			...bot.watches.map(startsOn),
		]
			.flatMap(cautionsIn)
			.map((what) => `what ${bot.name} is told ${what}`),
	),
]

const STANDS: Record<BotFileLooked["skills"][number]["stands"], string> = {
	here: "saved here already, and given to the bots that have it",
	draft: "comes as a draft on Skills: read and save it there, then give it to a bot",
	waiting: "not brought in: a draft of yours has its name",
}

/** A button that reads a file of bots, and the review it opens. */
export const Bring = Html.component({
	name: "BotsBring",
	model: Schema.Struct({
		asked: Asked,
		/** the file read, and what bringing it in would do; null while none is open */
		opened: Schema.NullOr(Schema.Struct({ file: BotFile, looked: BotFileLooked })),
	}),
	message: BringMessage,
	restore: false,
}).make({
	init: () => ({ asked: IDLE, opened: null }),
	update: ($, message) =>
		BringMessage.match(message, {
			Picked: ({ file }) =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							LookAtBotFile.make({ file }).pipe(
								Command.match({
									onSuccess: (read: { file: BotFile; looked: BotFileLooked }) =>
										BringMessage.Looked(read),
									onFailure: (reason: string) => BringMessage.Failed({ reason }),
								}),
							),
						),
			Looked: ({ file, looked }) => $.evolve({ asked: IDLE, opened: { file, looked } }),
			Closed: () => (isBusy($.model.asked) ? $.model : $.evolve({ asked: IDLE, opened: null })),
			Confirmed: () => {
				const { asked, opened } = $.model
				return opened === null || isBusy(asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							BringBots.make({ file: opened.file, time: opened.looked.times + 1 }).pipe(
								Command.match({
									onSuccess: ({ bots, group }: BotsBrought) =>
										BringMessage.Brought({ bot: bots[0] ?? "", group }),
									onFailure: (reason: string) => BringMessage.Failed({ reason }),
								}),
							),
						)
			},
			Brought: ({ bot, group }) =>
				$.evolve({ asked: IDLE, opened: null }).run(
					Router.push(
						AppRoute,
						group === null
							? AppRoute.HostedBot({ params: { id: bot } })
							: AppRoute.BotGroup({ params: { id: group } }),
					).pipe(Command.asNoop),
				),
			Failed: ({ reason }) => $.evolve({ asked: ended(reason) }),
		}),
	view: (h, { asked, opened }) => {
		const busy = isBusy(asked)
		const failed = failureOf(asked)
		const bot = (each: FileBot, index: number) =>
			h.section
				.key(String(index))
				.attrs({ "aria-label": each.name, ...sx(styles.bot) })
				.children(
					h.h3
						.attrs(sx(styles.name))
						.children(
							BotFace(h, { bot: { id: `file-${index}`, emoji: each.look }, size: "sm" }),
							each.name,
						),
					each.purpose !== "" && h.p.attrs(sx(part.hint, styles.line)).children(each.purpose),
					h.p
						.attrs(sx(styles.words))
						.children(each.instructions === "" ? "It is told nothing." : each.instructions),
					each.skills.length > 0 &&
						h.p.attrs(sx(part.hint, styles.line)).children(`Skills: ${each.skills.join(", ")}`),
					each.tasks.length + each.watches.length > 0 &&
						h.ul
							.attrs({ "aria-label": `What ${each.name} does on its own`, ...sx(styles.list) })
							.children(
								each.tasks.map((task, at) =>
									h.li
										.key(`task:${at}`)
										.children(
											`${capitalized(cronWords(task.cron))}${task.through === undefined ? "" : `, until ${task.through}`}${task.catchUp === true ? ", and late when that time was missed" : ""}: ${task.prompt}`,
										),
								),
								each.watches.map((watch, at) =>
									h.li
										.key(`watch:${at}`)
										.children(
											`${startsOn(watch)}: ${watch.prompt} · ${watch.runsIn === "chat" ? "in chats of its own" : "in your conversation"}`,
										),
								),
							),
					each.apps.length > 0 &&
						h.p
							.attrs(sx(part.hint, styles.line))
							.children(
								`It was connected to ${each.apps.join(", ")}: connect it again on its page.`,
							),
				)
		const review = ({ file, looked }: { file: BotFile; looked: BotFileLooked }) => {
			const cautions = [
				...file.bots.flatMap(cautionsOf),
				...cautionsIn(`${file.group?.title ?? ""}\n${file.group?.instructions ?? ""}`).map(
					(what) => `what the group is told ${what}`,
				),
				...file.skills.flatMap(({ name, when, text }) =>
					[...new Set([when, text].flatMap(cautionsIn))].map((what) => `the skill ${name} ${what}`),
				),
			]
			return h.div.attrs(sx(styles.review)).children(
				InlineNotice(h, {
					tone: "warning",
					text: "These words come from outside. The bots will be yours and do as they are told here: read it all first.",
				}),
				looked.times > 0 &&
					InlineNotice(h, {
						tone: "warning",
						text: `You brought this same file in ${looked.times === 1 ? "before" : `${looked.times} times before`}. Bringing it in again makes these bots once more.`,
					}),
				cautions.length > 0 &&
					InlineNotice(h, {
						tone: "danger",
						text: `Look at these first: ${cautions.join("; ")}.`,
					}),
				file.group !== undefined &&
					h.p
						.attrs(sx(styles.words))
						.children(
							`A group, "${file.group.title}", led by ${file.bots[file.group.lead]?.name ?? "its first bot"}. When a message names no bot: ${answersWords(file.group.answers, file.bots[file.group.lead]?.name)}.${file.group.instructions === "" ? "" : `\n\nEvery bot in it is told: ${file.group.instructions}`}`,
						),
				file.bots.map(bot),
				file.skills.length > 0 &&
					h.section.attrs({ "aria-label": "Skills", ...sx(styles.bot) }).children(
						h.h3.attrs(sx(styles.name)).children("Skills"),
						file.skills.map((skill) => {
							const stands = looked.skills.find(({ name }) => name === skill.name)?.stands
							return h.details
								.key(skill.name)
								.children(
									h.summary.children(
										`${skill.name}${stands === undefined ? "" : `: ${STANDS[stands]}`}`,
									),
									h.p.attrs(sx(styles.words)).children(`${skill.when}\n\n${skill.text}`),
								)
						}),
					),
				looked.left.length > 0 &&
					h.section
						.attrs({ "aria-label": "Left out", ...sx(styles.bot) })
						.children(
							h.h3.attrs(sx(styles.name)).children("Left out"),
							h.ul
								.attrs(sx(styles.list))
								.children(looked.left.map((line) => h.li.key(line).children(line))),
						),
				h.p
					.attrs(sx(part.hint, styles.line))
					.children(
						"They start careful: until you change it on a bot's page, it only reads and posts messages, has no web, browser or computer, and is connected to nothing. Every task and watch is off until you turn it on, and a task runs only once its bot may change things.",
					),
				failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
			)
		}
		return h.section.attrs({ "aria-label": "From a file", ...sx(styles.section) }).children(
			h.h2.attrs(sx(styles.title)).children("From a file"),
			h.p
				.attrs(sx(part.hint))
				.children(
					"A bot, or a group of them, saved as a file in another workspace. You read all of it before anything is made.",
				),
			h.label.attrs(sx(...buttonStyle({ size: "sm" }), styles.pick)).children(
				h.input
					.attrs({
						type: "file",
						accept: ".json",
						disabled: busy ? "" : undefined,
						"aria-label": "Bring in a file",
						...sx(visuallyHidden),
					})
					// the same file picked again is a pick too
					.value("")
					.on("change", ({ files }) =>
						files[0] ? BringMessage.Picked({ file: files[0] }) : undefined,
					),
				h.span
					.attrs({ "aria-hidden": "true" })
					.children(busy && opened === null ? "Reading…" : "Bring in a file"),
			),
			opened === null && failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
			Dialog(h, {
				key: "bring-bots",
				open: opened !== null,
				onOpenChange: () => BringMessage.Closed(),
				title:
					opened === null ? "Bring in bots" : `Bring in ${plural(opened.file.bots.length, "bot")}?`,
				children: DialogBody(h, opened === null ? [] : [review(opened)]),
				footer: [
					Button(h, { size: "sm", emphasis: "ghost" })
						.key("cancel")
						.disabled(busy)
						.on("click", BringMessage.Closed())
						.children("Cancel"),
					Button(h, { size: "sm", tone: "primary" })
						.key("bring")
						.disabled(busy)
						.on("click", BringMessage.Confirmed())
						.children(
							busy
								? "Bringing in…"
								: (opened?.looked.times ?? 0) > 0
									? "Bring in once more"
									: "Bring in",
						),
				],
			}),
		)
	},
})
