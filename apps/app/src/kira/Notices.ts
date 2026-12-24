import { Api } from "@kira/board/Api"
import { NoticeState } from "@kira/board/Notices"
import { ApprovalState } from "@kira/board/Approvals"
import { Data, Effect, Schema } from "effect"
import { UiRpc, UiSchema } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { KiraClient, withClient, Failure, together, held, refreshed } from "./Client.ts"
import { subscriptionHere } from "../DeviceSubscription.ts"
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
 * Marks one of the signed-in person's notices read, unread or done, or puts it to sleep until a time: their own, not history. A
 * row opened marks its notice as the inbox may be left for another page, so the mark outlives
 * the page that asked for it.
 */
export class MarkNotice extends AppCommand.Service<MarkNotice>()("kira/MarkNotice", {
	args: {
		id: Schema.Int,
		state: NoticeState,
		/** with a time (ms) it sleeps until then; null wakes it; without, its sleep is as it was */
		until: Schema.optional(Schema.NullOr(Schema.Int)),
	},
	success: Schema.Void,
	error: Failure,
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ id, state, until }) =>
					// no pulse moves for it: this read of the inbox is the one that shows it
					outliving(
						UiRpc.wrap(
							client.NoticeMark(until === undefined ? { id, state } : { id, state, until }),
						),
						InboxOf.invalidate(),
					),
		),
	)
}

/** Marks what an automation told the signed-in person read, unread or done. */
export class MarkAutomationNotice extends UiRpc.CommandService<MarkAutomationNotice>()(
	"kira/MarkAutomationNotice",
	{
		group: Api,
		client: KiraClient,
		tag: "AutomationNoticeMark",
		invalidates: () => [InboxOf],
	},
) {}

/** How the signed-in person hears of things: a browser notice while kira is in another tab. */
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

/** How the app is for the signed-in person, on every device: the keys they changed. */
export class PreferencesOf extends UiRpc.QueryService<PreferencesOf>()("kira/Preferences", {
	group: Api,
	client: KiraClient,
	tag: "PreferencesGet",
	staleTime: "1 hour",
}) {}

/** Changes how the app is for the signed-in person. */
export class SetPreferences extends UiRpc.CommandService<SetPreferences>()("kira/SetPreferences", {
	group: Api,
	client: KiraClient,
	tag: "PreferencesSet",
	invalidates: () => [PreferencesOf],
}) {}

/** What this browser allows: "granted", "denied", "default", or "unsupported" where it has no notices. */
export const notifyPermission = (): string =>
	typeof Notification === "undefined" ? "unsupported" : Notification.permission

/** Asks this browser to allow notices, and answers what it allows now. */
export class AskNotifyPermission extends AppCommand.Service<AskNotifyPermission>()(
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

/**
 * Shows a notice from the browser, if it allows them. Pressing it brings kira forward, and the
 * answer says so: whoever showed it opens what it is about, in the app as it stands.
 */
export class ShowBrowserNotice extends AppCommand.Service<ShowBrowserNotice>()(
	"kira/ShowBrowserNotice",
	{
		args: { title: Schema.String, body: Schema.String, tag: Schema.String },
		/** whether it was pressed; false once it is closed, or where none may be shown */
		success: Schema.Boolean,
	},
) {
	static readonly layer = this.toLayer(
		Effect.succeed(({ title, body, tag }) =>
			// a device kira sends notices to is told of the same things: told by both, it says them twice
			Effect.flatMap(subscriptionHere, (subscribed) =>
				subscribed !== null
					? Effect.succeed(false)
					: Effect.callback<boolean>((resume) => {
							if (notifyPermission() !== "granted") {
								resume(Effect.succeed(false))
								return
							}
							let shown: Notification
							try {
								shown = new Notification(title, { body, tag })
							} catch {
								resume(Effect.succeed(false))
								return
							}
							let live = true
							const finish = (event?: Event) => {
								if (!live) {
									return
								}
								live = false
								shown.removeEventListener("click", finish)
								shown.removeEventListener("close", finish)
								shown.removeEventListener("error", finish)
								if (event?.type !== "close") {
									shown.close()
								}
								if (event === undefined) {
									return
								}
								const pressed = event.type === "click"
								if (pressed) {
									window.focus()
								}
								resume(Effect.succeed(pressed))
							}
							shown.addEventListener("click", finish)
							shown.addEventListener("close", finish)
							shown.addEventListener("error", finish)
							return Effect.sync(() => finish())
						}),
			),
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
export class PlaySessionSound extends AppCommand.Service<PlaySessionSound>()(
	"kira/PlaySessionSound",
	{
		args: {},
	},
) {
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
export class AnswerApproval extends UiRpc.CommandService<AnswerApproval>()("kira/AnswerApproval", {
	group: Api,
	client: KiraClient,
	tag: "ApprovalAnswer",
	invalidates: () => [ApprovalsOf, ApprovalsPastOf],
}) {}

/** What one of several answers came to: the command's end, or why the answer was not taken. */
export const ApprovalAnswered = UiSchema.TaggedEnum({
	Settled: {
		id: Schema.String,
		state: ApprovalState,
		result: Schema.NullOr(Schema.String),
		/** the public link the yes made: nothing else holds it */
		link: Schema.optional(Schema.String),
	},
	NotTaken: { id: Schema.String, why: Schema.String },
})

/**
 * Answers several held commands, each through the same call as one answer. They land though the page
 * is left before the last is in, and the lists are read again once, after all of them.
 */
export class AnswerApprovals extends AppCommand.Service<AnswerApprovals>()("kira/AnswerApprovals", {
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
									onSuccess: ({ state, result, link }) =>
										ApprovalAnswered.Settled({ id, state, result, link }),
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
export class RefreshInbox extends AppCommand.Service<RefreshInbox>()("kira/RefreshInbox", {
	args: {},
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
	refreshed(InboxOf, "InboxRead"),
	refreshed(NotifySettingsOf, "NotificationsGet"),
	refreshed(PreferencesOf, "PreferencesGet"),
	refreshed(ApprovalsOf, "Approvals"),
	refreshed(ApprovalsPastOf, "ApprovalsPast"),
	// the rest: commands
	held(MarkNotice),
	held(MarkAutomationNotice),
	held(SetNotifySettings),
	held(SetPreferences),
	held(AskNotifyPermission),
	held(ShowBrowserNotice),
	held(PlaySessionSound),
	held(AnswerApproval),
	held(AnswerApprovals),
	held(RefreshInbox),
)
