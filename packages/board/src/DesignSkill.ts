import { DESIGN_SKILL, GUIDE_WORK, SKILL_VERSION } from "./DesignGuide.ts"

/**
 * The design guide as a skill a person puts in their agent's own folder, so it works by the guide
 * without being told to. How to work is the guide's own words; limits and what HTML is kept are not
 * copied, since those move with the workspace: the skill sends the agent to describe for them.
 */
export const designSkill = (): string => `---
name: ${DESIGN_SKILL}
description: ${JSON.stringify("Use when drawing or changing a design in kira: a screen, a component, a page or a theme, through kira's act and get tools. Read it before the first drawing.")}
---

# Designing in kira

Version ${SKILL_VERSION}.

Before the first drawing, call describe with guide: "design". It answers the guide as it stands in this workspace, with the limits and the HTML and styles a design keeps. Where it differs from what is below, it is right.

${GUIDE_WORK}
`
