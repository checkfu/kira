import { Schema } from "effect"

// What posts and closes a toast, with no host: the browser's Toaster and the native one take the same
// messages, so an app's update posts a toast the same way on either.

export const ToastVariant = /* @__PURE__ */ Schema.Literals(["neutral", "success", "danger"])
export type ToastVariant = typeof ToastVariant.Type

/**
 * The one press a toast offers, carried on the toast itself: its button's `label`, and the `event`
 * the press sends, with `detail` (the ids it is about), to wherever `onToastAction(event)` listens.
 * The Toaster draws the button for any toast that carries one; the page that posted it hears it.
 */
export const ToastActionOffer = /* @__PURE__ */ Schema.Struct({
	label: Schema.String,
	event: Schema.String,
	detail: Schema.optionalKey(Schema.Array(Schema.String)),
})
export type ToastActionOffer = typeof ToastActionOffer.Type

/** A toast as the provider lists it: any object, which may carry an action of its own. */
type ListedToast = object & { readonly action?: unknown }

/** The action a toast carries, if it carries one: a toast is any object the provider lists. */
export const offerOf = (toast: ListedToast): ToastActionOffer | undefined =>
	Schema.is(ToastActionOffer)(toast.action) ? toast.action : undefined

/**
 * Milliseconds a toast that offers an action, or says what went wrong, stays before it closes on its
 * own: long enough to read it and reach for Undo. A plain toast keeps the provider's time, 5000. Either holds while the
 * pointer is on the stack or focus is in it, and counts again from its full time after.
 */
export const ACTION_TOAST_TIMEOUT = 15_000

/** The `timeout` of a toast with someone's words in it, or an offer of lost work: it stays until closed. */
export const UNTIL_CLOSED = 0

/**
 * The event of Copy on a toast with someone's words in it, its `detail` those words. The toast may
 * outlive the page that posted it, so the app hears this one place for all of them.
 */
export const COPY_WORDS = "words:copy"

export interface ToastInput {
	/** names the toast, so a later toast with the same id replaces it: build it from domain data */
	readonly id: string
	readonly title: string
	readonly description?: string
	readonly variant?: ToastVariant
	/** milliseconds before it closes on its own, 5000 by default and `ACTION_TOAST_TIMEOUT` with an action or as `danger`; 0 keeps it until it's closed */
	readonly timeout?: number
	/** the one press it offers, such as Undo, heard where `onToastAction(action.event)` listens */
	readonly action?: ToastActionOffer
}

/**
 * A toast the component that renders the Toaster posts, since it can't send to the provider it draws:
 * keep one in its Model (null at first) and pass it as the Toaster's `post`. Each new `n` shows it again.
 */
export const ToastPost = /* @__PURE__ */ Schema.Struct({
	n: Schema.Finite,
	toast: Schema.Struct({
		id: Schema.String,
		title: Schema.String,
		description: Schema.optionalKey(Schema.String),
		variant: Schema.optionalKey(ToastVariant),
		timeout: Schema.optionalKey(Schema.Finite),
	}),
})
export type ToastPost = typeof ToastPost.Type

/** The message that shows a toast: `$.send(ToastProvider, showToast({ ... }))`. */
export const showToast = (input: ToastInput) => ({
	_tag: "RequestedAdd" as const,
	toast: {
		id: input.id,
		title: input.title,
		type: input.variant ?? "neutral",
		...(input.description === undefined ? {} : { description: input.description }),
		...(input.timeout !== undefined
			? { timeout: input.timeout }
			: input.action !== undefined || input.variant === "danger"
				? { timeout: ACTION_TOAST_TIMEOUT }
				: {}),
		...(input.action === undefined ? {} : { action: input.action }),
	},
})

/** The message that closes a toast before its time: `$.send(ToastProvider, closeToast(id))`. */
export const closeToast = (id: string) => ({ _tag: "RequestedClose" as const, id })

/** The variant a toast was posted with. */
export const variantOf = (toast: { readonly type?: string | undefined }): ToastVariant =>
	toast.type === "success" || toast.type === "danger" ? toast.type : "neutral"
