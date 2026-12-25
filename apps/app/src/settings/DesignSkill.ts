import { Effect, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { AppCommand } from "../AppCommand.ts"
import { CopyText } from "../Clipboard.ts"
import { saveFile } from "../Download.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { localeSource } from "../ui/uicontext/components/locale/key.ts"
import { labels as wordsOf } from "../ui/uicontext/components/locale/labels.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { sharedLabels } from "./locale/en/shared.ts"
import { skillLabels } from "./locale/en/skill.ts"
import { part, row } from "./parts.ts"

const { t: say } = wordsOf({ ...sharedLabels, ...skillLabels })

// The design guide as a skill, which an agent reads before it draws without being told to: one file,
// saved from here, and the command that puts it where each agent looks for skills.

/** Saves the skill. It is made from the guide as this kira has it, read only when it is asked for. */
const SaveDesignSkill = AppCommand.make("settings/SaveDesignSkill", {}, () =>
	Effect.flatMap(
		Effect.promise(() => import("@kira/board/DesignSkill")),
		({ designSkill }) => saveFile("SKILL.md", "text/markdown", designSkill()),
	),
)

/** Where each agent that keeps skills in a folder reads a person's own, by that agent's documentation. */
export const SKILL_FOLDERS = [
	// code.claude.com/docs/en/skills
	{ name: "Claude Code", folder: "~/.claude/skills" },
	// developers.openai.com/codex/skills
	{ name: "Codex", folder: "~/.agents/skills" },
	// code.visualstudio.com/docs/agents/reference/agent-skills-reference
	{ name: "VS Code", folder: "~/.copilot/skills" },
	// geminicli.com/docs/cli/skills
	{ name: "Gemini CLI", folder: "~/.gemini/skills" },
] as const

/** Moves the file just saved into the skill's own folder there: some agents want it called as the skill is. */
export const installCommand = (folder: string): string =>
	`mkdir -p ${folder}/kira-design && mv ~/Downloads/SKILL.md ${folder}/kira-design/`

const Message = UiSchema.TaggedEnum({
	ClickedSave: {},
	ClickedCopy: { text: Schema.String, title: Schema.String },
	CopySettled: { title: Schema.String, copied: Schema.Boolean },
})

const styles = stylex.create({
	command: { overflowWrap: "anywhere", whiteSpace: "normal" },
})

export const DesignSkill = Html.component({
	name: "SettingsDesignSkill",
	reads: { locale: localeSource },
	model: Schema.Struct({}),
	message: Message,
})
	.make({
		init: () => ({}),
		update: ($, message) =>
			Message.match(message, {
				ClickedSave: () => $.run(SaveDesignSkill.make({}).pipe(Command.asNoop)),
				ClickedCopy: ({ text, title }) => $.run(CopyText.make({ text, title })),
				CopySettled: ({ title, copied }) =>
					$.send(
						ToastProvider,
						showToast({ id: `copy:${title}`, title, variant: copied ? "success" : "danger" }),
					),
			}),
		view: (h) =>
			h.div.attrs(sx(part.card)).children(
				row(
					h,
					say(h, "settings.skill.file"),
					h.span.attrs(sx(part.code)).children("SKILL.md"),
					Button(h, { size: "sm", emphasis: "outline" })
						.attrs({ "aria-label": say(h, "settings.skill.download") })
						.on("click", Message.ClickedSave())
						.children(say(h, "settings.download")),
				),
				...SKILL_FOLDERS.map(({ name, folder }) =>
					row(
						h,
						name,
						h.span.attrs(sx(part.code, styles.command)).children(installCommand(folder)),
						Button(h, { size: "sm", emphasis: "outline" })
							.attrs({ "aria-label": say(h, "settings.skill.copy", { name }) })
							.on(
								"click",
								Message.ClickedCopy({
									text: installCommand(folder),
									title: say(h, "settings.skill.copied", { name }),
								}),
							)
							.children(say(h, "settings.copy")),
					),
				),
			),
	})
	.pipe(Component.provide(CopyText.layer))
