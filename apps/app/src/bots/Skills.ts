import { lookingOf, lookingSource } from "../Looking.ts"
import { A_BOT_MOST, SKILL_TEXT_MOST, SKILL_WHEN_MOST, skillWrong } from "@kira/board/Skills"
import type { Skill, SkillLine } from "@kira/board/Skills"
import type { SkillImportAsked } from "@kira/board/SkillImport"
import { SkillsImported } from "@kira/board/SkillImport"
import type { Change, ChangeOffered } from "@kira/board/Values"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Command, Component, Router, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import {
	actorName,
	actorsOf,
	ArchiveSkill,
	BotNames,
	Bots,
	GetMe,
	GiveSkills,
	HostedBots,
	ImportSkills,
	MakeSkill,
	People,
	SaveSkill,
	settledAs,
	SkillFileOf,
	SkillOf,
	SkillsOf,
	UndoChange,
} from "../Kira.ts"
import { AppRoute } from "../routes.ts"
import { bytesWords } from "../SizeWords.ts"
import { part as settings, row } from "../settings/parts.ts"
import { Page, PageColumn } from "../ui/uicontext/components/AppFrame.ts"
import { Button, buttonStyle } from "../ui/uicontext/components/Button.ts"
import { EmptyState } from "../ui/uicontext/components/EmptyState.ts"
import { FormField, Input, Textarea } from "../ui/uicontext/components/FormControls.ts"
import { InlineDiff } from "../ui/uicontext/components/Diff.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { Switch } from "../ui/uicontext/components/Switch.ts"
import { sx, visuallyHidden } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import {
	KEPT,
	leaveAsked,
	Leaving,
	STAYING,
	submitRow,
	typedWords,
	unsavedGuard,
	unsavedKey,
	unsavedOf,
	UnsavedText,
} from "../UnsavedText.ts"
import { ChangedUnder } from "./ChangedUnder.ts"
import { notRead, part } from "./parts.ts"
import { stillOpen } from "../StillOpen.ts"

// Skills: how a job is done, written once and given to any bot. The page lists them, drafts first;
// one opened is read whole, changed, put away, and each of its changes undone. A bot's page has a
// switch for each. What a bot wrote is a draft: no bot is given it until a person saves it here.

const SKILLS_LEDE =
	"How a job is done, written once for any bot. Turn one on from a bot's page, and it reads it when the job comes up. Anyone here can write and change one."
/** What a draft says before it is saved. */
export const draftWords = (by: string, source: string | null, brought = false) =>
	`${by} ${brought ? "brought this in" : "wrote this"}${source === null ? "" : `, from ${source}`}. No bot is given it until you save it. Read all of it first: a bot with this skill does what it says.`

const Words = Schema.Struct({ name: Schema.String, when: Schema.String, text: Schema.String })
type Words = typeof Words.Type
const textOf = (words: Words): string => JSON.stringify([words.name, words.when, words.text])
const KeptText = Schema.fromJsonString(Schema.Tuple([Schema.String, Schema.String, Schema.String]))
const readKept = Schema.decodeUnknownOption(KeptText)
const NONE: Words = { name: "", when: "", text: "" }
const wordsOf = (skill: Skill): Words => ({ name: skill.name, when: skill.when, text: skill.text })

// Keep the original words with an edit so a reload cannot hide a concurrent change.
const Changing = Schema.TaggedStruct("Changing", { id: Schema.String, was: Words, words: Words })
const readEdit = Schema.decodeUnknownOption(Schema.fromJsonString(Changing))

/** What the page has open: nothing, a skill read, one being changed, or a new one being written. */
const Open = Schema.Union([
	Schema.TaggedStruct("Closed", {}),
	Schema.TaggedStruct("Reading", { id: Schema.String }),
	Changing,
	Schema.TaggedStruct("Writing", { words: Words }),
	Schema.TaggedStruct("Importing", { address: Schema.String }),
	/** what an import found: drafts to read, and what could be none */
	Schema.TaggedStruct("Imported", { found: SkillsImported }),
])
type Open = typeof Open.Type
const CLOSED: Open = { _tag: "Closed" }

/** The form's words against what is saved: none while no form is open. */
const unsavedIn = (open: Open) =>
	open._tag === "Changing"
		? unsavedOf(textOf(open.was), typedWords(textOf(open.words)))
		: open._tag === "Writing"
			? unsavedOf(textOf(NONE), typedWords(textOf(open.words)))
			: unsavedOf("", typedWords(null))

const AddressField = Html.ref("Skills.address", "input")
const NameField = Html.ref("Skills.name", "input")

const Preview = Schema.Struct({ path: Schema.String, digest: Schema.String })

const selected = (preview: typeof Preview.Type | null, file: typeof Preview.Type) =>
	preview?.path === file.path && preview.digest === file.digest

const SkillsMessage = UiSchema.TaggedEnum({
	ClickedSkill: { id: Schema.String },
	ClickedNew: {},
	ClickedImport: {},
	TypedAddress: { address: Schema.String },
	SentAddress: {},
	PickedZip: { file: Schema.instanceOf(File) },
	ClickedNewer: { address: Schema.String, folder: Schema.String },
	Imported: { found: Schema.NullOr(SkillsImported), error: Schema.NullOr(Schema.String) },
	/** a file of the skill that is read, shown or put away */
	ClickedFile: { file: Preview },
	ClickedChange: { was: Words },
	/** what the skill says now is read: a save writes over it */
	ClickedKeep: { now: Words },
	Typed: { field: Schema.Literals(["name", "when", "text"]), value: Schema.String },
	ClickedSave: {},
	ClickedSaveDraft: {
		id: Schema.String,
		words: Words,
		/** the saved skill the draft proposes a change to, as it was read */
		over: Schema.NullOr(Schema.Struct({ id: Schema.String, words: Words })),
	},
	/** a skill a bot drafted, once saved, given to that bot */
	ClickedGive: { bot: Schema.String, has: Schema.Array(Schema.String), id: Schema.String },
	ClickedArchive: { id: Schema.String, archived: Schema.Boolean },
	ClickedClose: {},
	ClickedAway: {},
	ClickedUndo: { seq: Schema.Int },
	Restored: { text: Schema.String },
	Leaving: { attempt: Router.Attempt },
	KeptEditing: {},
	Left: {},
	Settled: { reason: Schema.NullOr(Schema.String), then: Open },
})

const styles = stylex.create({
	column: { display: "flex", flexDirection: "column", gap: space.md },
	open: {
		display: "flex",
		flexDirection: "column",
		gap: 12,
		padding: 16,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
	},
	title: { margin: 0, fontSize: font.base, color: color.fg, overflowWrap: "anywhere" },
	text: {
		margin: 0,
		fontSize: font.sm,
		color: color.fg,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	fileButton: {
		height: "auto",
		minHeight: 40,
		paddingBlock: space.sm,
		whiteSpace: "normal",
		overflowWrap: "anywhere",
		textAlign: "start",
		lineHeight: 1.4,
	},
	file: {
		margin: 0,
		maxBlockSize: 320,
		overflow: "auto",
		fontSize: font.sm,
		fontFamily: font.mono,
		color: color.fg,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	picks: { position: "relative", cursor: "pointer" },
	buttons: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 },
	change: { display: "flex", alignItems: "center", gap: 8 },
	// a job takes more than a few lines to say
	instructions: { blockSize: 320, minBlockSize: 120 },
	plain: {
		borderWidth: 0,
		width: "100%",
		textAlign: "start",
		font: "inherit",
		cursor: "pointer",
	},
})

const CHANGED: ReadonlyMap<string, string> = new Map([
	["created", "wrote it"],
	["name", "changed its name"],
	["use_when", "changed when to use it"],
	["text", "changed its instructions"],
	["files", "changed its files"],
	["origin", "took it from its source again"],
	["saved", "saved it for bots to use"],
])
/** What a line of a skill's history did, in words. */
const didWords = (line: Change, brought: boolean): string =>
	brought && line.field === "created"
		? "brought it in"
		: line.undoes !== null
			? "undid a change"
			: line.field === "archived"
				? line.now === true
					? "put it away"
					: "brought it back"
				: (CHANGED.get(line.field) ?? "changed it")

/** The workspace's skills: each to read, change and put away, and a new one to write. */
export const Skills = Html.component({
	name: "BotsSkills",
	reads: { looking: lookingSource },
	props: Schema.Struct({}),
	model: Schema.Struct({
		open: Open,
		/** whether the skills put away are listed, in place of those in use */
		away: Schema.Boolean,
		leaving: Leaving,
		asked: Asked,
		/** the file of the open skill whose text is shown */
		file: Schema.NullOr(Preview),
	}),
	message: SkillsMessage,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked), leaving: STAYING }),
	queries: {
		skills: { query: SkillsOf, args: ({ model }) => ({ archived: model.away }) },
		skill: {
			query: SkillOf,
			args: ({ model }) =>
				model.open._tag === "Reading" || model.open._tag === "Changing"
					? { id: model.open.id }
					: undefined,
		},
		file: {
			query: SkillFileOf,
			args: ({ model }) =>
				model.open._tag === "Reading" && model.file !== null
					? { id: model.open.id, digest: model.file.digest }
					: undefined,
		},
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		named: { query: BotNames, args: () => ({}) },
		hosted: { query: HostedBots, args: () => ({}) },
	},
}).make({
	init: () => ({ open: CLOSED, away: false, leaving: STAYING, asked: IDLE, file: null }),
	subscriptions: ($) =>
		unsavedGuard("skill", unsavedIn($.model.open), $.model.leaving, (attempt) =>
			SkillsMessage.Leaving({ attempt }),
		),
	update: ($, message) => {
		const { open, asked } = $.model
		const then = (next: Open) =>
			settledAs((reason) => SkillsMessage.Settled({ reason, then: next }))
		const typing = (words: Words) =>
			open._tag === "Changing" || open._tag === "Writing"
				? $.evolve({ open: { ...open, words } })
				: $.model
		// a press on another skill never drops words typed here: they are saved or let go first
		const free = unsavedIn(open)._tag === "Clean" && !isBusy(asked)
		const bringing = (
			from:
				| { readonly _tag: "Repository"; readonly asked: SkillImportAsked }
				| { readonly _tag: "Zip"; readonly file: File },
		) =>
			isBusy(asked)
				? $.model
				: $.evolve({ asked: BUSY }).run(
						ImportSkills.make({ from }).pipe(
							Command.map(({ found, error }) => SkillsMessage.Imported({ found, error })),
						),
					)
		return SkillsMessage.match(message, {
			ClickedImport: () =>
				free
					? $.evolve({ open: { _tag: "Importing", address: "" }, asked: IDLE }).run(
							HtmlCommand.focus(AddressField, () => Component.noop),
						)
					: $.model,
			TypedAddress: ({ address }) =>
				open._tag === "Importing" ? $.evolve({ open: { ...open, address } }) : $.model,
			SentAddress: () =>
				open._tag !== "Importing"
					? $.model
					: open.address.trim() === ""
						? $.evolve({ asked: ended("Give the repository's address first.") })
						: bringing({ _tag: "Repository", asked: { address: open.address.trim() } }),
			PickedZip: ({ file }) => bringing({ _tag: "Zip", file }),
			ClickedNewer: ({ address, folder }) =>
				bringing({ _tag: "Repository", asked: { address, folder } }),
			Imported: ({ found, error }) =>
				found === null
					? $.evolve({ asked: ended(error ?? "Nothing was brought in.") })
					: $.evolve({ asked: IDLE, open: { _tag: "Imported", found }, away: false }),
			ClickedFile: ({ file }) => $.evolve({ file: selected($.model.file, file) ? null : file }),
			ClickedSkill: ({ id }) =>
				free ? $.evolve({ open: { _tag: "Reading", id }, asked: IDLE, file: null }) : $.model,
			ClickedNew: () =>
				free
					? $.evolve({ open: { _tag: "Writing", words: NONE }, asked: IDLE }).run(
							HtmlCommand.focus(NameField, () => Component.noop),
						)
					: $.model,
			ClickedChange: ({ was }) =>
				open._tag === "Reading"
					? $.evolve({ open: { _tag: "Changing", id: open.id, was, words: was }, asked: IDLE })
					: $.model,
			ClickedKeep: ({ now }) =>
				open._tag === "Changing" ? $.evolve({ open: { ...open, was: now }, asked: IDLE }) : $.model,
			Typed: ({ field, value }) =>
				open._tag === "Changing" || open._tag === "Writing"
					? typing({ ...open.words, [field]: value })
					: $.model,
			ClickedSave: () => {
				if (isBusy(asked) || (open._tag !== "Changing" && open._tag !== "Writing")) {
					return $.model
				}
				const words = {
					name: open.words.name.trim(),
					when: open.words.when.trim(),
					text: open.words.text,
				}
				const wrong = skillWrong(words)
				if (wrong !== undefined) {
					return $.evolve({ asked: ended(wrong) })
				}
				return $.evolve({ asked: BUSY }).run(
					open._tag === "Writing"
						? MakeSkill.make({ words }).pipe(then(CLOSED))
						: SaveSkill.make({ change: { id: open.id, was: open.was, to: words } }).pipe(
								then({ _tag: "Reading", id: open.id }),
							),
				)
			},
			ClickedSaveDraft: ({ id, words, over }) =>
				isBusy(asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							SaveSkill.make({
								change: {
									id,
									was: words,
									to: words,
									...(over === null ? {} : { over: over.words }),
								},
							}).pipe(then({ _tag: "Reading", id: over?.id ?? id })),
						),
			ClickedGive: ({ bot, has, id }) =>
				isBusy(asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							GiveSkills.make({ id: bot, was: has, to: [...has, id] }).pipe(then(open)),
						),
			ClickedArchive: ({ id, archived }) =>
				isBusy(asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							ArchiveSkill.make({ id, archived }).pipe(then({ _tag: "Reading", id })),
						),
			ClickedClose: () =>
				$.evolve({
					open: open._tag === "Changing" ? { _tag: "Reading", id: open.id } : CLOSED,
					asked: IDLE,
				}),
			ClickedAway: () =>
				free ? $.evolve({ away: !$.model.away, open: CLOSED, asked: IDLE }) : $.model,
			ClickedUndo: ({ seq }) =>
				isBusy(asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(UndoChange.make({ seq }).pipe(then(open))),
			Restored: ({ text }) => {
				if (open._tag === "Changing") {
					const edit = Option.getOrUndefined(readEdit(text))
					return edit?.id === open.id && textOf(edit.words) !== textOf(open.was)
						? $.evolve({ open: edit })
						: $.model
				}
				return Option.match(readKept(text), {
					onNone: () => $.model,
					onSome: ([name, when, words]) =>
						open._tag === "Closed" || open._tag === "Writing"
							? $.evolve({ open: { _tag: "Writing", words: { name, when, text: words } } })
							: $.model,
				})
			},
			Leaving: ({ attempt }) => $.evolve({ leaving: { _tag: "Asking", attempt } }),
			KeptEditing: () => $.evolve({ leaving: STAYING }),
			Left: () => {
				const left = leaveAsked($.model.leaving)
				return left === null ? $.model : $.evolve({ leaving: left.leaving }).run(left.retry)
			},
			Settled: ({ reason, then: next }) =>
				reason === null
					? $.evolve({
							asked: IDLE,
							open: next,
							away: open._tag === "Writing" ? false : $.model.away,
						})
					: $.evolve({ asked: ended(reason) }),
		})
	},
	view: (h, model) => {
		const looking = lookingOf(h)
		const { open } = model
		const actors = actorsOf(h.queries.people, h.queries.bots, h.queries.named)
		const listed: ReadonlyArray<SkillLine> = Option.getOrElse(stillOpen(h.queries.skills), () => [])
		const unread = notRead(h, h.queries.skills)
		const read = Option.getOrNull(stillOpen(h.queries.skill))
		const failed = failureOf(model.asked)
		const busy = isBusy(model.asked) ? "" : undefined
		const unsaved = unsavedIn(open)
		// what the skill being changed says now, where that is neither what it said when this began nor
		// what is typed: the words of one's own save arrive before its answer does
		const now =
			open._tag === "Changing" && read?.skill.id === open.id ? wordsOf(read.skill) : undefined
		const movedOn =
			open._tag === "Changing" &&
			now !== undefined &&
			![textOf(open.was), textOf(open.words)].includes(textOf(now))
		const form = (words: Words, label: string) =>
			h.form
				.attrs({ "aria-label": label, inert: busy, ...sx(styles.open) })
				.on("submit", SkillsMessage.ClickedSave())
				.children(
					FormField(h, { id: "skill-name", label: "Name" }, (attrs) =>
						Input(h, { size: "sm" })
							.ref(NameField)
							.attrs({ ...attrs, maxLength: "64", placeholder: "weekly-report" })
							.value(words.name)
							.on("input", ({ value }) => SkillsMessage.Typed({ field: "name", value })),
					),
					FormField(h, { id: "skill-when", label: "When to use it" }, (attrs) =>
						Input(h, { size: "sm" })
							.attrs({
								...attrs,
								maxLength: String(SKILL_WHEN_MOST),
								placeholder: "When someone asks for the weekly report",
							})
							.value(words.when)
							.on("input", ({ value }) => SkillsMessage.Typed({ field: "when", value })),
					),
					FormField(h, { id: "skill-text", label: "Instructions" }, (attrs) =>
						Textarea(h, { style: styles.instructions })
							.attrs({ ...attrs, maxLength: String(SKILL_TEXT_MOST) })
							.value(words.text)
							.on("input", ({ value }) => SkillsMessage.Typed({ field: "text", value })),
					),
					submitRow(h, {
						submit: Button(h, { size: "sm" })
							.attrs({ type: "submit", disabled: busy })
							.children(busy === undefined ? "Save skill" : "Saving…"),
						unsaved,
						letGo: KEPT,
						// its Cancel lets the words go, said Discard once they changed
						discard: null,
						undo: SkillsMessage.ClickedClose(),
						after: Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({ type: "button" })
							.on("click", SkillsMessage.ClickedClose())
							.children(unsaved._tag === "Dirty" ? "Discard" : "Cancel"),
					}),
				)
		const hosted = Option.getOrElse(stillOpen(h.queries.hosted), () => [])
		const importing = (address: string) =>
			h.form
				.attrs({ "aria-label": "Import skills", ...sx(styles.open) })
				.on("submit", SkillsMessage.SentAddress())
				.children(
					FormField(
						h,
						{
							id: "skills-address",
							label: "Public repository",
							hint: "Every folder with a SKILL.md comes in as a draft for you to read. Add /tree/, a branch and a folder to bring in only what is there.",
						},
						(attrs) =>
							Input(h, { size: "sm" })
								.ref(AddressField)
								.attrs({
									...attrs,
									disabled: busy,
									placeholder: "https://git.example.com/team/skills",
								})
								.value(address)
								.on("input", ({ value }) => SkillsMessage.TypedAddress({ address: value })),
					),
					h.div.attrs(sx(styles.buttons)).children(
						Button(h, { size: "sm" })
							.attrs({ type: "submit", disabled: busy })
							.children(busy === undefined ? "Import" : "Reading…"),
						h.label.attrs(sx(...buttonStyle({ size: "sm" }), styles.picks)).children(
							h.input
								.attrs({
									type: "file",
									accept: ".zip",
									disabled: busy,
									"aria-label": "Import a zip",
									...sx(visuallyHidden),
								})
								.value("")
								.on("change", ({ files }) =>
									files[0] ? SkillsMessage.PickedZip({ file: files[0] }) : undefined,
								),
							h.span.attrs({ "aria-hidden": "true" }).children("Choose a zip"),
						),
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({ type: "button", disabled: busy })
							.on("click", SkillsMessage.ClickedClose())
							.children("Cancel"),
					),
				)
		const imported = (found: SkillsImported) => {
			const made = found.skills.filter((each) => each._tag === "Drafted").length
			return h.section.attrs({ "aria-label": "What was imported", ...sx(styles.open) }).children(
				h.p
					.attrs(sx(styles.text))
					.children(
						`${made === 0 ? "No drafts were made." : made === 1 ? "One draft to read and save." : `${made} drafts to read and save.`}${found.more ? " More skills are there than one import reads: name a folder to bring in the others." : ""}`,
					),
				h.ul.attrs({ "aria-label": "Skills found", ...sx(part.list) }).children(
					found.skills.map((each) =>
						h.li.key(each.folder).children(
							each._tag === "Drafted"
								? Button(h, { size: "sm", emphasis: "ghost" })
										.on("click", SkillsMessage.ClickedSkill({ id: each.id }))
										.children(`Read ${each.name}`)
								: h.span
										.attrs(sx(part.hint))
										.children(
											`${each.folder === "" ? "The top folder" : each.folder}: ${each.why}`,
										),
						),
					),
				),
				h.div
					.attrs(sx(styles.buttons))
					.children(
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", SkillsMessage.ClickedClose())
							.children("Close"),
					),
			)
		}
		const shownFile = h.queries.file
		/** A skill's files, each with its text a press away; for a change, what each is against those it has. */
		const filesOf = (skill: Skill, over: Skill | null) => {
			const had = new Map((over?.files ?? []).map((file) => [file.path, file.digest]))
			const goes = (over?.files ?? []).filter(
				(file) => skill.origin !== null && !skill.files.some(({ path }) => path === file.path),
			)
			const text = Option.getOrUndefined(stillOpen(shownFile))
			return (
				skill.files.length + goes.length > 0 &&
				h.ul.attrs({ "aria-label": "Its files", ...sx(part.list) }).children(
					skill.files.map((file) => {
						const on = selected(model.file, file)
						const now = had.get(file.path)
						const note =
							over === null || now === file.digest ? "" : now === undefined ? ", new" : ", changed"
						return h.li.key(file.path).children(
							h.button
								.attrs({
									type: "button",
									"aria-expanded": on ? "true" : "false",
									...sx(...buttonStyle({ size: "sm", emphasis: "ghost" }), styles.fileButton),
								})
								.on("click", SkillsMessage.ClickedFile({ file }))
								.children(`${file.path} (${bytesWords(file.size)}${note})`),
							on &&
								(text === undefined
									? notRead(h, shownFile)
									: text === null
										? h.p.attrs(sx(part.hint)).children("It is not text, so it can't be shown.")
										: h.pre.attrs(sx(styles.file)).children(text)),
						)
					}),
					goes.map((file) =>
						h.li.key(`gone ${file.path}`).attrs(sx(part.hint)).children(`${file.path} would go`),
					),
				)
			)
		}
		const reading = (
			skill: Skill,
			history: ReadonlyArray<ChangeOffered>,
			over: Skill | null,
			cautions: ReadonlyArray<{ readonly path: string; readonly what: string }>,
		) => {
			const { origin } = skill
			// the bot that drafted it, while it has not been given it
			const writer = hosted.find(
				(bot) =>
					bot.id === skill.by && !bot.skills.includes(skill.id) && bot.skills.length < A_BOT_MOST,
			)
			// a person's own words are saved as they are made: one with a source was brought in
			const brought = skill.source !== null && !skill.by.startsWith("agent_")
			return h.section.attrs({ "aria-label": skill.name, ...sx(styles.open) }).children(
				h.h2.attrs(sx(styles.title)).children(skill.name),
				h.p.attrs(sx(part.hint)).children(skill.when),
				skill.saved === null &&
					InlineNotice(h, {
						tone: "warning",
						text: draftWords(
							actorName(actors, history.find((line) => line.field === "created") ?? skill),
							skill.source,
							brought,
						),
					}),
				skill.saved === null &&
					cautions.length > 0 &&
					InlineNotice(h, {
						tone: "danger",
						text: `Look at these first: ${cautions.map(({ path, what }) => `${path} ${what}`).join("; ")}.`,
					}),
				over === null
					? h.p.attrs(sx(styles.text)).children(skill.text)
					: h.p
							.attrs(sx(part.hint))
							.children("It proposes this in place of the saved skill of its name:"),
				over !== null &&
					over.when !== skill.when &&
					InlineDiff(h, {
						before: over.when,
						after: skill.when,
						label: "What would change in when to use it",
					}),
				over !== null &&
					InlineDiff(h, {
						before: over.text,
						after: skill.text,
						label: "What would change in its instructions",
					}),
				filesOf(skill, over),
				skill.saved !== null &&
					origin !== null &&
					h.p
						.attrs(sx(part.hint))
						.children(
							`From ${skill.source ?? origin.address}${origin.commit === null ? "" : `, at ${origin.commit.slice(0, 7)}`}`,
						),
				h.div.attrs(sx(styles.buttons)).children(
					!looking &&
						skill.saved === null &&
						!skill.archived &&
						Button(h, { size: "sm" })
							.attrs({ disabled: busy })
							.on(
								"click",
								SkillsMessage.ClickedSaveDraft({
									id: skill.id,
									words: wordsOf(skill),
									over: over === null ? null : { id: over.id, words: wordsOf(over) },
								}),
							)
							.children(over === null ? "Save for bots to use" : "Save the change"),
					!looking &&
						skill.saved !== null &&
						!skill.archived &&
						writer !== undefined &&
						Button(h, { size: "sm" })
							.attrs({ disabled: busy })
							.on(
								"click",
								SkillsMessage.ClickedGive({ bot: writer.id, has: writer.skills, id: skill.id }),
							)
							.children(`Give it to ${writer.name}`),
					// a proposed change is saved or put away as it is: what it becomes is changed after
					!looking &&
						!skill.archived &&
						over === null &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", SkillsMessage.ClickedChange({ was: wordsOf(skill) }))
							.children("Change"),
					!looking &&
						skill.saved !== null &&
						!skill.archived &&
						origin !== null &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({ disabled: busy })
							.on(
								"click",
								SkillsMessage.ClickedNewer({ address: origin.address, folder: origin.folder }),
							)
							.children("Check for a newer version"),
					!looking &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({ disabled: busy })
							.on(
								"click",
								SkillsMessage.ClickedArchive({ id: skill.id, archived: !skill.archived }),
							)
							.children(skill.archived ? "Bring back" : "Put away"),
					Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", SkillsMessage.ClickedClose())
						.children("Close"),
				),
				h.ul.attrs({ "aria-label": "Its changes", ...sx(part.list) }).children(
					history
						.toSorted((a, b) => b.seq - a.seq)
						.map((line) =>
							h.li
								.key(String(line.seq))
								.attrs(sx(styles.change))
								.children(
									h.span
										.attrs(sx(part.hint))
										.children(`${actorName(actors, line)} ${didWords(line, brought)}`),
									!looking &&
										line.field !== "created" &&
										line.undoes === null &&
										line.undo &&
										Button(h, { size: "sm", emphasis: "ghost" })
											.attrs({
												"aria-label": `Undo: ${actorName(actors, line)} ${didWords(line, brought)}`,
												disabled: busy,
											})
											.on("click", SkillsMessage.ClickedUndo({ seq: line.seq }))
											.children("Undo"),
								),
						),
				),
			)
		}
		return Page(
			h,
			{ trail: [{ label: "Your bots", href: AppRoute.BotsYours.href() }, { label: "Skills" }] },
			PageColumn(
				h,
				{},
				h.div.attrs(sx(part.body, styles.column)).children(
					h.p.attrs(sx(part.hint)).children(SKILLS_LEDE),
					UnsavedText(h, {
						key: "unsaved:skill",
						props: {
							draftKey: unsavedKey(
								h.queries.me,
								open._tag === "Changing" ? `skill:${open.id}` : "skill",
							),
							saved: textOf(open._tag === "Changing" ? open.was : NONE),
							typed:
								unsaved._tag === "Clean"
									? null
									: open._tag === "Changing"
										? JSON.stringify(open)
										: unsaved.typed,
							leaving: model.leaving,
						},
						onEmit: {
							Restored: ({ text }) => SkillsMessage.Restored({ text }),
							KeptEditing: () => SkillsMessage.KeptEditing(),
							Left: () => SkillsMessage.Left(),
						},
					}),
					h.div.attrs(sx(styles.buttons)).children(
						!looking &&
							Button(h, { size: "sm" })
								.on("click", SkillsMessage.ClickedNew())
								.children("New skill"),
						!looking &&
							Button(h, { size: "sm", emphasis: "ghost" })
								.on("click", SkillsMessage.ClickedImport())
								.children("Import"),
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({ "aria-pressed": model.away ? "true" : "false" })
							.on("click", SkillsMessage.ClickedAway())
							.children(model.away ? "Show those in use" : "Show those put away"),
					),
					failed !== null && InlineNotice(h, { tone: "danger", text: failed, comesIntoView: true }),
					open._tag === "Writing" && form(open.words, "New skill"),
					open._tag === "Changing" &&
						movedOn &&
						ChangedUnder(h, {
							was: Object.values(open.was).join("\n"),
							now: Object.values(now).join("\n"),
							onKeep: SkillsMessage.ClickedKeep({ now }),
						}),
					open._tag === "Changing" && form(open.words, `Change ${open.was.name}`),
					open._tag === "Importing" && importing(open.address),
					open._tag === "Imported" && imported(open.found),
					open._tag === "Reading" &&
						(read === null || read.skill.id !== open.id
							? notRead(h, h.queries.skill)
							: reading(read.skill, read.history, read.over, read.cautions)),
					unread ??
						(listed.length === 0
							? model.away
								? h.p.attrs(sx(part.empty)).children("None put away.")
								: EmptyState(h, {
										title: "No skills yet",
										hint: "Write one, or ask a bot to draft one from a job you did together.",
									})
							: h.ul.attrs({ "aria-label": "Skills", ...sx(part.list) }).children(
									listed.map((skill) =>
										h.li.key(skill.id).children(
											h.button
												.attrs({
													type: "button",
													...sx(part.row, part.listRow, styles.plain),
												})
												.on("click", SkillsMessage.ClickedSkill({ id: skill.id }))
												.children(
													h.span.attrs(sx(part.listName)).children(skill.name),
													" ",
													h.span
														.attrs(sx(part.listNote))
														.children(skill.saved === null ? `Draft. ${skill.when}` : skill.when),
												),
										),
									),
								)),
				),
			),
		)
	},
})

const BotSkillsMessage = UiSchema.TaggedEnum({
	Toggled: { id: Schema.String, on: Schema.Boolean },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

const unavailableSkills = (assigned: ReadonlyArray<string>, skills: ReadonlyArray<SkillLine>) =>
	assigned.filter((id) => !skills.some((skill) => skill.id === id && skill.saved !== null))

/** A bot's skills, on its page: a switch for each the workspace has, heard before its next chat. */
export const BotSkills = Html.component({
	name: "BotSkills",
	props: Schema.Struct({
		bot: Schema.String,
		name: Schema.String,
		has: Schema.Array(Schema.String),
	}),
	model: Schema.Struct({ asked: Asked }),
	message: BotSkillsMessage,
	restore: (model) => ({ asked: askedAtRest(model.asked) }),
	queries: {
		skills: { query: SkillsOf, args: () => ({ archived: false }) },
		away: {
			query: SkillsOf,
			args: ({ props, queries }) =>
				Option.exists(
					stillOpen(queries.skills),
					(skills) => unavailableSkills(props.has, skills).length > 0,
				)
					? { archived: true }
					: undefined,
		},
	},
}).make({
	init: () => ({ asked: IDLE }),
	update: ($, message) =>
		BotSkillsMessage.match(message, {
			Toggled: ({ id, on }) => {
				const has = $.props.has
				return isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							GiveSkills.make({
								id: $.props.bot,
								was: has,
								to: on ? [...has, id] : has.filter((each) => each !== id),
							}).pipe(settledAs((reason) => BotSkillsMessage.Settled({ reason }))),
						)
			},
			Settled: ({ reason }) => $.evolve({ asked: reason === null ? IDLE : ended(reason) }),
		}),
	view: (h, model) => {
		const listed = Option.getOrElse(stillOpen(h.queries.skills), () => []).filter(
			(skill) => skill.saved !== null,
		)
		const unavailable = unavailableSkills(h.props.has, listed)
		const away = Option.getOrUndefined(stillOpen(h.queries.away))
		const busy = isBusy(model.asked)
		const unavailableRows =
			away === undefined
				? notRead(h, h.queries.away)
				: unavailable.map((id, index) => {
						const name = away.find((skill) => skill.id === id && skill.saved !== null)?.name
						const number = unavailable.length > 1 ? ` ${index + 1}` : ""
						return h.div.key(id).children(
							row(
								h,
								name ?? `Unavailable skill${number}`,
								h.span
									.attrs(sx(settings.hint, settings.hintWrap))
									.children(
										name === undefined
											? "This still counts toward the skill limit."
											: "Put away. Remove it here to keep it off this bot if restored.",
									),
								Button(h, { size: "sm" })
									.attrs({
										disabled: busy ? "" : undefined,
										"aria-label": `Remove ${name ?? `unavailable skill${number}`} from ${h.props.name}`,
									})
									.on("click", BotSkillsMessage.Toggled({ id, on: false }))
									.children("Remove"),
							),
						)
					})
		const unread = notRead(h, h.queries.skills)
		const failed = failureOf(model.asked)
		const full = h.props.has.length >= A_BOT_MOST
		return h.div.children(
			h.p
				.attrs(sx(part.hint))
				.children(
					full
						? `${h.props.name} has reached the limit of ${A_BOT_MOST} skills. ${unavailable.length > 0 ? "Remove an unavailable skill" : "Turn one off"} to give it another. `
						: `What ${h.props.name} reads when the job comes up. A change reaches a conversation begun after it: one already going says so, and can be started afresh. `,
					h.a.attrs({ href: AppRoute.BotsSkills.href() }).children("All skills"),
				),
			failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
			unread ??
				(listed.length === 0 && unavailable.length === 0
					? h.p.attrs(sx(part.hint)).children("No skills are saved yet.")
					: h.div.attrs(sx(settings.card)).children(
							unavailable.length > 0 && unavailableRows,
							listed.map((skill) => {
								const on = h.props.has.includes(skill.id)
								return h.div.key(skill.id).children(
									row(
										h,
										skill.name,
										h.span.attrs(sx(settings.hint, settings.hintWrap)).children(skill.when),
										Switch(h, {
											key: `skill:${skill.id}`,
											checked: on,
											disabled: busy || (full && !on),
											ariaLabel: `${skill.name} for ${h.props.name}`,
											onToggle: (to) => BotSkillsMessage.Toggled({ id: skill.id, on: to }),
										}),
									),
								)
							}),
						)),
		)
	},
})
