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
      target: 'es2015',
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
        '--target=es2015',
        `--alias:yaml=${yamlLitePath}`,
        '--tree-shaking=true',
      ],
      { encoding: 'utf8' }
    );
  }
}

const polyfillPrefix = `
if (typeof String.prototype.trimEnd !== "function") {
  String.prototype.trimEnd = function () { return this.replace(/\\s+$/, ""); };
}
if (typeof String.prototype.trimStart !== "function") {
  String.prototype.trimStart = function () { return this.replace(/^\\s+/, ""); };
}
if (typeof Object.entries !== "function") {
  Object.entries = function (obj) {
    if (obj === null || obj === undefined) return [];
    var out = [];
    var keys = Object.keys(obj);
    for (var i = 0; i < keys.length; i++) out.push([keys[i], obj[keys[i]]]);
    return out;
  };
}
if (typeof Object.values !== "function") {
  Object.values = function (obj) {
    if (obj === null || obj === undefined) return [];
    var keys = Object.keys(obj);
    var out = [];
    for (var i = 0; i < keys.length; i++) out.push(obj[keys[i]]);
    return out;
  };
}
if (typeof Object.getOwnPropertyDescriptors !== "function") {
  Object.getOwnPropertyDescriptors = function (obj) {
    if (obj === null || obj === undefined) return {};
    var out = {};
    var names = Object.getOwnPropertyNames(obj);
    for (var i = 0; i < names.length; i++) {
      var k = names[i];
      var desc = Object.getOwnPropertyDescriptor(obj, k);
      if (desc !== undefined) out[k] = desc;
    }
    return out;
  };
}
`;

const bundledJs = polyfillPrefix + '\n' + (await bundleBridgeJs());

const qmlContent = `import QtQml 2.0
import QOwnNotesTypes 1.0

/**
 * Custom Directives & State Inspector Addon for QOwnNotes
 *
 * Supports:
 * - YAML frontmatter state (\`state.data\`, \`state.variables\`, \`state.arrays\`)
 * - Container directives (\`:::if\`, \`:::unless\`, \`:::color\`, \`:::background\`, \`:::border\`, \`:::comment\`, \`:::todo\`, \`:::callout\`, \`:::dialogue\`, \`:::choice\`)
 * - Inline & leaf directives (\`:if\`, \`:unless\`, \`:var\`, \`:flag\`, \`:color\`, \`:background\`, \`:border\`, \`:comment\`, \`:todo\`, \`:badge\`, \`:callout\`, \`::choice\`)
 * - User-defined custom directives via an external JS file (e.g. \`scripts/custom-directives.js\`) or inline JS in Script Settings
 * - Interactive State Inspector in the QOwnNotes Scripting Dock Panel + toolbar/menu actions to toggle flags, edit variables/arrays, reset live state, or persist live state to YAML frontmatter.
 */
Script {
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
    property var frontmatterByFile: ({})
    property string lastActiveFilePath: ""
    property string lastInspectorHtml: ""
    property string lastDebugInfo: ""
    property var inspectorActions: ([])
    property bool isProbingLinkClick: false
    property int probeStartPos: -1
    property int probeEndPos: -1
    property int savedCursorPos: 0

    property QtObject linkClickTimer: Timer {
        interval: 1
        repeat: false
        running: false
        onTriggered: {
            finishLinkClickProbe();
        }
    }

    property QtObject stateSyncTimer: Timer {
        interval: 1500
        repeat: true
        running: true
        onTriggered: {
            if (isProbingLinkClick) return;
            try {
                var curNote = script.currentNote();
                var fullText = getFullNoteTextWithFrontmatter(curNote, "");
                if (fullText && ensureCoreEngine().hasYamlFrontmatter(fullText)) {
                    var synced = syncNoteState(curNote, fullText);
                    updateInspectorLabel(synced.filePath);
                } else if (lastActiveFilePath && defaultStatesByFile[lastActiveFilePath]) {
                    updateInspectorLabel(lastActiveFilePath);
                }
            } catch (e) {}
        }
    }

    function getNoteKey(note) {
        if (note) {
            try {
                if (note.fullNoteFilePath && String(note.fullNoteFilePath).length > 0) {
                    return String(note.fullNoteFilePath);
                }
            } catch (e) {}
            try {
                if (note.fullNoteFileDirPath && note.fileName) {
                    return String(note.fullNoteFileDirPath) + "/" + String(note.fileName);
                }
            } catch (e) {}
            try {
                if (note.id && Number(note.id) > 0) {
                    return "note:" + String(note.id);
                }
            } catch (e) {}
            try {
                if (note.fileName && String(note.fileName).length > 0) {
                    return String(note.fileName);
                }
            } catch (e) {}
        }
        return lastActiveFilePath || "__active__";
    }

    function tryReadNoteFileFromDisk(noteObj) {
        if (!noteObj) return "";
        try {
            if (noteObj.fullNoteFilePath && script.fileExists(noteObj.fullNoteFilePath)) {
                var diskText = script.readFromFile(noteObj.fullNoteFilePath);
                if (diskText && diskText.length > 0) {
                    return String(diskText);
                }
            }
        } catch (e) {}
        try {
            if (noteObj.fullNoteFileDirPath && noteObj.fileName) {
                var joinedPath = String(noteObj.fullNoteFileDirPath) + "/" + String(noteObj.fileName);
                if (script.fileExists(joinedPath)) {
                    var joinedDiskText = script.readFromFile(joinedPath);
                    if (joinedDiskText && joinedDiskText.length > 0) {
                        return String(joinedDiskText);
                    }
                }
            }
        } catch (e) {}
        return "";
    }

    function getFullNoteTextWithFrontmatter(note, fallbackMarkdown) {
        var core = ensureCoreEngine();
        var candidates = [];

        if (fallbackMarkdown) {
            candidates.push({ src: "markdown", text: String(fallbackMarkdown) });
        }
        if (note) {
            try {
                if (note.noteText) {
                    candidates.push({ src: "note.noteText", text: String(note.noteText) });
                }
            } catch (e) {}
            try {
                if (note.decryptedNoteText) {
                    candidates.push({ src: "note.decryptedNoteText", text: String(note.decryptedNoteText) });
                }
            } catch (e) {}
            var noteDisk = tryReadNoteFileFromDisk(note);
            if (noteDisk) {
                candidates.push({ src: "note.diskFile", text: noteDisk });
            }
        }

        try {
            var cur = script.currentNote();
            if (cur) {
                if (cur.noteText) {
                    candidates.push({ src: "currentNote.noteText", text: String(cur.noteText) });
                }
                if (cur.decryptedNoteText) {
                    candidates.push({ src: "currentNote.decryptedNoteText", text: String(cur.decryptedNoteText) });
                }
                var curDisk = tryReadNoteFileFromDisk(cur);
                if (curDisk) {
                    candidates.push({ src: "currentNote.diskFile", text: curDisk });
                }
            }
        } catch (e) {}

        try {
            if (lastActiveFilePath && lastActiveFilePath.indexOf("/") === 0 && script.fileExists(lastActiveFilePath)) {
                var lastDisk = script.readFromFile(lastActiveFilePath);
                if (lastDisk) {
                    candidates.push({ src: "lastActiveFilePath", text: String(lastDisk) });
                }
            }
        } catch (e) {}

        for (var i = 0; i < candidates.length; i++) {
            var c = candidates[i];
            if (c.text && core.hasYamlFrontmatter(c.text)) {
                lastDebugInfo = "source=" + c.src + " (frontmatter found)";
                return c.text;
            }
        }

        if (candidates.length > 0) {
            var first = candidates[0];
            var previewLine = first.text.split(/\\r?\\n/)[0] || "";
            lastDebugInfo = "source=" + first.src + " len=" + first.text.length + " line0=" + JSON.stringify(previewLine.slice(0, 24));
            return first.text;
        }

        lastDebugInfo = "no note text available";
        return fallbackMarkdown || "";
    }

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
        if (rawPath.indexOf("/") === 0 || (rawPath.length > 2 && rawPath.charAt(1) === ":")) {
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

    function isStateNonEmpty(st) {
        if (!st || typeof st !== "object") return false;
        return (
            Object.keys(st.variables || {}).length > 0 ||
            Object.keys(st.arrays || {}).length > 0 ||
            Object.keys(st.data || {}).length > 0
        );
    }

    function syncNoteState(note, markdownText) {
        var core = ensureCoreEngine();
        var filePath = getNoteKey(note);
        if (filePath !== "__active__") {
            lastActiveFilePath = filePath;
        }

        var rootKey = (frontmatterRootKey || "state").trim() || "state";
        var hasFm = core.hasYamlFrontmatter(markdownText);
        var parsed = core.parseMarkdownFrontmatterAndState(markdownText, rootKey);
        var prevDefault = defaultStatesByFile[filePath];

        // Do not clobber existing state if markdownText had its frontmatter stripped
        if (!hasFm && prevDefault && isStateNonEmpty(prevDefault)) {
            return {
                filePath: filePath,
                defaultState: defaultStatesByFile[filePath],
                liveState: liveStatesByFile[filePath] || defaultStatesByFile[filePath],
                frontmatter: frontmatterByFile[filePath] || {},
                rootKey: rootKey
            };
        }

        var nextDefaultJson = JSON.stringify(parsed.extractedState);
        var prevDefaultJson = prevDefault ? JSON.stringify(prevDefault) : "";

        defaultStatesByFile[filePath] = core.cloneDocumentState(parsed.extractedState);
        frontmatterByFile[filePath] = parsed.frontmatter || {};

        if (!liveStatesByFile[filePath] || prevDefaultJson !== nextDefaultJson) {
            liveStatesByFile[filePath] = core.cloneDocumentState(parsed.extractedState);
        }

        return {
            filePath: filePath,
            defaultState: defaultStatesByFile[filePath],
            liveState: liveStatesByFile[filePath],
            frontmatter: frontmatterByFile[filePath],
            rootKey: rootKey
        };
    }

    function stripLinkClickProbe(text) {
        var str = String(text || "");
        var markerIdx = str.indexOf("\\n---\\n__qon_act_0__");
        if (markerIdx !== -1) {
            return str.slice(0, markerIdx);
        }
        return str;
    }

    function resolveNoteFileUrl(filePath) {
        var core = ensureCoreEngine();
        if (filePath && filePath.indexOf("/") === 0) {
            return core.buildNoteFileUrl(filePath);
        }
        try {
            var curNote = script.currentNote();
            if (curNote && curNote.fullNoteFilePath) {
                return core.buildNoteFileUrl(String(curNote.fullNoteFilePath));
            }
        } catch (e) {}
        return "";
    }

    function updateInspectorLabel(filePath) {
        var core = ensureCoreEngine();
        var key = filePath || lastActiveFilePath || "__active__";
        var defState = defaultStatesByFile[key] || { data: {}, variables: {}, arrays: {} };
        var liveState = liveStatesByFile[key] || defState;
        var noteFileUrl = resolveNoteFileUrl(key);
        var rendered = core.renderInteractiveStateInspector(
            defState,
            liveState,
            noteFileUrl,
            lastDebugInfo
        );
        inspectorActions = rendered.actions || [];
        var html = rendered.html;
        if (html !== lastInspectorHtml) {
            lastInspectorHtml = html;
            script.setLabelText("customDirectivesInspector", html);
        }
    }

    function startLinkClickProbe() {
        if (isProbingLinkClick || !inspectorActions || inspectorActions.length === 0) {
            return false;
        }
        try {
            var lines = [];
            for (var i = 0; i < inspectorActions.length; i++) {
                lines.push("__qon_act_" + i + "__");
            }
            var probeSuffix = "\\n---\\n" + lines.join("\\n");
            savedCursorPos = script.noteTextEditCursorPosition();
            isProbingLinkClick = true;
            script.noteTextEditSetCursorPosition(-1);
            probeStartPos = script.noteTextEditCursorPosition();
            script.noteTextEditWrite(probeSuffix);
            probeEndPos = script.noteTextEditCursorPosition();
            script.noteTextEditSetCursorPosition(savedCursorPos);
            linkClickTimer.restart();
            return true;
        } catch (e) {
            isProbingLinkClick = false;
            probeStartPos = -1;
            probeEndPos = -1;
            return false;
        }
    }

    function finishLinkClickProbe() {
        if (!isProbingLinkClick) {
            return;
        }
        var selected = "";
        try {
            selected = String(script.noteTextEditSelectedText() || "").trim();
        } catch (e) {}

        try {
            if (probeStartPos >= 0 && probeEndPos > probeStartPos) {
                script.noteTextEditSetSelection(probeStartPos, probeEndPos);
                script.noteTextEditWrite("");
            }
            script.noteTextEditSetCursorPosition(savedCursorPos);
        } catch (e) {}

        probeStartPos = -1;
        probeEndPos = -1;
        isProbingLinkClick = false;

        var m = selected.match(/^__qon_act_(\\d+)__$/);
        if (m) {
            var idx = parseInt(m[1], 10);
            var actionCmd = inspectorActions[idx];
            if (actionCmd) {
                executeInspectorAction(actionCmd, lastActiveFilePath);
            }
        }
    }

    function executeInspectorAction(actionCmd, filePath) {
        var core = ensureCoreEngine();
        var key = filePath || lastActiveFilePath || "__active__";
        var defState = defaultStatesByFile[key];
        var liveState = liveStatesByFile[key];
        if (!liveState) {
            return;
        }

        if (actionCmd === "reset") {
            if (defState) {
                liveStatesByFile[key] = core.cloneDocumentState(defState);
            }
            updateInspectorLabel(key);
            script.regenerateNotePreview();
            return;
        }

        if (actionCmd === "save") {
            var curNote = script.currentNote();
            var fullText = stripLinkClickProbe(getFullNoteTextWithFrontmatter(curNote, ""));
            var rootKey = (frontmatterRootKey || "state").trim() || "state";
            var updatedMarkdown = core.updateMarkdownFrontmatterState(
                fullText,
                liveState,
                rootKey
            );
            defaultStatesByFile[key] = core.cloneDocumentState(liveState);
            var curPos = script.noteTextEditCursorPosition();
            script.noteTextEditSelectAll();
            script.noteTextEditWrite(updatedMarkdown);
            script.noteTextEditSetCursorPosition(curPos);
            updateInspectorLabel(key);
            script.regenerateNotePreview();
            return;
        }

        var parts = String(actionCmd).split(":");
        var op = parts[0];

        if (op === "toggle" && parts.length >= 2) {
            var toggleKey = decodeURIComponent(parts.slice(1).join(":"));
            if (liveState.variables && typeof liveState.variables[toggleKey] === "boolean") {
                liveState.variables[toggleKey] = !liveState.variables[toggleKey];
                updateInspectorLabel(key);
                script.regenerateNotePreview();
            }
            return;
        }

        if (op === "enum" && parts.length >= 3) {
            var enumKey = decodeURIComponent(parts[1]);
            var enumVal = decodeURIComponent(parts.slice(2).join(":"));
            var enumObj = liveState.variables ? liveState.variables[enumKey] : null;
            if (enumObj && core.isEnumVariable(enumObj)) {
                var matchedOpt = enumVal;
                for (var i = 0; i < enumObj.options.length; i++) {
                    if (String(enumObj.options[i]) === enumVal) {
                        matchedOpt = enumObj.options[i];
                        break;
                    }
                }
                enumObj.value = matchedOpt;
                updateInspectorLabel(key);
                script.regenerateNotePreview();
            }
            return;
        }

        if ((op === "inc" || op === "dec") && parts.length >= 2) {
            var numKey = decodeURIComponent(parts.slice(1).join(":"));
            if (liveState.variables && typeof liveState.variables[numKey] === "number") {
                liveState.variables[numKey] = liveState.variables[numKey] + (op === "inc" ? 1 : -1);
                updateInspectorLabel(key);
                script.regenerateNotePreview();
            }
            return;
        }

        if (op === "edit" && parts.length >= 2) {
            var editKey = decodeURIComponent(parts.slice(1).join(":"));
            if (!liveState.variables || !(editKey in liveState.variables)) {
                return;
            }
            var curVal = liveState.variables[editKey];
            if (typeof curVal === "number") {
                var numInput = script.inputDialogGetText(
                    "Edit Number: " + editKey,
                    "Enter numeric value for " + editKey + ":",
                    String(curVal)
                );
                if (numInput !== "") {
                    var parsedNum = Number(numInput);
                    if (!isNaN(parsedNum)) {
                        liveState.variables[editKey] = parsedNum;
                        updateInspectorLabel(key);
                        script.regenerateNotePreview();
                    }
                }
            } else {
                var strInput = script.inputDialogGetText(
                    "Edit Variable: " + editKey,
                    "Enter value for " + editKey + ":",
                    String(curVal !== undefined && curVal !== null ? curVal : "")
                );
                if (strInput !== "") {
                    liveState.variables[editKey] = strInput;
                    updateInspectorLabel(key);
                    script.regenerateNotePreview();
                }
            }
            return;
        }

        if (op === "arr_del" && parts.length >= 3) {
            var delArrKey = decodeURIComponent(parts[1]);
            var delIdx = parseInt(parts[2], 10);
            if (liveState.arrays && Array.isArray(liveState.arrays[delArrKey])) {
                if (delIdx >= 0 && delIdx < liveState.arrays[delArrKey].length) {
                    liveState.arrays[delArrKey].splice(delIdx, 1);
                    updateInspectorLabel(key);
                    script.regenerateNotePreview();
                }
            }
            return;
        }

        if (op === "arr_push" && parts.length >= 3) {
            var pushArrKey = decodeURIComponent(parts[1]);
            var pushVal = decodeURIComponent(parts.slice(2).join(":"));
            if (liveState.arrays && Array.isArray(liveState.arrays[pushArrKey])) {
                liveState.arrays[pushArrKey].push(pushVal);
                updateInspectorLabel(key);
                script.regenerateNotePreview();
            }
            return;
        }

        if (op === "arr_add" && parts.length >= 2) {
            var addArrKey = decodeURIComponent(parts.slice(1).join(":"));
            if (liveState.arrays && Array.isArray(liveState.arrays[addArrKey])) {
                var newItem = script.inputDialogGetText(
                    "Add Item: " + addArrKey,
                    "Enter item to add to " + addArrKey + ":",
                    ""
                );
                if (newItem && String(newItem).trim().length > 0) {
                    liveState.arrays[addArrKey].push(String(newItem).trim());
                    updateInspectorLabel(key);
                    script.regenerateNotePreview();
                }
            }
            return;
        }
    }

    function init() {
        try {
            script.addHighlightingRule("^(__qon_act_\\\\d+__)$", "__qon_act_", 17, 1, -1);
        } catch (e) {}

        script.registerLabel(
            "customDirectivesInspector",
            "<div style='font-family: sans-serif; font-size: 11px; padding: 4px;'><b>Custom Directives</b><br/>Ready. Open or edit a note with YAML <code>state:</code> frontmatter to inspect variables.</div>"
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

        try {
            ensureCoreEngine();
            var curNote = script.currentNote();
            var fullText = getFullNoteTextWithFrontmatter(curNote, "");
            if (fullText) {
                var synced = syncNoteState(curNote, fullText);
                updateInspectorLabel(synced.filePath);
            }
        } catch (err) {
            script.log("Custom Directives init error: " + String(err));
            script.setLabelText(
                "customDirectivesInspector",
                "<div style='color: #e11d48; font-family: monospace; font-size: 11px;'>Init error: " + String(err) + "</div>"
            );
        }
    }

    function handleNoteOpenedHook(note) {
        noteOpenedHook(note);
    }

    function noteOpenedHook(note) {
        if (!note) return;
        var noteKey = getNoteKey(note);
        if (noteKey === lastActiveFilePath && inspectorActions && inspectorActions.length > 0 && !isProbingLinkClick) {
            if (startLinkClickProbe()) {
                return;
            }
        }
        var fullText = stripLinkClickProbe(getFullNoteTextWithFrontmatter(note, note.noteText || ""));
        var synced = syncNoteState(note, fullText);
        updateInspectorLabel(synced.filePath);
    }

    function preNoteToMarkdownHtmlHook(note, markdown, forExport) {
        var core = ensureCoreEngine();
        var cleanMarkdown = stripLinkClickProbe(markdown);
        var fullText = stripLinkClickProbe(getFullNoteTextWithFrontmatter(note, cleanMarkdown));
        var synced = syncNoteState(note, fullText);
        var customRegistry = loadCustomDirectivesRegistry(note);
        var res = core.transformMarkdownForQOwnNotes(
            cleanMarkdown,
            synced.liveState,
            customRegistry,
            synced.rootKey,
            synced.frontmatter
        );
        if (!isProbingLinkClick) {
            updateInspectorLabel(synced.filePath);
        }

        if (res.markdown === markdown) {
            return "";
        }
        return res.markdown;
    }

    function customActionTriggered(identifier) {
        customActionInvoked(identifier);
    }

    function customActionInvoked(identifier) {
        var core = ensureCoreEngine();
        var note = script.currentNote();
        var fullText = getFullNoteTextWithFrontmatter(note, "");
        var synced = syncNoteState(note, fullText);
        var liveState = synced.liveState;

        if (identifier === "customDirectivesResetState") {
            liveStatesByFile[synced.filePath] = core.cloneDocumentState(synced.defaultState);
            updateInspectorLabel(synced.filePath);
            script.regenerateNotePreview();
            return;
        }

        if (identifier === "customDirectivesSaveState") {
            var updatedMarkdown = core.updateMarkdownFrontmatterState(
                fullText,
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
