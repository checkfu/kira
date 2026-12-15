/** What the host says of a failure beside its words, when the answer was the host's own. */
export interface HostNote {
	/** "not_found_error", "invalid_request_error", … */
	readonly type: string
	/** "session_awaiting_action", … for the few a caller is to tell apart */
	readonly code?: string
	/** the request's name in the host's own logs */
	readonly request?: string
}

/** A failure as a log's fields: why, and the host's name for the request when it gave one. */
export const faultOf = (error: { readonly message: string; readonly note?: HostNote }) => ({
	why: error.message,
	...(error.note?.request === undefined ? {} : { request: error.note.request }),
})
