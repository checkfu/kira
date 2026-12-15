import type { Html } from "effect/ui/html"
import { SkeletonList } from "./ui/uicontext/components/Skeleton.ts"

/**
 * What a page shows in its body while the record it is for is on its way: the kit's placeholder, one
 * busy status that says what is loading, and no flash for a load that is quick. A failed read has its
 * own words (`NotLoaded`).
 */
export const PageLoading = <M>(h: Html.H<M>, what: string) =>
	SkeletonList(h, { label: `Loading ${what}`, count: 4 })
