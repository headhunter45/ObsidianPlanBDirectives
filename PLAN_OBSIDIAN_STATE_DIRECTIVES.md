# Architecture and Specification: Obsidian Custom Directives Plugin

This document outlines the architecture, frontmatter data model, directive syntax, styling directives, execution context API, shared core library, live inspector UI, and installation guide for the Obsidian Custom Directives plugin and its companion playground in Experiments/mdx-preview.

---

## 1. YAML Frontmatter Specification

The frontmatter stores the document baseline configuration, data tree, variables, and arrays under a root namespace key (`state:` or the plugin name):

```yaml
---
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
      empty_folder: null
  variables:
    f_handoff_done: true
    f_knows_secret_a: true
    f_knows_secret_b: true
    f_knows_secret_c: true
    f_karina_revealed: true
    f_karina_decides: true
    f_karina_refuses: true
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
```

### 1.1 Sections and Type Semantics

1. **`data`**:
   - Arbitrary object tree.
   - Holds configuration defaults, nested settings, or project-specific metadata.
   - Accessible across all directives through `context.state.data`.

2. **`variables`**:
   - Primary reactive key-value variable store.
   - Supported scalar types:
     - **Boolean / Flag**: `true` or `false`.
     - **Number**: Integers or floating-point numbers.
     - **String**: Text strings.
     - **Enum Object**:
       ```yaml
       s_posture:
         value: "honest"
         options:
           - "honest"
           - "cheap"
       ```
       - **Evaluation Rule:** When evaluated in conditions or variable lookups, the enum is treated as the primitive type of its `value` property (`string`, `number`, etc.).
       - **Validation Rule:** Checked through `isValid` or `isNotValid`, which tests whether `value` exists in `options`.

3. **`arrays`**:
   - Stored under `state.variables.arrays` (or root `state.arrays`).
   - Object mapping array names to lists of scalar elements (`boolean`, `number`, `string`, or enum values).
   - Target for `isIn` and `isNotIn` predicates.

---

## 2. Condition and Expression Directives Specification

Conditions are authored declaratively using attribute key-value pairs without requiring raw JavaScript syntax in simple documents.

### 2.1 Shorthand Flag Directives
- **Syntax:** `:::if{flag="f_handoff_done"}` or `:if[content]{flag="f_handoff_done"}`
- **Semantics:** Evaluates to `true` if the variable is truthy and `false` if falsy.
- **Inverse:** `:::unless{flag="f_handoff_done"}`

### 2.2 Relational and Equality Comparisons (`var` / `value` + Operator)

Directives accept a primary operand (`var` or `value`) and a second attribute specifying the test operator and expected value:

| Attribute 1 (Left Operand) | Attribute 2 (Operator and Right Operand) | Example | Semantic Check |
| :--- | :--- | :--- | :--- |
| `var="<name>"` | `is="<val>"` | `:::if{var="s_firm_name", is="The Big Legal Law Offices"}` | `variables[name] === val` |
| `var="<name>"` | `isNot="<val>"` | `::if{var="s_posture", isNot="cheap"}` | `variables[name] !== val` |
| `value="<literal>"` | `is="<val>"` | `:::if{value="7", is="7"}` | `literal === val` |
| `var="<name>"` | `isLessThan="<val>"` | `:::if{var="n_times_talked_to_bubba", isLessThan=3}` | `left < val` (numeric or string sort) |
| `var="<name>"` | `comesBefore="<val>"` | `:::if{var="s_firm_name", comesBefore="Z"}` | Alias for `isLessThan` |
| `var="<name>"` | `isLessOrEquals="<val>"` | `:::if{var="n_times_talked", isLessOrEquals=2}` | `left <= val` |
| `var="<name>"` | `isGreaterThan="<val>"` | `:::if{var="n_times_talked", isGreaterThan=1}` | `left > val` |
| `var="<name>"` | `comesAfter="<val>"` | `:::if{var="s_firm_name", comesAfter="A"}` | Alias for `isGreaterThan` |
| `var="<name>"` | `isGreaterOrEquals="<val>"` | `:::if{var="n_times_talked", isGreaterOrEquals=2}` | `left >= val` |

### 2.3 Membership Checks (`isIn` / `isNotIn`)
- **`isIn="<arrayName>"`**: Checks whether the left operand (`var` or `value`) exists in `arrays[arrayName]`.
  ```markdown
  :::if{value="Karina Svea", isIn="metCharacters"}
  You recognize Karina from your earlier meeting.
  :::
  ```
- **`isNotIn="<arrayName>"`**: Negated array inclusion check.

### 2.4 Validity Checks (`isValid` / `isNotValid`)
- Evaluates whether a variable holds a valid value:
  - If the target is an Enum: checks if `value` exists inside `options`.
  - Optional explicit type check: `{var="my_var", isValid="number"}` verifies that the type is numeric.
  ```markdown
  :::if{var="s_posture", isValid="enum"}
  Valid posture selected.
  :::
  ```

### 2.5 Deterministic Conflict Resolution Ladder and Warning Logging
When conflicting attributes are passed in a directive, the engine applies a repeatable priority ladder and logs a structured warning notice:

1. **Left Operand Precedence**: `var` -> `value` -> `flag`
   - If both `var="x"` and `value="y"` are provided, `var="x"` is selected.
   - Warning logged: `[Condition Warning] Multiple left operands specified in :if (found: var, value). Using 'var="x"' and ignoring 'value'.`
2. **Operator Precedence**:
   `is` -> `isNot` -> `comesBefore` / `isLessThan` -> `isLessOrEquals` -> `comesAfter` / `isGreaterThan` -> `isGreaterOrEquals` -> `isIn` -> `isNotIn` -> `isValid` -> `isNotValid`
   - If both `is="foo"` and `isLessThan=5` are present, `is="foo"` is selected.
   - Warning logged: `[Condition Warning] Conflicting operators specified in :if (found: is, isLessThan). Using 'is="foo"' and ignoring 'isLessThan'.`

---

## 3. Styling Directives (`color`, `bgColor`, `border`)

Styling directives format text or blocks without raw HTML tags or inline CSS style blocks.

### 3.1 Directive Types and HTML Tag Resolution
The emitted HTML element is determined dynamically by `node.type` and child content:
1. **Text Directive (`:color[text]{...}`)**:
   - Emits a `<span>`.
2. **Container Directive (`:::color{...}`)**:
   - **Paragraph (`<p>`)**: Emitted if all children are phrasing or inline elements (text, links, bold, inline code).
   - **Division (`<div>`)**: Emitted if children contain block-level elements (headings, blockquotes, lists, child containers).

### 3.2 Supported Attributes and Validation
- **`hex="<value>"`**:
  - Accepts `#123456`, `#abc`, `123456`, or `abc`.
  - Normalizes with a leading `#`.
  - Validates format through `/^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/`.
  - If invalid: emits a notice warning to the logger and omits the property.
- **`name="<colorName>"`**:
  - Accepts CSS color names (such as `crimson`, `navy`, or `forestgreen`).
  - Escaped against injection before application.
- **`css="<cssValue>"` / `color="<val>"`**:
  - Accepts valid CSS values (`rgba(...)`, `hsl(...)`, `var(--...)`).
  - Escaped before application.

### 3.3 Style Family
- **`:color` / `:::color`**: Sets CSS `color`.
- **`:bgColor` / `:::bgColor`**: Sets CSS `backgroundColor` with identical tag resolution (`span`, `p`, or `div`).
- **`:border` / `:::border`**: Sets CSS `border` after sanitization.

---

## 4. Directive Execution Context API

User-defined directives (loaded from a standalone `.js` or `.ts` file) receive a normalized context:

```typescript
export interface DirectiveContext {
  kind: 'text' | 'leaf' | 'container';
  node: any; // Raw MDAST node
  name: string;
  label?: string; // Bracketed text e.g. :directive[label]{...}
  attrs: Record<string, string>;
  state: StateType; // Working copy of state
  frontmatter: Record<string, any>;
  children?: React.ReactNode;
  rawChildren?: any[];

  // Evaluators
  evaluateCondition: (expr: ConditionSpec | string) => boolean;
  evaluateExpression: (expr: string) => any;

  // State Mutation
  // Saves a new baseline default state and applies what changed to liveState,
  // keeping unrelated live edits.
  updateState: (
    reducer: (defaultState: StateType, liveState: StateType) => StateType
  ) => void;
}
```

---

## 5. Shared Core Library and Project Architecture

To enable identical functionality across the Web UI and the Obsidian Plugin, the codebase is structured around a decoupled core library. This allows extracting the core library and plugin to a separate repository with full git history later.

```text
Experiments/mdx-preview/
|-- package.json                   # Root package (scripts: dev, build, build:obsidian)
|-- .yarnrc.yml                    # Yarn Berry (node_modules linker)
|-- README.md                      # Documentation and getting started
|-- PLAN_OBSIDIAN_STATE_DIRECTIVES.md # This specification
|
|-- src/
|   |-- core/                      # [SHARED CORE LIBRARY]
|   |   |-- types.ts               # State, enum, condition, directive AST definitions
|   |   |-- stateParser.ts         # Frontmatter parser and enum normalizer (.value)
|   |   |-- conditionEngine.ts     # Declarative condition evaluator with precedence ladder
|   |   |-- stylingDirectives.ts   # color, bgColor, border tag resolution and hex validator
|   |   |-- defaultDirectives.ts   # Built-in if, unless, color, bgColor, border, var, flag
|   |   \-- markdownCompiler.ts    # Unified / remark-directive / AST compiler pipeline
|   |
|   |-- components/                # [WEB UI COMPONENTS]
|   |   |-- DocEditor.tsx          # CodeMirror with custom SearchReplaceBar
|   |   |-- DocPreview.tsx         # Live dynamic preview with ErrorBoundary
|   |   |-- StateInspectorDock.tsx # Collapsible Right-Side Dock (replaces floating window)
|   |   |-- DirectivesPanel.tsx    # Bottom panel for custom directive scripting
|   |   \-- SearchReplaceBar.tsx   # Search and Replace toolbar
|   |
|   |-- App.tsx                    # Web UI Root orchestrator
|   \-- main.tsx                   # Web client entrypoint
|
\-- obsidian/                      # [OBSIDIAN EXTENSION PACKAGE]
    |-- manifest.json              # Obsidian plugin metadata (id, name, version)
    |-- main.ts                    # Obsidian Plugin entry (Markdown post-processor and view)
    |-- StateInspectorLeaf.ts      # Obsidian ItemView rendered in the Right Sidebar leaf
    |-- settings.ts                # Settings tab with default vault script path
    |-- styles.css                 # Plugin styling matching Obsidian theme CSS variables
    \-- esbuild.config.mjs         # Build script compiling to obsidian/dist/main.js
```

### 5.1 Clean Separation for Future Extraction
All domain logic, AST transformation, condition precedence, and styling rules live in `src/core/`. Neither `src/core/` nor `obsidian/` depend on Web UI specific state. This ensures:
- The core library can be published as an npm package or moved to a standalone repository with full git history.
- The Obsidian extension bundles `src/core/` directly through esbuild.
- The Web App consumes `src/core/` directly through Vite.

---

## 6. Live State Inspector UI (Right-Side Dock, No Tabs)

Replaces the floating draggable window with a collapsible right-side dock. This matches Obsidian's native right sidebar leaf architecture:

```text
+-----------------+----------------------+------------------------+
|   MDX Editor    |   Rendered Preview   |  State Inspector Dock  |
|                 |                      |  (Hidden by default)   |
|                 |                      |                        |
|                 |                      |  [X] f_handoff_done    |
|                 |                      |  [-] n_talked_to_bubba |
|                 |                      |  [v] s_posture: honest |
|                 |                      |  [+] arrays: metChars  |
|                 |                      |  [Save] [Reset]        |
+-----------------+----------------------+------------------------+
```

### 6.1 UI Behavior
- **Hidden by default**: Toggled through the top header button (`State Inspector`), shortcut (`Mod+Shift+S`), or ribbon icon.
- **No Tabs**: Displays all variables, enums, and arrays in a unified, single-scroll vertical flat list.
- **Two-Tier State**:
  1. **Working State (Live)**: Changes update the rendered preview immediately.
  2. **Saved State (Default)**: Persisted back to the markdown YAML frontmatter when clicking **Save to Frontmatter**.
  3. **Reset Button**: Restores the live state back to the saved frontmatter baseline.
- **Inferred Input Controls**:
  - Flags / Booleans: Toggle switch.
  - Numbers: Number input with `-` and `+` steppers.
  - Enums (`{ value, options }`): Dropdown select populated from `options`.
  - Arrays: Chip list with quick Add and Remove.
  - Strings: Textbox input.

---

## 7. Obsidian Plugin Specification (`custom-directives`)

### 7.1 Plugin Metadata
- **Plugin ID**: `custom-directives`
- **Plugin Name**: `Custom Directives`
- **Min App Version**: `1.5.0`
- **Default Vault Script Path**: `scripts/custom-directives.js`
  - Users can configure this in plugin settings to point to any JavaScript file in the vault exporting custom directives.

### 7.2 Implementation Phases
1. **Phase 1 (Initial Target)**:
   - **Reading View**: Intercepts markdown through `this.registerMarkdownPostProcessor(...)`.
   - **Right Sidebar View**: Registers `StateInspectorLeaf` as a native Obsidian `ItemView` in the right leaf.
   - **Settings Tab**: Vault path configuration for `scripts/custom-directives.js`.
   - **Frontmatter Sync**: Reads note frontmatter using Obsidian's `MetadataCache` and writes updates back using `app.fileManager.processFrontMatter(...)`.
2. **Phase 2 (Follow-on Plan)**:
   - **Live Preview Support**: Implement CodeMirror 6 ViewPlugin / WidgetType decorations to render directives inline inside Obsidian's live editing mode.

---

## 8. Detailed Installation Guide for Obsidian

Before the plugin is approved and submitted to the official Obsidian Community Plugins registry, users can install and run it using the following manual methods.

### 8.1 Method 1: Manual Installation (Pre-Approval)

1. **Build the Plugin Bundle**:
   In the repository directory, run:
   ```bash
   yarn install
   yarn build:obsidian
   ```
   This generates the distribution bundle in `obsidian/dist/` containing:
   - `main.js`
   - `manifest.json`
   - `styles.css`

2. **Locate Your Obsidian Vault Directory**:
   Open Obsidian, click the **Settings** gear icon in the lower left corner. Under **General**, find your vault path on disk.

3. **Open the Obsidian Plugins Folder**:
   Navigate to the hidden `.obsidian` configuration folder in your vault root:
   - On macOS: `<vault-root>/.obsidian/plugins/` (press `Cmd + Shift + .` in Finder to view hidden folders).
   - On Windows: `<vault-root>\.obsidian\plugins\`
   - On Linux: `<vault-root>/.obsidian/plugins/`
   If the `plugins` folder does not exist, create it.

4. **Create the Plugin Directory**:
   Create a new directory inside `plugins` named `obsidian-plan-b-extensions`:
   ```bash
   mkdir -p "<vault-root>/.obsidian/plugins/obsidian-plan-b-extensions"
   ```

5. **Copy the Build Artifacts**:
   Copy the three output files into that folder:
   ```bash
   cp obsidian/dist/main.js "<vault-root>/.obsidian/plugins/obsidian-plan-b-extensions/"
   cp obsidian/dist/manifest.json "<vault-root>/.obsidian/plugins/obsidian-plan-b-extensions/"
   cp obsidian/dist/styles.css "<vault-root>/.obsidian/plugins/obsidian-plan-b-extensions/"
   ```

   Steps 3 to 5 can be automated: copy `.env.example` to `.env`, set `OBSIDIAN_VAULT` to your vault folder, and run `yarn deploy:obsidian`.

6. **Enable Community Plugins in Obsidian**:
   - In Obsidian, open **Settings** -> **Community plugins**.
   - If **Restricted mode** is on, click **Turn on community plugins**.
   - Under **Installed plugins**, click **Check for updates** or the reload refresh icon.
   - You will see **Plan B Extensions** in the list.
   - Toggle the switch to **ON** to enable the plugin.

7. **Verify Setup**:
   - Click the ribbon icon on the left to toggle the **State Inspector** view in the right sidebar.
   - Open a note with `state:` frontmatter and switch to Reading View (`Cmd + E` or `Ctrl + E`). The custom directives will render dynamically.

### 8.2 Method 2: Testing via the BRAT Plugin

For reviewers testing from a GitHub repository prior to registry inclusion:
1. Install the **BRAT** plugin (Beta Reviewers Auto-update Tester) from the Obsidian Community Plugins directory.
2. In Obsidian settings under **BRAT**, click **Add Beta plugin**.
3. Enter the GitHub repository URL.
4. BRAT will automatically fetch `manifest.json`, `main.js`, and `styles.css` into your `.obsidian/plugins/` directory and enable the plugin.

---

## 9. Implementation Stages (When Coding Begins)

1. **Stage 1: Core Library Foundation (`src/core/`)**:
   - Define `src/core/types.ts`, `stateParser.ts`, and normalize frontmatter `state:` with transparent enum `.value` resolution.
2. **Stage 2: Condition Engine and Precedence**:
   - Implement `conditionEngine.ts` supporting `is`, `isNot`, `comesBefore`, `isLessThan`, `isIn`, `isValid` with repeatable conflict warnings.
3. **Stage 3: Styling Directives**:
   - Implement `color`, `bgColor`, and `border` with node-type auto-detection (`span` vs `p` vs `div`) and hex validation.
4. **Stage 4: Web UI Integration**:
   - Update `App.tsx` to use the shared core library. Replace the floating window with `StateInspectorDock.tsx`.
5. **Stage 5: Obsidian Extension and Build Script**:
   - Implement `obsidian/main.ts`, `StateInspectorLeaf.ts`, `settings.ts`, and `esbuild.config.mjs` with `yarn build:obsidian`.
6. **Stage 6: Follow-on (Phase 2)**:
   - Live Preview support using CodeMirror 6 decorations in Obsidian.
