import { Schema } from "effect"
import { Html } from "effect/ui/html"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { ProjectMilestones } from "../src/ProjectMilestones.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage } from "./world.ts"

/** A project's milestones as the shell draws them: under the words, the clock and the notices. */
export const TheMilestones = Html.component({
	name: "TheMilestones",
	props: Schema.Struct({
		project: Schema.String,
		archived: Schema.Boolean,
		live: Schema.optional(Schema.Boolean),
	}),
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						Toaster(h, {
							children: [
								h.props.live && LiveIssues(h, { key: "live" }),
								ProjectMilestones(h, {
									key: "milestones",
									props: { project: h.props.project, archived: h.props.archived },
								}),
							],
						}),
				}),
		}),
})
