import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { DATABASE_MOST, DATABASE_WARNS } from "@kira/board/WorkspaceSize"
import type { BackupKept, WorkspaceSize } from "@kira/board/WorkspaceSize"
import { Option, Schema } from "effect"
import { bytesWords } from "../SizeWords.ts"
import { ago, fullMoment } from "../Dates.ts"
import { WorkspaceSizeOf } from "../Kira.ts"
import { nowOf, nowSource } from "../Now.ts"
import { ButtonLink } from "../ui/uicontext/components/Button.ts"
import { localeSource } from "../ui/uicontext/components/locale/key.ts"
import { labels as wordsOf } from "../ui/uicontext/components/locale/labels.ts"
import type { LabelSource } from "../ui/uicontext/components/locale/labels.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { sharedLabels } from "./locale/en/shared.ts"
import { backupLabels } from "./locale/en/backup.ts"
import { header, part, row } from "./parts.ts"
import { stillOpen } from "../StillOpen.ts"

const { t: say } = wordsOf({ ...sharedLabels, ...backupLabels })

/** What a person reads of how full the database is: what happens at its limit once it is half full. */
const sizeWords = (from: LabelSource, bytes: number): string => {
	const sizes = { size: bytesWords(bytes), most: bytesWords(DATABASE_MOST) }
	return bytes >= DATABASE_WARNS
		? say(from, "settings.backup.sizeFull", sizes)
		: say(from, "settings.backup.size", sizes)
}

/** What a person reads of the backup kept every day: when the last was, and how large. */
const backupWords = (from: LabelSource, { backup }: WorkspaceSize, now: number | null): string =>
	backup === null
		? say(from, "settings.backup.none")
		: say(from, "settings.backup.last", {
				when: ago(backup.at, now),
				size: bytesWords(backup.bytes),
			})

const secondWords = (from: LabelSource, { at, secondAt }: BackupKept): string => {
	if (secondAt === undefined) {
		return say(from, "settings.backup.unknown")
	}
	if (secondAt === null) {
		return say(from, "settings.backup.unconfirmed")
	}
	return secondAt === at
		? say(from, "settings.backup.copied")
		: say(from, "settings.backup.behind", { when: fullMoment(secondAt) })
}

export const Backup = Html.component({
	name: "SettingsBackup",
	reads: { locale: localeSource, now: nowSource },
	model: Schema.Struct({}),
	message: UiSchema.TaggedEnum({}),
	queries: { size: { query: WorkspaceSizeOf, args: () => ({}) } },
}).make({
	init: () => ({}),
	update: ($) => $,
	view: (h) => {
		const size = Option.getOrUndefined(stillOpen(h.queries.size))
		const backup = size?.backup ?? null
		const waiting = size?.files?.waiting ?? 0
		const bytes = size?.bytes ?? null
		return h.div.attrs(sx(part.section)).children(
			...header(h, say(h, "settings.backup.title"), say(h, "settings.backup.lede")),
			h.div.attrs(sx(part.card)).children(
				row(
					h,
					say(h, "settings.backup.download"),
					null,
					ButtonLink(h, "/api/backup", { size: "sm", emphasis: "outline" })
						.attrs({ download: "" })
						.children(say(h, "settings.download")),
				),
				row(
					h,
					say(h, "settings.backup.docs"),
					h.span.attrs(sx(part.hint, part.hintWrap)).children(say(h, "settings.backup.docsHint")),
					ButtonLink(h, "/api/export/docs", { size: "sm", emphasis: "outline" })
						.attrs({ download: "", "aria-label": say(h, "settings.backup.docs") })
						.children(say(h, "settings.download")),
				),
				row(
					h,
					say(h, "settings.backup.export"),
					h.span.attrs(sx(part.hint, part.hintWrap)).children(say(h, "settings.backup.exportHint")),
					ButtonLink(h, "/api/export", { size: "sm", emphasis: "outline" })
						.attrs({ download: "", "aria-label": say(h, "settings.backup.export") })
						.children(say(h, "settings.backup.exportButton")),
				),
				size !== undefined &&
					row(
						h,
						say(h, "settings.backup.daily"),
						h.span.attrs(sx(part.hint, part.hintWrap)).children(backupWords(h, size, nowOf(h))),
						null,
					),
				backup !== null &&
					row(
						h,
						say(h, "settings.backup.second"),
						h.span.attrs(sx(part.hint, part.hintWrap)).children(secondWords(h, backup)),
						null,
					),
				waiting > 0 &&
					row(
						h,
						say(h, "settings.backup.waiting"),
						h.span
							.attrs(sx(part.hint, part.hintWrap))
							.children(say(h, "settings.backup.waitingHint", { count: waiting })),
						null,
					),
				(size?.files?.missing ?? 0) > 0 &&
					row(
						h,
						say(h, "settings.backup.missing"),
						h.span
							.attrs(sx(part.hint, part.hintWrap))
							.children(say(h, "settings.backup.missingHint", { count: size?.files?.missing })),
						null,
					),
				bytes !== null &&
					row(
						h,
						say(h, "settings.backup.database"),
						h.span.attrs(sx(part.hint, part.hintWrap)).children(sizeWords(h, bytes)),
						null,
					),
			),
		)
	},
})
