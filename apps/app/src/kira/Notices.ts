import { Api } from "@kira/board/Api"
import { NoticeState } from "@kira/board/Notices"
import { Approval, ApprovalState } from "@kira/board/Approvals"
import { Data, Effect, Schema } from "effect"
import { Command, UiRpc, UiSchema } from "effect/ui"
import { KiraClient, withClient, Failure, together, held, refreshed } from "./Client.ts"
import { failureText } from "./Selectors.ts"
import { outliving } from "./Outliving.ts"

/** The signed-in person's inbox: their notices and how many are unread. */
export class InboxOf extends UiRpc.QueryService<InboxOf>()("kira/Inbox", {
	group: Api,
	client: KiraClient,
	tag: "InboxRead",
	staleTime: "1 minute",
}) {}

/**
 * Marks one of the signed-in person's notices read, unread or done: their own, not history. A
 * row opened marks its notice as the inbox may be left for another page, so the mark outlives
 * the page that asked for it.
 */
export class MarkNotice extends Command.Service<MarkNotice>()("kira/MarkNotice", {
	args: { id: Schema.Int, state: NoticeState },
	success: Schema.Void,
	error: Failure,
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ id, state }) =>
					// no pulse moves for it: this read of the inbox is the one that shows it
					outliving(UiRpc.wrap(client.NoticeMark({ id, state })), InboxOf.invalidate()),
		),
	)
}

/** Marks what an automation told the signed-in person read, unread or done. */
export class MarkAutomationNotice extends Command.Service<MarkAutomationNotice>()(
	"kira/MarkAutomationNotice",
	{
		args: { id: Schema.Int, state: NoticeState },
		success: Schema.Void,
		error: Failure,
		invalidates: () => [InboxOf],
	},
) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ id, state }) =>
					UiRpc.wrap(client.AutomationNoticeMark({ id, state })),
		),
	)
}

/** How the signed-in person hears of things: a browser notice while Kira is in another tab. */
export class NotifySettingsOf extends UiRpc.QueryService<NotifySettingsOf>()(
	"kira/NotifySettings",
	{
		group: Api,
		client: KiraClient,
		tag: "NotificationsGet",
		staleTime: "1 hour",
	},
) {}

/** Changes how the signed-in person hears of things. */
export class SetNotifySettings extends UiRpc.CommandService<SetNotifySettings>()(
	"kira/SetNotifySettings",
	{
		group: Api,
		client: KiraClient,
		tag: "NotificationsSet",
		invalidates: () => [NotifySettingsOf],
	},
) {}

/** What this browser allows: "granted", "denied", "default", or "unsupported" where it has no notices. */
export const notifyPermission = (): string =>
	typeof Notification === "undefined" ? "unsupported" : Notification.permission

/** Asks this browser to allow notices, and answers what it allows now. */
export class AskNotifyPermission extends Command.Service<AskNotifyPermission>()(
	"kira/AskNotifyPermission",
	{
		args: {},
		success: Schema.String,
	},
) {
	static readonly layer = this.toLayer(
		Effect.succeed(() =>
			typeof Notification === "undefined"
				? Effect.succeed("unsupported")
				: // a browser that turns the question down outright answers with what it already allows
					Effect.tryPromise({
						try: () => Notification.requestPermission(),
						catch: () => "NotAsked",
					}).pipe(Effect.orElseSucceed(() => notifyPermission())),
		),
	)
}

/** Shows a notice from the browser, if it allows them; pressing it brings Kira forward on `href`. */
export class ShowBrowserNotice extends Command.Service<ShowBrowserNotice>()(
	"kira/ShowBrowserNotice",
	{
		args: { title: Schema.String, body: Schema.String, href: Schema.String, tag: Schema.String },
		success: Schema.Void,
	},
) {
	static readonly layer = this.toLayer(
		Effect.succeed(({ title, body, href, tag }) =>
			Effect.sync(() => {
				if (notifyPermission() !== "granted") {
					return
				}
				const shown = new Notification(title, { body, tag })
				shown.addEventListener("click", () => {
					window.focus()
					location.assign(href)
					shown.close()
				})
			}),
		),
	)
}

/** Two soft notes, a third of a second in all. */
const NOTES = [
	{ hertz: 660, at: 0 },
	{ hertz: 880, at: 0.12 },
] as const
const NOTE_LASTS = 0.2

/** How long a sound waits for the browser to allow it, in ms. */
const HELD_BACK_AFTER = 500

/** Plays the notes once; a browser that lets no page make a sound before it is pressed stays quiet. */
const playNotes = async () => {
	const audio = new AudioContext()
	try {
		// a context the browser holds back never resumes: it is closed, so it can't play late
		await Promise.race([
			audio.resume(),
			new Promise((held) => {
				setTimeout(held, HELD_BACK_AFTER)
			}),
		])
		if (audio.state !== "running") {
			return
		}
		const ended = NOTES.map(({ hertz, at }) => {
			const tone = audio.createOscillator()
			const volume = audio.createGain()
			const from = audio.currentTime + at
			tone.frequency.value = hertz
			volume.gain.setValueAtTime(0.0001, from)
			volume.gain.exponentialRampToValueAtTime(0.12, from + 0.02)
			volume.gain.exponentialRampToValueAtTime(0.0001, from + NOTE_LASTS)
			tone.connect(volume).connect(audio.destination)
			tone.start(from)
			tone.stop(from + NOTE_LASTS)
			return new Promise((resolve) => {
				tone.addEventListener("ended", resolve, { once: true })
			})
		})
		await Promise.all(ended)
	} finally {
		await audio.close()
	}
}

/** The browser refused the sound, or has none: never an error to the person, a line in the log. */
class SoundRefused extends Data.TaggedError("SoundRefused")<{ readonly cause: unknown }> {}

const played = Effect.tryPromise({
	try: playNotes,
	catch: (cause) => new SoundRefused({ cause }),
}).pipe(Effect.ignore({ log: "Debug" }))

/** How long the tab that plays keeps the others quiet: they learn of the same rest a moment apart. */
const ONE_TAB_FOR = "3 seconds"

/** The short sound of a session coming to rest or asking. With several tabs open, one plays it. */
export class PlaySessionSound extends Command.Service<PlaySessionSound>()("kira/PlaySessionSound", {
	args: {},
	success: Schema.Void,
}) {
	static readonly layer = this.toLayer(
		Effect.succeed(() =>
			// no sound is never an error: a browser without one, or that forbids it, stays quiet
			Effect.tryPromise({
				try: () =>
					navigator.locks.request("kira-session-sound", { ifAvailable: true }, (lock) =>
						lock === null
							? undefined
							: Effect.runPromise(
									Effect.all([played, Effect.sleep(ONE_TAB_FOR)], {
										concurrency: "unbounded",
										discard: true,
									}),
								),
					),
				catch: (cause) => new SoundRefused({ cause }),
			}).pipe(Effect.ignore({ log: "Debug" })),
		),
	)
}

/** Commands held for a person's yes, oldest first. Every member sees them. */
export class ApprovalsOf extends UiRpc.QueryService<ApprovalsOf>()("kira/Approvals", {
	group: Api,
	client: KiraClient,
	tag: "Approvals",
	// a held command moves no pulse: read again soon, and when the tab comes back
	staleTime: "15 seconds",
}) {}

/**
 * The latest approvals, whatever became of them: a call a bot's chat says is held says what
 * became of its approval once someone answers it.
 */
export class ApprovalsPastOf extends UiRpc.QueryService<ApprovalsPastOf>()("kira/ApprovalsPast", {
	group: Api,
	client: KiraClient,
	tag: "ApprovalsPast",
	staleTime: "15 seconds",
}) {}

/** Answers a held command: on a yes it runs as the bot, and the settled approval says what became of it. */
export class AnswerApproval extends Command.Service<AnswerApproval>()("kira/AnswerApproval", {
	args: { id: Schema.String, yes: Schema.Boolean },
	success: Approval,
	error: Failure,
	invalidates: () => [ApprovalsOf, ApprovalsPastOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ id, yes }) =>
					UiRpc.wrap(client.ApprovalAnswer({ id, yes })),
		),
	)
}

/** What one of several answers came to: the command's end, or why the answer was not taken. */
export const ApprovalAnswered = UiSchema.TaggedEnum({
	Settled: { id: Schema.String, state: ApprovalState, result: Schema.NullOr(Schema.String) },
	NotTaken: { id: Schema.String, why: Schema.String },
})

/**
 * Answers several held commands, each through the same call as one answer. They land though the page
 * is left before the last is in, and the lists are read again once, after all of them.
 */
export class AnswerApprovals extends Command.Service<AnswerApprovals>()("kira/AnswerApprovals", {
	args: { ids: Schema.Array(Schema.String), yes: Schema.Boolean },
	success: Schema.Array(ApprovalAnswered),
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ ids, yes }) =>
					outliving(
						Effect.forEach(ids, (id) =>
							UiRpc.wrap(client.ApprovalAnswer({ id, yes })).pipe(
								Effect.match({
									onSuccess: ({ state, result }) => ApprovalAnswered.Settled({ id, state, result }),
									onFailure: (failure) =>
										ApprovalAnswered.NotTaken({ id, why: failureText(failure) }),
								}),
							),
						),
						Effect.all([ApprovalsOf.invalidate(), ApprovalsPastOf.invalidate()], { discard: true }),
					),
		),
	)
}

/** Reads the inbox and the held commands again: when the tab comes back, as nothing else would tell it. */
export class RefreshInbox extends Command.Service<RefreshInbox>()("kira/RefreshInbox", {
	args: {},
	success: Schema.Void,
}) {
	static readonly layer = this.toLayer(
		Effect.succeed(() =>
			Effect.all([InboxOf.invalidate(), ApprovalsOf.invalidate()], { discard: true }),
		),
	)
}

/** This file's services, the inbox, approvals and how a person is told. */
export const NoticesData = together(
	// read again by a refresh
	refreshed(InboxOf),
	refreshed(NotifySettingsOf),
	refreshed(ApprovalsOf),
	refreshed(ApprovalsPastOf),
	// the rest: commands
	held(MarkNotice),
	held(MarkAutomationNotice),
	held(SetNotifySettings),
	held(AskNotifyPermission),
	held(ShowBrowserNotice),
	held(PlaySessionSound),
	held(AnswerApproval),
	held(AnswerApprovals),
	held(RefreshInbox),
)
