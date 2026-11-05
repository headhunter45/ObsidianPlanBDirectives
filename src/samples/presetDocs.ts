import { DocumentItem } from '../types/document';

export const PRESET_DOCUMENTS: DocumentItem[] = [
  {
    id: 'legal-office-handoff',
    title: 'Case File: The Big Legal Law Offices',
    updatedAt: Date.now(),
    content: `---
title: "Case File: Handoff and Investigation"
author: "Plan B Narrative Engine"
state:
  data:
    my_custom_object:
      top_folder:
        sub_folder:
          a_flag: true
          a_number: 7
          an_array:
            - false
            - "two"
            - 3
          a_sub_object:
            first_key: 9
            second_key: 10
          a_string: "blah blah blah"
        a_string_value: "hello world"
      empty_folder:
  variables:
    f_handoff_done: true
    f_knows_secret_a: true
    f_knows_secret_b: true
    f_knows_secret_c: true
    f_karina_revealed: true
    f_karina_decides: true
    f_karina_refuses: false
    n_times_talked_to_bubba: 2
    s_firm_name: "The Big Legal Law Offices"
    s_posture:
      value: "honest"
      options:
        - "honest"
        - "cheap"
    arrays:
      metCharacters:
        - "Karina Svea"
        - "Sean Gaye"
        - "Ben Dover"
      visitedScenes:
        - "Toby's Office"
        - "Big Legal Lobby"
        - "Court Hall"
        - "Court Room"
---

# Case Overview: :var[s_firm_name]

Current Firm Posture: :var[s_posture] | Times Talked to Bubba: :var[n_times_talked_to_bubba]
Handoff Status: :flag[f_handoff_done] | Karina Refuses: :flag[f_karina_refuses]

## 1. Declarative Conditionals

:::if{flag="f_handoff_done"}
**Handoff Complete:** The initial case file handoff has been completed.
:::

:::if{var="s_firm_name" is="The Big Legal Law Offices"}
The firm name matches **The Big Legal Law Offices**.
:::

:::if{var="s_posture" isNot="cheap"}
Our legal posture is currently **not cheap** (current value: :var[s_posture]).
:::

:::if{value="Karina Svea" isIn="metCharacters"}
:badge[Character Met]{variant="success"} You have already met **Karina Svea**.
:::

:::if{value="Court Room" isIn="visitedScenes"}
:badge[Scene Visited]{variant="info"} You have visited the **Court Room**.
:::

:::if{var="n_times_talked_to_bubba" isGreaterOrEquals="2"}
You have spoken with Bubba at least twice (:var[n_times_talked_to_bubba] times).
:::

## 2. Enum and Type Validation (\`isValid\` / \`isNotValid\`)

:::if{var="s_posture" isValid="enum"}
:badge[Valid Enum]{variant="success"} The enum \`s_posture\` (:var[s_posture]) is one of its declared options (\`honest\`, \`cheap\`).
:::

:::if{var="s_posture" isNotValid="enum"}
:badge[Invalid Enum]{variant="danger"} The enum \`s_posture\` (:var[s_posture]) is NOT in its allowed options list!
:::

## 3. Styling Directives (\`:color\`, \`:bgColor\`, \`:border\`)

- Inline hex color: :color[This text is styled with hex #38bdf8]{hex="#38bdf8"} and :color[this uses 6-digit hex without hash]{hex="f59e0b"}.
- Inline CSS color name: :color[Styled with CSS color name coral]{name="coral"}.
- Inline CSS color expression: :color[Styled with rgb(52, 211, 153)]{css="rgb(52, 211, 153)"}.
- Inline background color: :bgColor[Highlighted evidence note]{hex="#1e3a8a"}
- Inline border: :border[Bordered inline tag]{css="1px solid #818cf8"}

:::color{name="aquamarine"}
This single-paragraph container directive renders as a \`<p>\` element because all of its children are inline phrasing nodes.
:::

:::border{css="1px dashed #6366f1"}
### Multi-Block Bordered Container

Because this container has a heading and multiple paragraphs, it automatically renders as a \`<div>\` wrapper instead of a \`<p>\`.

- Config string from \`state.data\`: :var{expr="data.my_custom_object.top_folder.a_string_value"}
- Nested number from \`state.data\`: :var{expr="data.my_custom_object.top_folder.sub_folder.a_number"}
:::

:::choice{flag="f_handoff_done" label="Toggle f_handoff_done in Default YAML State"}
Click to toggle \`f_handoff_done\` directly in the document's default frontmatter state via \`updateState\`.
:::
`,
  },
  {
    id: 'directives-reference',
    title: 'Reference: Conditionals and Styling Directives',
    updatedAt: Date.now() - 3600000,
    content: `---
title: "Custom Directives Syntax Reference"
state:
  data:
    my_custom_object:
      top_folder:
        a_string_value: "hello world"
  variables:
    f_handoff_done: true
    n_times_talked_to_bubba: 2
    s_firm_name: "The Big Legal Law Offices"
    s_posture:
      value: "honest"
      options:
        - "honest"
        - "cheap"
    arrays:
      metCharacters:
        - "Karina Svea"
        - "Sean Gaye"
        - "Ben Dover"
      visitedScenes:
        - "Toby's Office"
        - "Big Legal Lobby"
---

# Custom Directives Reference Guide

Open the **State Inspector** button in the top bar (or press \`Cmd/Ctrl+Shift+S\`) to test live state changes and save them back to the YAML frontmatter.

## 1. Condition Operators

- \`flag="f_handoff_done"\`: true when variable is truthy.
- \`is\` / \`isNot\`: strict equality and inequality.
- \`comesBefore\` / \`isLessThan\`: \`<\` comparison (works on numbers and strings).
- \`comesAfter\` / \`isGreaterThan\` / \`isGreater\`: \`>\` comparison.
- \`isLessOrEquals\` / \`isGreaterOrEquals\`: \`<=\` and \`>=\`.
- \`isIn\` / \`isNotIn\`: checks membership in \`state.arrays[arrayName]\`.
- \`isValid\` / \`isNotValid\` / \`isInValid\`: validates \`enum\` (default), \`boolean\`, \`number\`, or \`string\`.

### Sorting / Lexicographical Examples

:::if{var="s_posture" comesAfter="apple"}
The string ":var[s_posture]" comes alphabetically after "apple".
:::

:::if{var="s_posture" comesBefore="zebra"}
The string ":var[s_posture]" comes alphabetically before "zebra".
:::

## 2. Styling Directives

- \`:color[text]{hex="#123456"}\`
- \`:::color{name="gold"}\`
- \`:bgColor[badge]{hex="065f46"}\`
- \`:::border{css="2px solid #38bdf8"}\`

:::bgColor{hex="#1e293b"}
Single-paragraph container inside \`bgColor\` becomes a styled \`<p>\` tag.
:::
`,
  },
];
