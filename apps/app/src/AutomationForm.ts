// An automation's definition as a form a person fills in: what starts it, its steps one after the
// other, its bot and what a run may spend. The form holds what the definition holds, as text where
// a person types it; a definition it can't hold (one that loops back) is written as text
// instead, and says why.
export * from "./AutomationFormShape.ts"
export * from "./AutomationFormRead.ts"
export * from "./AutomationFormWrite.ts"
export * from "./AutomationFormNames.ts"
export * from "./AutomationFormEdit.ts"
export * from "./AutomationFormMore.ts"
