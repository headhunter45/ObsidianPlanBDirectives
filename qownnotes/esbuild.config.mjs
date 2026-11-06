import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.join(__dirname, 'dist');

fs.mkdirSync(distDir, { recursive: true });

const entryPoint = path.join(__dirname, 'qownnotes-bridge.ts');
const yamlLitePath = path.join(__dirname, 'yaml-lite.ts');

async function bundleBridgeJs() {
  try {
    const esbuildMod = await import('esbuild');
    const esbuild = esbuildMod.default || esbuildMod;
    const result = await esbuild.build({
      entryPoints: [entryPoint],
      bundle: true,
      format: 'iife',
      globalName: 'CustomDirectivesCore',
      target: 'es2017',
      alias: {
        yaml: yamlLitePath,
      },
      write: false,
      logLevel: 'info',
      sourcemap: false,
      treeShaking: true,
    });
    return result.outputFiles[0].text;
  } catch {
    const fallbackBinary = path.resolve(
      __dirname,
      '../../../Editor/App/node_modules/@esbuild/darwin-arm64/bin/esbuild'
    );
    return execFileSync(
      fallbackBinary,
      [
        entryPoint,
        '--bundle',
        '--format=iife',
        '--global-name=CustomDirectivesCore',
        '--target=es2017',
        `--alias:yaml=${yamlLitePath}`,
        '--tree-shaking=true',
      ],
      { encoding: 'utf8' }
    );
  }
}

const bundledJs = await bundleBridgeJs();

const qmlContent = `import QtQml 2.0
import QOwnNotesTypes 1.0

/**
 * Custom Directives & State Inspector Addon for QOwnNotes
 *
 * Supports:
 * - YAML frontmatter state (\`state.data\`, \`state.variables\`, \`state.arrays\`)
 * - Container directives (\`:::if\`, \`:::unless\`, \`:::color\`, \`:::bgColor\`, \`:::border\`, \`:::comment\`, \`:::todo\`, \`:::callout\`, \`:::dialogue\`)
 * - Inline & leaf directives (\`:if\`, \`:unless\`, \`:var\`, \`:flag\`, \`:color\`, \`:bgColor\`, \`:border\`, \`:comment\`, \`:todo\`, \`:badge\`)
 * - User-defined custom directives via an external JS file (e.g. \`scripts/custom-directives.js\`) or inline JS in Script Settings
 * - Interactive State Inspector in the QOwnNotes Scripting Dock Panel + toolbar/menu actions to toggle flags, edit variables/arrays, reset live state, or persist live state to YAML frontmatter.
 */
QtObject {
    property string customDirectivesFile: "scripts/custom-directives.js"
    property string inlineCustomDirectivesJs: ""
    property string frontmatterRootKey: "state"

    property var settingsVariables: [
        {
            "identifier": "customDirectivesFile",
            "name": "Custom Directives JS File Path",
            "description": "Relative path from the note folder (or absolute path) to an optional custom-directives.js file.",
            "type": "string",
            "default": "scripts/custom-directives.js"
        },
        {
            "identifier": "inlineCustomDirectivesJs",
            "name": "Inline Custom Directives JS (Optional)",
            "description": "Optional inline JavaScript (export default { myDirective: (ctx) => ... }) to define custom directives without an external file.",
            "type": "text",
            "default": ""
        },
        {
            "identifier": "frontmatterRootKey",
            "name": "YAML Frontmatter State Key",
            "description": "Root key under YAML frontmatter that holds data, variables, and arrays.",
            "type": "string",
            "default": "state"
        }
    ]

    property var coreEngine: null
    property var liveStatesByFile: ({})
    property var defaultStatesByFile: ({})
    property string lastActiveFilePath: ""

    function ensureCoreEngine() {
        if (coreEngine !== null) {
            return coreEngine;
        }
        var loader = new Function(
            ${JSON.stringify(bundledJs + '\nreturn CustomDirectivesCore;')}
        );
        coreEngine = loader();
        return coreEngine;
    }

    function resolveCustomDirectivesPath(note) {
        var rawPath = (customDirectivesFile || "").trim();
        if (!rawPath) {
            return "";
        }
        if (rawPath.indexOf("/") === 0 || /^[A-Za-z]:[\\\\/]/.test(rawPath)) {
            return rawPath;
        }
        if (note && note.fullNoteFileDirPath) {
            var candidate = note.fullNoteFileDirPath + "/" + rawPath;
            if (script.fileExists(candidate)) {
                return candidate;
            }
        }
        var currentNote = script.currentNote();
        if (currentNote && currentNote.fullNoteFileDirPath) {
            var fallback = currentNote.fullNoteFileDirPath + "/" + rawPath;
            if (script.fileExists(fallback)) {
                return fallback;
            }
        }
        return rawPath;
    }

    function loadCustomDirectivesRegistry(note) {
        var core = ensureCoreEngine();
        var merged = {};

        var filePath = resolveCustomDirectivesPath(note);
        if (filePath && script.fileExists(filePath)) {
            var fileSource = script.readFromFile(filePath);
            if (fileSource) {
                var compiledFile = core.compileQOwnNotesCustomDirectives(fileSource);
                if (compiledFile && compiledFile.registry) {
                    var fileKeys = Object.keys(compiledFile.registry);
                    for (var i = 0; i < fileKeys.length; i++) {
                        merged[fileKeys[i]] = compiledFile.registry[fileKeys[i]];
                    }
                }
            }
        }

        var inlineSource = (inlineCustomDirectivesJs || "").trim();
        if (inlineSource) {
            var compiledInline = core.compileQOwnNotesCustomDirectives(inlineSource);
            if (compiledInline && compiledInline.registry) {
                var inlineKeys = Object.keys(compiledInline.registry);
                for (var j = 0; j < inlineKeys.length; j++) {
                    merged[inlineKeys[j]] = compiledInline.registry[inlineKeys[j]];
                }
            }
        }

        return merged;
    }

    function syncNoteState(note, markdownText) {
        var core = ensureCoreEngine();
        var filePath = (note && note.fullNoteFilePath) ? note.fullNoteFilePath : "__active__";
        lastActiveFilePath = filePath;

        var rootKey = (frontmatterRootKey || "state").trim() || "state";
        var parsed = core.parseMarkdownFrontmatterAndState(markdownText, rootKey);
        var prevDefault = defaultStatesByFile[filePath];
        var nextDefaultJson = JSON.stringify(parsed.extractedState);
        var prevDefaultJson = prevDefault ? JSON.stringify(prevDefault) : "";

        defaultStatesByFile[filePath] = core.cloneDocumentState(parsed.extractedState);

        if (!liveStatesByFile[filePath] || prevDefaultJson !== nextDefaultJson) {
            liveStatesByFile[filePath] = core.cloneDocumentState(parsed.extractedState);
        }

        return {
            filePath: filePath,
            defaultState: defaultStatesByFile[filePath],
            liveState: liveStatesByFile[filePath],
            rootKey: rootKey
        };
    }

    function updateInspectorLabel(filePath) {
        var core = ensureCoreEngine();
        var defState = defaultStatesByFile[filePath] || { data: {}, variables: {}, arrays: {} };
        var liveState = liveStatesByFile[filePath] || defState;
        var html = core.renderStateInspectorHtml(defState, liveState);
        script.setLabelText("customDirectivesInspector", html);
    }

    function init() {
        ensureCoreEngine();
        script.registerLabel(
            "customDirectivesInspector",
            "<div style='font-family: sans-serif; font-size: 11px; padding: 4px;'><b>Custom Directives</b><br/>Ready.</div>"
        );

        script.registerCustomAction(
            "customDirectivesEditVar",
            "Custom Directives: Edit or Toggle Variable...",
            "Edit Variable",
            "document-edit",
            true,
            false,
            true
        );

        script.registerCustomAction(
            "customDirectivesEditArray",
            "Custom Directives: Add or Remove Array Item...",
            "Edit Array",
            "view-list-text",
            true,
            false,
            true
        );

        script.registerCustomAction(
            "customDirectivesResetState",
            "Custom Directives: Reset Live State to YAML Defaults",
            "Reset State",
            "view-refresh",
            true,
            false,
            true
        );

        script.registerCustomAction(
            "customDirectivesSaveState",
            "Custom Directives: Save Live State to Note YAML Frontmatter",
            "Save State to YAML",
            "document-save",
            true,
            false,
            true
        );
    }

    function noteOpenedHook(note) {
        if (!note) return;
        var synced = syncNoteState(note, note.noteText || "");
        updateInspectorLabel(synced.filePath);
    }

    function preNoteToMarkdownHtmlHook(note, markdown, forExport) {
        var core = ensureCoreEngine();
        var synced = syncNoteState(note, markdown);
        var customRegistry = loadCustomDirectivesRegistry(note);
        var res = core.transformMarkdownForQOwnNotes(
            markdown,
            synced.liveState,
            customRegistry,
            synced.rootKey
        );
        updateInspectorLabel(synced.filePath);

        if (res.markdown === markdown) {
            return "";
        }
        return res.markdown;
    }

    function customActionTriggered(identifier) {
        var core = ensureCoreEngine();
        var note = script.currentNote();
        if (!note) {
            return;
        }
        var markdown = script.noteTextEditCurrentNoteText ? script.noteTextEditCurrentNoteText() : (note.noteText || "");
        var synced = syncNoteState(note, markdown);
        var liveState = synced.liveState;

        if (identifier === "customDirectivesResetState") {
            liveStatesByFile[synced.filePath] = core.cloneDocumentState(synced.defaultState);
            updateInspectorLabel(synced.filePath);
            script.regenerateNotePreview();
            return;
        }

        if (identifier === "customDirectivesSaveState") {
            var updatedMarkdown = core.updateMarkdownFrontmatterState(
                markdown,
                liveState,
                synced.rootKey
            );
            defaultStatesByFile[synced.filePath] = core.cloneDocumentState(liveState);
            mainWindow.focusNoteTextEdit();
            script.noteTextEditSelectAll();
            script.noteTextEditWrite(updatedMarkdown);
            updateInspectorLabel(synced.filePath);
            script.regenerateNotePreview();
            return;
        }

        if (identifier === "customDirectivesEditVar") {
            var varKeys = Object.keys(liveState.variables || {});
            if (varKeys.length === 0) {
                script.informationMessageBox(
                    "No variables are defined under 'state.variables' in the current note's YAML frontmatter.",
                    "Custom Directives"
                );
                return;
            }

            var displayItems = [];
            for (var i = 0; i < varKeys.length; i++) {
                var k = varKeys[i];
                var v = liveState.variables[k];
                var summary = core.isEnumVariable(v)
                    ? (v.value + " (enum: " + v.options.join(", ") + ")")
                    : JSON.stringify(v);
                displayItems.push(k + " = " + summary);
            }

            var chosen = script.inputDialogGetItem(
                "Custom Directives: Edit Variable",
                "Select a state variable to toggle or edit:",
                displayItems,
                0,
                false
            );
            if (!chosen) {
                return;
            }

            var selectedKey = chosen.split(" = ")[0];
            var currentVal = liveState.variables[selectedKey];

            if (typeof currentVal === "boolean") {
                liveState.variables[selectedKey] = !currentVal;
            } else if (core.isEnumVariable(currentVal)) {
                var currentIdx = currentVal.options.indexOf(currentVal.value);
                var pickedOpt = script.inputDialogGetItem(
                    "Edit Enum: " + selectedKey,
                    "Choose value for " + selectedKey + ":",
                    currentVal.options.map(function(o) { return String(o); }),
                    currentIdx >= 0 ? currentIdx : 0,
                    false
                );
                if (pickedOpt !== "") {
                    currentVal.value = pickedOpt;
                }
            } else if (typeof currentVal === "number") {
                var numStr = script.inputDialogGetText(
                    "Edit Number: " + selectedKey,
                    "Enter numeric value for " + selectedKey + ":",
                    String(currentVal)
                );
                if (numStr !== "") {
                    var parsedNum = Number(numStr);
                    if (!isNaN(parsedNum)) {
                        liveState.variables[selectedKey] = parsedNum;
                    }
                }
            } else {
                var nextStr = script.inputDialogGetText(
                    "Edit String: " + selectedKey,
                    "Enter text value for " + selectedKey + ":",
                    String(currentVal !== undefined && currentVal !== null ? currentVal : "")
                );
                if (nextStr !== "") {
                    liveState.variables[selectedKey] = nextStr;
                }
            }

            updateInspectorLabel(synced.filePath);
            script.regenerateNotePreview();
            return;
        }

        if (identifier === "customDirectivesEditArray") {
            var arrKeys = Object.keys(liveState.arrays || {});
            if (arrKeys.length === 0) {
                script.informationMessageBox(
                    "No arrays are defined under 'state.variables.arrays' or 'state.arrays' in the current note's YAML frontmatter.",
                    "Custom Directives"
                );
                return;
            }

            var selectedArr = script.inputDialogGetItem(
                "Custom Directives: Edit Array",
                "Select an array to view or edit:",
                arrKeys,
                0,
                false
            );
            if (!selectedArr) {
                return;
            }

            var currentArr = liveState.arrays[selectedArr] || [];
            var csvDefault = currentArr.join(", ");
            var updatedCsv = script.inputDialogGetText(
                "Edit Array: " + selectedArr,
                "Comma-separated items for " + selectedArr + ":",
                csvDefault
            );
            if (updatedCsv !== "") {
                var parts = updatedCsv
                    .split(",")
                    .map(function(s) { return s.trim(); })
                    .filter(function(s) { return s.length > 0; });
                liveState.arrays[selectedArr] = parts;
                updateInspectorLabel(synced.filePath);
                script.regenerateNotePreview();
            }
            return;
        }
    }
}
`;

const outQmlPath = path.join(distDir, 'custom-directives.qml');
const rootQmlPath = path.join(__dirname, 'custom-directives.qml');
fs.writeFileSync(outQmlPath, qmlContent, 'utf8');
fs.writeFileSync(rootQmlPath, qmlContent, 'utf8');
console.log('QOwnNotes addon build complete: qownnotes/custom-directives.qml');
