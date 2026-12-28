# Redesigning the directives

Status: proposal, December 2026. Nothing here is built yet. The backlog tasks under the epic
"Redesign directives and migrate to the new syntax" track the work.

## Why

Plan B Extensions started as an internal add-on that filled gaps in Obsidian. It now does three
different jobs in one plugin, and two of its design choices get in the way:

- **Custom directives run vault JavaScript through `new Function`.** Obsidian's automated review
  reports that as an error, and NextWiki can't run it at all now that it doesn't allow `eval`.
- **Conditions have many attribute forms** (`flag=`, `var= is=`, `value= isIn=`, `expr=`, `cond=`),
  and the game checks such as `isWinning` are hard-coded into the condition engine.

The plan below keeps what users write simple, runs no code from vault files, and works the same
way in Obsidian and NextWiki.

## Three pieces

| Piece | What it covers | In NextWiki | In Obsidian |
| :--- | :--- | :--- | :--- |
| **Basic directives** | `:color`, `:badge`, `:property`, highlights, callout-like styling: directives that only turn a name and attributes into markup | Built in | A small plugin anyone can use |
| **State and conditionals** | `:::if`, `:::unless`, `:var`, expressions, the state inspector, `registerDirective()` and `registerHelper()` | Built in | A plugin with an API other plugins call |
| **Plan B asset workflow** | Approve, review and reject actions, Bases card links, asset and attempt data | A plugin app, optional | Its own plugin, optional |

The game checks (`isWinning`, `isCurrentScene`, `hasVisitedScene` and the rest) leave the core.
They become helpers, declared in a file or registered by a small plugin of your own (see
[Helpers](#helpers)).

The three pieces share one TypeScript core, as the code does today with `src/core`. The parser,
the expression checker and the declarative formats live there, so Obsidian, NextWiki and your
other project all read notes the same way.

## Basic directives: a declarative file

Most simple directives map a name and its attributes to an element and some classes. A file
describes that, and Plan B fills it in. Nothing in the file runs as code.

```yaml
# directives.yaml in the vault (path set in the plugin's settings)
color:
  element: span
  text: label                # the bracketed text
  class: "cd-color cd-color-{name}"
  attributes:
    name: { pattern: "^[a-z-]+$", default: "yellow" }

badge:
  element: span
  text: label
  class: "cd-badge cd-badge-{variant}"
  attributes:
    variant: { values: [info, success, warning, danger], default: info }

property:
  element: span
  text: { property: "{label}" }   # a frontmatter value, dotted paths allowed
  markdown: true
  attributes:
    default: {}
    sep: { default: ", " }
```

Rules that keep it safe:

- Values from attributes only reach class names and text, never raw HTML, `style` or event
  handlers. Each attribute can be limited by `pattern` or `values`.
- `text` is one of `label`, `{ property: ... }`, `{ var: ... }` or `{ expression: ... }`.
- Plan B's own basic directives ship in the same format, so there is one way to declare them.

## State and conditionals

### The new `if` syntax

```markdown
:::if{isCurrentScene(scn_town)}
The square is quiet tonight.
:::

:::unless{f_met_karina}
A stranger watches you from the bar.
:::

Karina looks up. :if[She smiles.]{s_posture == "honest"}
```

The braces hold one expression. A bare name means "is this true", so `{f_met_karina}` tests the
variable and `{isWinning}` calls a helper that takes no arguments.

**Parsing.** `remark-directive` reads braces as attributes (`key=value`, `#id`, `.class`), so on its
own it drops `:::if{isCurrentScene(scn_town)}` back to plain text. I checked this with the
versions this repository uses. Plan B already rewrites attribute blocks before parsing
(`normalizeDirectiveSyntax`). That step would also turn the braces of `if`, `unless` and any
directive registered as taking an expression into a single attribute:

```text
:::if{isCurrentScene(scn_town)}   ->   containerDirective  name="if"  attributes={ expr: "isCurrentScene(scn_town)" }
```

So every tool built on `remark-directive` sees one node shape: `attributes.expr` holds the
expression, which is the shape the `expr="..."` form produces today. Your other project has its
own parser and reads the braces directly (see [Your other project](#your-other-project)).

Other options, and why they come second:

- **The label:** `:::if[isCurrentScene(scn_town)]` parses with no rewrite, but inline `:if[...]`
  already uses the label for the shown text, so containers and inline would differ.
- **Always quoted:** `:::if{expr="..."}` needs no rewrite either, but it's longer and expressions
  with strings need escaped quotes. It only helps `remark-directive` tools, and your other project
  doesn't use it, so the brace form is the recommendation.

### Helpers

The expression language stays fixed: it's the checker in
[src/core/safeExpression.ts](../src/core/safeExpression.ts), which already refuses anything that
isn't on its list. New behaviour comes in as named helpers, and the checker only calls helpers that
were registered.

Simple helpers can be declared in a file, with no code:

```yaml
# helpers.yaml
isCurrentScene:
  args: [name]                       # scn_town arrives as the text "scn_town"
  equals: { property: current_scene, arg: 0 }
hasVisitedScene:
  args: [name]
  contains: { array: visited_scenes, arg: 0 }
isWinning:
  compare: { var: jury_health, op: ">=", value: 1 }
```

Anything more involved is registered in code by a plugin:

```ts
const planB = app.plugins.getPlugin('plan-b-state')?.api;
planB?.registerHelper('isWinning', {
  args: [],
  fn: (ctx) => Number(ctx.state.variables.jury_health ?? 0) >= 1,
});
```

- **Name arguments:** a helper can ask for an argument as a name (`args: [name]`), so
  `isCurrentScene(scn_town)` passes the text `scn_town` without quotes. Arguments marked `value`
  are evaluated as expressions. A quoted string works for either.
- **Bare names:** a helper with no arguments can be written without parentheses. If a variable
  and a helper share a name, the helper wins and the inspector shows a warning.
- **Helpers only read.** They get the state, the frontmatter and data files, and they can't change
  state. Writing state stays with buttons and the inspector.
- **Where code lives:** in Obsidian, a small plugin of your own; in NextWiki, a plugin app that
  registers its helpers through NextWiki's plugin API. Both are installed and trusted like any
  other plugin, unlike a vault file that runs without anyone noticing.

### Directives in code

`registerDirective(name, handler)` replaces `scripts/custom-directives.js`. The handler gets what
it gets today (kind, name, label, attributes, rendered children, state, frontmatter,
`evaluateCondition`, `evaluateExpression`, `renderMarkdown`, `updateState`). It comes from a
plugin instead of a vault file, so Plan B no longer needs `new Function`, which clears the last
error from Obsidian's review.

## How the pieces map

| | NextWiki | Obsidian |
| :--- | :--- | :--- |
| Basic directives | Built in, reads `directives.yaml` | `plan-b-directives` plugin, reads `directives.yaml` |
| State and conditionals | Built in, reads `helpers.yaml`; plugin apps call `registerHelper` and `registerDirective` | `plan-b-state` plugin with the same API; your own plugin calls it |
| Asset workflow | Plugin app | `plan-b-assets` plugin |
| Your game helpers | `helpers.yaml`, or a small plugin app | `helpers.yaml`, or a small plugin |

The plugin ids are placeholders. Splitting into separate Obsidian plugins is optional: one plugin
with three sections that can be turned off would also work, and is less to release.

## Migrating your notes

### Rewrites

| Today | New |
| :--- | :--- |
| `{flag="f_met_karina"}` | `{f_met_karina}` |
| `{var="s_posture" is="honest"}` | `{s_posture == "honest"}` |
| `{var="n_visits" isNot=3}` | `{n_visits != 3}` |
| `{var="n_visits" isGreaterThan=1}` | `{n_visits > 1}` |
| `{var="x" isTrue}` / `isFalse` | `{x == true}` / `{x == false}` |
| `{value="Karina Svea" isIn="metCharacters"}` | `{isIn("Karina Svea", metCharacters)}` |
| `{var="x" isValid="number"}` | `{isValid(x, "number")}` |
| `{expr="isWinning"}` | `{isWinning}` |
| `{expr="hasMetCharacter" value="Karina Svea"}` | `{hasMetCharacter("Karina Svea")}` |
| `{expr="isCurrentScene" value="scn_town"}` | `{isCurrentScene(scn_town)}` |
| `{expr="n_visits + 1 === 3"}` | `{n_visits + 1 === 3}` |
| `{cond="..."}` | `{...}` |

`isIn` already exists as an expression helper; its array argument becomes a name argument, so it
needs no quotes. `isValid` would be a new helper with the same checks as the attribute.

Today's attribute precedence rules (which operand wins when several are given) decide the
rewrite, and the script reports every directive where they had to pick.

### The script

`tools/migrate-directives.mjs`, using the same parser as the plugin:

1. **Dry run first.** It lists every `if`, `unless` and `var` directive by form, with file and line,
   and flags anything it can't rewrite.
2. **Exact edits.** It changes only the brace block of each directive, using the parser's source
   positions, so everything else in the file stays byte for byte the same.
3. **Checks.** For each rewritten directive it evaluates the old and the new condition against the
   note's own state, and against a few states that flip each variable, and reports any difference.
4. **Safe to run.** It refuses to start unless the vault is a clean Git checkout, so the result is a
   reviewable diff.

### Order

1. Release Plan B with the new syntax while still reading the old forms, with a notice in the
   inspector for each old form.
2. Update your other project to read both forms (see below).
3. Run the script on your vault, review the diff and commit it.
4. A release or two later, drop the old forms.

Your `scripts/custom-directives.js`, if you use one, moves by hand: simple entries into
`directives.yaml`, the rest into a small plugin.

### Your other project

It has its own parser: it reads a note into a mostly linear tree of nodes, then evaluates the
nodes into text spans to render. So `remark-directive`'s limits don't apply to it, and the brace
form is the simpler one for it to read. The quoted `{expr="..."}` form only helps tools built on
`remark-directive`, and this project would still have to evaluate the expression either way.

What its parser needs:

1. **Read the braces of `if`, `unless` and `var` as one expression.** Take everything between the
   opening `{` and its matching `}` as text, skipping quoted strings, parentheses and nested
   braces, and store it on the node as the expression. Other directives keep reading braces as
   attributes.
2. **Keep the old forms for a while.** If the braces hold `key=value` pairs, it reads them as
   today. This lets it run before and after the vault is migrated.

What its evaluator needs:

1. **The expression language.** Names, numbers, strings, `true`/`false`/`null`, comparisons,
   `&& || !`, `?:`, property access and helper calls. The plan adds a short grammar for this
   subset to the shared package, so this project can implement it in its own language if it isn't
   JavaScript, or call the shared checker if it is.
2. **Helpers.** It can read `helpers.yaml` directly, since those helpers are data, not code. That
   is a good reason to declare your game helpers (`isCurrentScene`, `hasVisitedScene`, `isWinning`)
   there rather than in a plugin: every tool then gets them for free. Helpers written in code only
   exist where that plugin runs, so this project would need its own copy of each.
3. **Bare names and name arguments.** A bare name calls a helper with no arguments if one exists,
   and otherwise tests the variable. A helper's name arguments arrive as text.

A shared set of test cases keeps the tools in agreement: a JSON file of conditions, states and
expected results that Plan B, NextWiki and this project all run.

Order for this project: add the brace reading and the evaluator while keeping the old forms,
check it against the shared test cases, then migrate the vault.

## Asset workflow

The research task "Research data files for the asset workflow" holds the notes from this
discussion: one JSON or CSV file per asset item, approve buttons that update it, what Obsidian
Bases allows, and a query code block over JSON and CSV as the fallback.
