# Plan B Extensions for Obsidian

An Obsidian plugin for writing notes that react to state. Keep variables in a note's frontmatter, show or hide text based on them, and change them live in a sidebar to see how the note reads in each case. It was built for drafting branching stories for the Plan B visual novel engine.

- **Conditional text:** show or hide words, paragraphs or whole sections with `:if` and `:unless`.
- **Inline values:** display variables, flags, expressions and frontmatter properties in your prose.
- **State Inspector:** edit a note's variables in the sidebar and watch the note update, without touching the file until you save.
- **Styling and annotations:** colors, borders, badges, callouts, dialogue blocks, comments and TODOs.
- **Custom directives:** add your own in a JavaScript file in your vault.
- **Asset review:** approve, reject and annotate Plan B asset attempts from their notes or from Bases cards.

Directives work in both Reading View and Live Preview. The same plugin also runs in [NextWiki](https://github.com/headhunter45/NextWiki), a markdown wiki for Nextcloud; see [In NextWiki](#in-nextwiki).

## Quick start

```markdown
---
state:
  variables:
    f_met_karina: true
    n_visits: 2
    s_posture:
      value: honest
      options: [honest, cheap]
    arrays:
      metCharacters: [Karina Svea, Sean Gaye]
---

You have been here :var[n_visits] times.

:::if{flag="f_met_karina"}
Karina looks up as you walk in. :if[She smiles.]{var="s_posture" is="honest"}
:::

:::unless{flag="f_met_karina"}
A stranger looks up as you walk in.
:::
```

Open the **State Inspector** in the right sidebar, turn `f_met_karina` off, and the second passage replaces the first.

## State

State lives under the `state` key in frontmatter. You can change the key in settings.

| Section | Holds |
| :--- | :--- |
| `variables` | Booleans, numbers, strings, and enums written as `{ value, options }` |
| `variables.arrays` | Named lists, for membership checks. `state.arrays` also works. |
| `data` | Any nested data you want to read from expressions |

An enum behaves like its current `value` everywhere except `isValid`, which checks the value against `options`.

## Directive syntax

| Form | Syntax | Use for |
| :--- | :--- | :--- |
| Inline | `:name[text]{attributes}` | Part of a sentence |
| Leaf | `::name[text]{attributes}` | A single line of its own |
| Container | `:::name{attributes}` … `:::` | One or more blocks |

To nest containers, give the outer one more colons. Each closing fence must match its opening fence:

```markdown
::::if{flag="f_met_karina"}
Karina slides a folder across the desk.

:::if{var="n_visits" isGreaterThan=1}
"Back again?"
:::
::::
```

Attributes can be separated by spaces or commas, and simple values don't need quotes.

## Conditions

`:if` shows its content when the condition is true, and `:unless` when it is false. Start with something to test:

| Attribute | Tests |
| :--- | :--- |
| `flag="name"` | Whether a variable is truthy |
| `var="name"` | A variable's value |
| `value="literal"` | A literal value |
| `expr="..."` | An expression or a built-in check |

With `var` or `value`, add an operator. Without one, the value is tested for truthiness.

| Operator | Meaning |
| :--- | :--- |
| `is`, `isNot` | Equal, not equal |
| `isTrue`, `isFalse` | Boolean checks |
| `isLessThan`, `isLessOrEquals` | Less than, less than or equal |
| `isGreaterThan`, `isGreaterOrEquals` | Greater than, greater than or equal |
| `comesBefore`, `comesAfter` | Same as `isLessThan` and `isGreaterThan`; reads better for text |
| `isIn`, `isNotIn` | Whether a named array contains the value |
| `isValid`, `isNotValid` | Whether the value is a valid `enum` (default), `boolean`, `number` or `string` |

```markdown
:if[You know her already.]{value="Karina Svea" isIn="metCharacters"}

:if[Third time lucky.]{expr="n_visits + 1 === 3"}
```

If a directive has conflicting attributes, the plugin picks one by a fixed order and logs a warning.

### Expressions

Expressions are written like JavaScript but don't run as JavaScript: the plugin reads them itself, so they can only see the note's state. They can use:

- Variables by name, such as `n_visits`, plus `variables`, `arrays` and `data`
- Numbers, strings, template strings, `true`, `false`, `null`, arrays and objects
- `+ - * / % **`, comparisons, `&& || ?? !`, `?:`, `.`, `[]` and `?.`
- The helpers `flag`, `num`, `str`, `getVar`, `isIn`, `hasItem` and `hasMet`
- Common string, number and array methods such as `includes`, `toUpperCase`, `join` and `toFixed`, and `Math`
- Arrow functions for array methods, such as `arrays.inventory.some(item => item === "lamp")`

Anything else, such as assignments or reaching `window`, is reported as an expression error. Because nothing is evaluated as code, expressions also work where a page doesn't allow `eval`, such as in NextWiki on Nextcloud 35.

### Built-in checks

These names can be used as `expr`. Checks that need an argument take it from `value`, for example `{expr="hasMetCharacter" value="Karina Svea"}`.

| Check | Reads |
| :--- | :--- |
| `isWinning`, `isLosing`, `isJuryHung` | `jury_health`: at least 1, at most -1, or in between |
| `isScoreAbove`, `isScoreBelow`, `isScoreEqual` | `score` |
| `isCurrentScene` | `current_scene` |
| `hasVisitedScene` | `visited_scenes` array |
| `hasMetCharacter` | `met_characters` array |
| `hasInventoryItem` | `inventory` array |
| `hasHadConversation` | `completed_conversations` array |
| `willTestify` | `will_testify` array |
| `hasCompletedRoute` | `completed_routes` array |

The checks, variables and arrays can also be written in camelCase or snake_case, such as `has_met_character` and `metCharacters`.

## Showing values

| Directive | Shows |
| :--- | :--- |
| `:var[n_visits]` | A variable's current value |
| `:var{expr="n_visits * 2"}` | The result of an expression |
| `:flag[f_met_karina]` | The flag's name with TRUE or FALSE |
| `:property[title]` | A frontmatter property, rendered as Markdown |

`:property` accepts dotted paths such as `:property[author.name]`. It also takes `default` for missing values, `sep` for joining lists, and `raw="true"` to skip Markdown rendering.

## Styling and annotations

| Directive | Example |
| :--- | :--- |
| Text color | `:color[danger]{name="crimson"}` |
| Background | `:background[noted]{hex="#fde047"}` |
| Border | `:border[boxed]{css="1px solid gray" radius="4px"}` |
| Badge | `:badge[New]{variant="success"}` |
| Comment | `:comment[this line]{message="Too formal?"}` |
| TODO | `:todo[Rewrite the ending]{message="Before RC1"}` |

- `color` and `background` accept `hex`, `name` or `css`.
- Badge variants are `info`, `success`, `warning`, `danger` and `purple`.
- Most directives also accept `color`, `background`, `border`, `radius`, `padding` and `margin`. Badges only take `padding` and `margin`, and comments and TODOs ignore `color` and `background`.

Block directives:

```markdown
:::callout{type="warning" title="Continuity"}
Karina can't know about the letter yet.
:::

:::dialogue{speaker="Karina" mood="annoyed"}
You're late.
:::

:::choice{flag="f_met_karina" label="Introduce yourself"}
She holds out a hand.
:::
```

- **`callout`** types are `info`, `success`, `warning` and `danger`.
- **`choice`** adds a button that changes a variable and saves it to frontmatter: it flips a boolean, moves an enum to its next option, or saves the live value of anything else. The note updates right away, and your other live edits are kept.

## State Inspector

The State Inspector opens in the right sidebar and follows the active note. It lists every variable and array with a control to match its type, and lets you add or delete them.

Edits are **live** only: open notes update immediately but the file doesn't change. From there you can save the live values to frontmatter, or reset to what's in the file.

## Live Preview

- Text inside directives stays editable, and the raw syntax appears when your cursor is on it.
- Hidden `:if` and `:unless` content collapses to a marker showing the result.
- Unclosed containers and stray closing fences are flagged.
- Directives inside inline code are left alone.

## Custom directives

Create `scripts/custom-directives.js` in your vault and export an object of handlers. They are added to the built-in directives, and one with the same name replaces the built-in. The file reloads when you save it in Obsidian.

```js
export default {
  // :highlight[important text]{color="#fde047"}
  highlight: ({ label, children, attrs }) =>
    React.createElement(
      'mark',
      { style: { backgroundColor: attrs.color || 'gold' } },
      children || label
    ),
};
```

`React` is provided. The file can't import other modules and must be plain JavaScript, not JSX or TypeScript.

Each handler receives:

| Property | Description |
| :--- | :--- |
| `kind`, `name` | `text`, `leaf` or `container`, and the directive's name |
| `label`, `attrs` | The bracketed text and the attributes |
| `children`, `rawChildren` | Rendered content, and the underlying Markdown nodes |
| `state`, `frontmatter` | The live state and the note's frontmatter |
| `evaluateCondition(spec)` | Tests an attributes object or an expression |
| `evaluateExpression(expr)` | Returns an expression's value |
| `renderMarkdown(text)` | Renders a Markdown string |
| `updateState((saved, live) => next)` | Writes new state to frontmatter and shows the changes |

> [!WARNING]
> Custom directives run as JavaScript inside Obsidian. Only use scripts you trust.

## Asset review

This part is specific to the Plan B asset workflow and relies on two kinds of note, identified by frontmatter:

| `document_type` | Properties used |
| :--- | :--- |
| `asset/item` | `asset_id`, `approved_attempt_id` |
| `asset/attempt` | `asset_id`, `attempt_id`, `status`, `description`, `notes` |

**On attempt notes**, Reading View adds a toolbar above the first level 2 heading. It shows the attempt's status and has buttons to approve, mark as reviewed, or reject it, and to undo each of those. The description and notes appear below, and clicking either heading opens a Markdown editor with a preview.

Approving an attempt records it on the asset's `asset/item` note, so each asset has one approved attempt. Rejecting the approved attempt also clears the approval.

**On Bases cards**, the same actions are available through links:

```text
obsidian://planb-asset?op=approve&asset=<asset_id>&attempt=<attempt_id>
```

`op` can be `approve`, `unapprove`, `review`, `unreview`, `reject`, `restore`, `edit-notes` or `edit-description`. On cards that contain one of these links, the 📝 Notes and 📝 Description labels also open the editor.

## Settings

| Setting | Default |
| :--- | :--- |
| Custom directives file path | `scripts/custom-directives.js` |
| Frontmatter state root key | `state` |

## In NextWiki

The `nextwiki/` folder holds a second adapter that runs the same directives, state, Live Preview, State Inspector and asset review in NextWiki. Each GitHub release has it as `plan-b-extensions-nextwiki-<version>.zip`. A Nextcloud admin unpacks it and installs the folder:

```bash
unzip plan-b-extensions-nextwiki-<version>.zip
php occ nextwiki:plugin:install plan-b-extensions-nextwiki
```

To build it from source instead, run `yarn build:nextwiki` and install `nextwiki/dist`.

Differences from Obsidian:

- Editors save state to frontmatter on the working copy. On a published page, a reader's changes stay in their browser, since nothing changes for readers until the next publish.
- Asset review changes land in the working copy, so an approval reaches readers once the item and attempt notes are published.
- The custom directives file loads only after an editor approves that exact version in the wiki settings.
- The state key (`state`) and the custom directives path (`scripts/custom-directives.js`) aren't configurable in the wiki yet.

[nextwiki/README.md](nextwiki/README.md) has the details.

## Install from source

The plugin needs Obsidian 1.5.0 or later. Building it needs Node.js 24 (the version in `.nvmrc`) and Yarn through Corepack.

```bash
yarn install
cp .env.example .env
```

Set `OBSIDIAN_VAULT` in `.env` to your vault folder, then build and install:

```bash
yarn deploy:obsidian
```

In Obsidian, go to **Settings → Community plugins** and enable **Plan B Extensions**. After later deploys, turn the plugin off and on again to load the new version.

To install by hand, run `yarn build` and copy the files in `obsidian/dist/` to `<vault>/.obsidian/plugins/plan-b-extensions/`.

Versions before 0.1.1 used the folder `obsidian-plan-b-extensions`. To keep your settings, rename that folder to `plan-b-extensions` before installing the new version.

## Development

| Command | Does |
| :--- | :--- |
| `yarn build` | Builds the plugin into `obsidian/dist/` and `nextwiki/dist/` |
| `yarn build:nextwiki` | Builds only the NextWiki plugin |
| `yarn typecheck` | Checks types |
| `yarn test` | Runs the tests |
| `yarn lint` | Checks the code against Obsidian's plugin guidelines, as the community directory's review does |
| `yarn deploy:obsidian` | Builds, then copies the plugin into your vault |

- `src/core/` holds the directives, conditions, state parsing and Markdown compiler, with no dependency on Obsidian.
- `src/components/` holds the State Inspector.
- `src/assets/` holds the asset review dialog and action bar, shared by both apps. The review rules are in `src/core/assetActions.ts`.
- `obsidian/` holds the Obsidian plugin: Reading View, Live Preview, settings and asset review.
- `nextwiki/` holds the NextWiki plugin. `nextwiki/nextwiki.d.ts` is NextWiki's plugin interface, copied from NextWiki.

The plugin's version comes from Git tags. [AGENTS.md](AGENTS.md) covers versions, the changelog and releases, and [docs/obsidian-community-release.md](docs/obsidian-community-release.md) covers listing the plugin in Obsidian's community plugins.

Edit styles in `src/core/directives.css`. The build overwrites `obsidian/styles.css` with it.

[PLAN_OBSIDIAN_STATE_DIRECTIVES.md](PLAN_OBSIDIAN_STATE_DIRECTIVES.md) is the original design document. Some details have changed since it was written.

## License

[MIT](LICENSE) © 2026 Tom Hicks <headhunter3@gmail.com>
