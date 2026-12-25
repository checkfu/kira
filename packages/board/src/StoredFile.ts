/** The one address the board serves a stored file's bytes at, for a page to draw. */
const STORED = /^\/api\/files\/[\w-]{1,80}$/u

/**
 * Whether an address is a stored file's, and so may load with nobody pressing anything. No other path
 * of ours is: one fetches a site it is asked for by name, others send the browser on, and a step up
 * (`..`) or an escape would lead from this path to those.
 */
export const isStoredFile = (address: string): boolean => STORED.test(address)
