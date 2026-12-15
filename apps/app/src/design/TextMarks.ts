/** What ⌘B, ⌘I and ⌘U do to the words picked. */
export const TEXT_MARKS = ["bold", "italic", "underline"] as const
export type TextMark = (typeof TEXT_MARKS)[number]
