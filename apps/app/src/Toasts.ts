import { showToast } from "./ui/uicontext/components/Toast.ts"

// The notice for a thing that was refused or did not happen: one shape for every page. Its `id`
// names it, so the next one for the same thing replaces it; `why` is the board's reason, when it
// gave one.

/** A refusal: what was asked of the board and could not be done, and why. */
export const failedToast = (id: string, title: string, why?: string | null) =>
	showToast({
		id,
		title,
		...(why === undefined || why === null ? {} : { description: why }),
		variant: "danger",
	})
