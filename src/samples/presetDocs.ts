import { DocumentItem } from '../types/document';

export const PRESET_DOCUMENTS: DocumentItem[] = [
  {
    id: 'trial-cross-examination',
    title: 'Trial: Cross-Examination of Frank Sahwit',
    updatedAt: Date.now(),
    content: `---
title: "The First Turnabout — Courtroom Cross-Examination"
author: "Plan B Narrative Engine"
scene: "District Courtroom No. 4"
turn: 4
witness: "Frank Sahwit"
defense: "Phoenix Wright"
prosecution: "Miles Edgeworth"
---

# Trial Cross-Examination: Witness Testimony

The trial is currently in session. Current Scene: :var[currentScene]
Trial Status: :flag[isTrialActive] | Defense: :var[leadAttorney] | Penalties remaining: ::penalty{max=5}

::callout[Court Record Rule 1]{type="info"}
The defense must identify contradictions between the witness's testimony and the Court Record.
::

:::dialogue{speaker="The Judge" mood="stern"}
Mr. Wright, the defense may now begin its cross-examination of the witness.
:::

:::dialogue{speaker="Frank Sahwit" mood="nervous"}
I remember the time clearly! It was 1:00 PM when I saw the victim lying on the floor!
The table clock in the apartment was chiming the hour!
:::

### Court Evidence in Possession
::evidence{id="BlackoutRecord" name="Electrical Blackout Record"}
::evidence{id="AutopsyReport" name="Victim Autopsy Report"}
::evidence{id="AttorneyBadge" name="Attorney's Badge"}

---

### Defense Decision

:::if{cond="!flag('hasContradictionDiscovered')"}
:::dialogue{speaker="Phoenix Wright" mood="thinking"}
*(Wait... 1:00 PM? But look at the Electrical Blackout Record!
Power was cut throughout the entire building from 12:00 PM to 6:00 PM!
How could an electric clock chime when the power was out?!)*
:::

:::choice{flag="hasContradictionDiscovered" label="HOLD IT! Present Electrical Blackout Record"}
Point out that the power was severed at 1:00 PM, making an electric chime impossible!
:::
:::

:::if{cond="flag('hasContradictionDiscovered')"}
:::callout[Breakthrough!]{type="success"}
**OBJECTION!** The contradiction has been exposed to the court!
:::

:::dialogue{speaker="Phoenix Wright" mood="confident"}
**OBJECTION!**
Look at the Court Record, witness! This official report proves that power was shut off at the time of the murder!
The clock couldn't possibly have chimed!
:::

:::dialogue{speaker="Frank Sahwit" mood="shocked"}
**GYYYYAAAHHH!!**
Wh-What did you say?! T-That's impossible!
:::

:::dialogue{speaker="Miles Edgeworth" mood="tense"}
Ngh... A power outage?! Mr. Sahwit, explain yourself immediately!
:::

:::choice{flag="hasContradictionDiscovered" label="Reset Cross-Examination"}
Toggle breakthrough flag back to investigate alternative testimony.
:::
:::
`,
  },
  {
    id: 'investigation-scene',
    title: 'Investigation: Studio Crime Scene',
    updatedAt: Date.now() - 3600000,
    content: `---
title: "Studio Two Investigation"
location: "Global Studios"
investigator: "Phoenix Wright"
assistant: "Maya Fey"
phase: "Day 1 - Search"
---

# Crime Scene: Studio Two Gatehouse

Current Scene: :var[currentScene]
Logic Confidence: :var[numbers.logicConfidence]%

::callout[Search Objectives]{type="warning"}
Examine the premises for any suspicious clues or misplaced items before the detective returns.
::

### Current Discoveries
- Status of Contradiction: :flag[hasContradictionDiscovered]
- Penalty Counter: :var[numbers.penaltyCount] / :var[numbers.maxPenalties]

:::if{cond="hasItem('FloorPlan')"}
::evidence{id="FloorPlan" name="Global Studios Detailed Map"}

:::dialogue{speaker="Phoenix Wright" mood="analytical"}
According to the floor plan, the only path to Studio Two leads right through this gatehouse.
If anyone went in, they would have had to pass the security guard!
:::
:::

:::if{cond="!hasItem('FloorPlan')"}
:::callout[Missing Map]{type="danger"}
You have not acquired the Floor Plan yet. Inspect the security office desk.
:::
:::

### Character Encounters
:::if{cond="hasMet('Miles Edgeworth')"}
:badge[Met Edgeworth]{variant="purple"} Edgeworth was spotted earlier near the prosecutor's office.
:::

:::if{cond="hasMet('Mia Fey')"}
:badge[Mia's Guidance]{variant="success"} Mia's advice continues to echo in your thoughts.
:::
`,
  },
  {
    id: 'directives-cheat-sheet',
    title: 'MDX Directives & Expressions Reference',
    updatedAt: Date.now() - 7200000,
    content: `---
title: "MDX Directives Syntax Cheat Sheet"
category: "Documentation"
engineVersion: "1.0.0-poc"
---

# MDX Directives Reference Guide

This playground demonstrates how MDX and custom \`remark-directive\` syntax enable dynamic visual novel and adventure game documentation.

## 1. Text Directives (Inline)

- **Inline Conditional Text**: \`The verdict is:if[ not]{cond="!flag('guiltyVerdictPending')"} guilty.\` -> The verdict is:if[ not]{cond="!flag('guiltyVerdictPending')"} guilty.
- **Variable lookup**: \`:var[leadAttorney]\` -> :var[leadAttorney]
- **Expression calculation**: \`:var{expr="numbers.turnCount * 2"}\` -> :var{expr="numbers.turnCount * 2"}
- **Boolean Flag**: \`:flag[isTrialActive]\` -> :flag[isTrialActive]
- **Badges**: \`:badge[Guilty]{variant="danger"}\` -> :badge[Guilty]{variant="danger"} \`:badge[Cleared]{variant="success"}\` -> :badge[Cleared]{variant="success"}

## 2. Leaf Directives (Standalone Elements)

- **Evidence Card**: \`::evidence{id="AttorneyBadge" name="Attorney's Badge"}\`
::evidence{id="AttorneyBadge" name="Attorney's Badge"}

- **Penalty Meter**: \`::penalty{max=5}\`
::penalty{max=5}

- **Alert Callout**: \`::callout[Notice]{type="info"}\`
::callout[Court Record Notice]{type="info"}
All evidence submitted must be verified by the forensics division.
::

## 3. Container Directives (Wrapped Blocks)

### Conditional Display (\`:::if\`)
\`\`\`markdown
:::if{cond="flag('isTrialActive') && num('penaltyCount') > 0"}
This text only displays when trial is active and penalties remain!
:::
\`\`\`

:::if{cond="flag('isTrialActive') && num('penaltyCount') > 0"}
**Active Condition Met:** The trial is active and penalties remain (:var[penaltyCount]).
:::

### Dialogue Boxes (\`:::dialogue\`)
\`\`\`markdown
:::dialogue{speaker="Phoenix Wright" mood="confident"}
Take that! The evidence clearly demonstrates the truth!
:::
\`\`\`

:::dialogue{speaker="Phoenix Wright" mood="confident"}
Take that! The evidence clearly demonstrates the truth!
:::

### Interactive In-Doc Choices (\`:::choice\`)
\`\`\`markdown
:::choice{flag="hasContradictionDiscovered" label="Click to Toggle Contradiction"}
Clicking this modifies the GameState flag directly!
:::
\`\`\`

:::choice{flag="hasContradictionDiscovered" label="Toggle hasContradictionDiscovered"}
Click to toggle the state of the contradiction flag live in the document.
:::
`,
  },
];

