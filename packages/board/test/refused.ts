import { isRefused } from "../src/Refused.ts"

/** The tag a call was refused with, or "not refused": a test of who may do what names the rule, as any other error would pass it. */
export const refusedAs = (work: () => void): string => {
	try {
		work()
		return "not refused"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}
