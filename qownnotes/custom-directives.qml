import QtQml 2.0
import QOwnNotesTypes 1.0

/**
 * Custom Directives & State Inspector Addon for QOwnNotes
 *
 * Supports:
 * - YAML frontmatter state (`state.data`, `state.variables`, `state.arrays`)
 * - Container directives (`:::if`, `:::unless`, `:::color`, `:::background`, `:::border`, `:::comment`, `:::todo`, `:::callout`, `:::dialogue`, `:::choice`)
 * - Inline & leaf directives (`:if`, `:unless`, `:var`, `:flag`, `:color`, `:background`, `:border`, `:comment`, `:todo`, `:badge`, `:callout`, `::choice`)
 * - User-defined custom directives via an external JS file (e.g. `scripts/custom-directives.js`) or inline JS in Script Settings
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
            var previewLine = first.text.split(/\r?\n/)[0] || "";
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
            "\nif (typeof String.prototype.trimEnd !== \"function\") {\n  String.prototype.trimEnd = function () { return this.replace(/\\s+$/, \"\"); };\n}\nif (typeof String.prototype.trimStart !== \"function\") {\n  String.prototype.trimStart = function () { return this.replace(/^\\s+/, \"\"); };\n}\nif (typeof Object.entries !== \"function\") {\n  Object.entries = function (obj) {\n    if (obj === null || obj === undefined) return [];\n    var out = [];\n    var keys = Object.keys(obj);\n    for (var i = 0; i < keys.length; i++) out.push([keys[i], obj[keys[i]]]);\n    return out;\n  };\n}\nif (typeof Object.values !== \"function\") {\n  Object.values = function (obj) {\n    if (obj === null || obj === undefined) return [];\n    var keys = Object.keys(obj);\n    var out = [];\n    for (var i = 0; i < keys.length; i++) out.push(obj[keys[i]]);\n    return out;\n  };\n}\nif (typeof Object.getOwnPropertyDescriptors !== \"function\") {\n  Object.getOwnPropertyDescriptors = function (obj) {\n    if (obj === null || obj === undefined) return {};\n    var out = {};\n    var names = Object.getOwnPropertyNames(obj);\n    for (var i = 0; i < names.length; i++) {\n      var k = names[i];\n      var desc = Object.getOwnPropertyDescriptor(obj, k);\n      if (desc !== undefined) out[k] = desc;\n    }\n    return out;\n  };\n}\n\n\"use strict\";\nvar CustomDirectivesCore = (() => {\n  var __defProp = Object.defineProperty;\n  var __defProps = Object.defineProperties;\n  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;\n  var __getOwnPropDescs = Object.getOwnPropertyDescriptors;\n  var __getOwnPropNames = Object.getOwnPropertyNames;\n  var __getOwnPropSymbols = Object.getOwnPropertySymbols;\n  var __hasOwnProp = Object.prototype.hasOwnProperty;\n  var __propIsEnum = Object.prototype.propertyIsEnumerable;\n  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;\n  var __spreadValues = (a, b) => {\n    for (var prop in b || (b = {}))\n      if (__hasOwnProp.call(b, prop))\n        __defNormalProp(a, prop, b[prop]);\n    if (__getOwnPropSymbols)\n      for (var prop of __getOwnPropSymbols(b)) {\n        if (__propIsEnum.call(b, prop))\n          __defNormalProp(a, prop, b[prop]);\n      }\n    return a;\n  };\n  var __spreadProps = (a, b) => __defProps(a, __getOwnPropDescs(b));\n  var __export = (target, all) => {\n    for (var name in all)\n      __defProp(target, name, { get: all[name], enumerable: true });\n  };\n  var __copyProps = (to, from, except, desc) => {\n    if (from && typeof from === \"object\" || typeof from === \"function\") {\n      for (let key of __getOwnPropNames(from))\n        if (!__hasOwnProp.call(to, key) && key !== except)\n          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });\n    }\n    return to;\n  };\n  var __toCommonJS = (mod) => __copyProps(__defProp({}, \"__esModule\", { value: true }), mod);\n\n  // Experiments/mdx-preview/qownnotes/qownnotes-bridge.ts\n  var qownnotes_bridge_exports = {};\n  __export(qownnotes_bridge_exports, {\n    analyzeContainerDirectives: () => analyzeContainerDirectives,\n    buildNoteFileUrl: () => buildNoteFileUrl,\n    cloneDocumentState: () => cloneDocumentState,\n    compileQOwnNotesCustomDirectives: () => compileQOwnNotesCustomDirectives,\n    escapeCssValue: () => escapeCssValue,\n    escapeHtml: () => escapeHtml,\n    evaluateCondition: () => evaluateCondition,\n    evaluateDynamicExpression: () => evaluateDynamicExpression,\n    extractStateFromFrontmatter: () => extractStateFromFrontmatter,\n    extractYamlFrontmatterBlock: () => extractYamlFrontmatterBlock,\n    hasYamlFrontmatter: () => hasYamlFrontmatter,\n    isEnumVariable: () => isEnumVariable,\n    parseDirectiveAttributes: () => parseDirectiveAttributes,\n    parseMarkdownFrontmatterAndState: () => parseMarkdownFrontmatterAndState,\n    renderInteractiveStateInspector: () => renderInteractiveStateInspector,\n    renderStateInspectorHtml: () => renderStateInspectorHtml,\n    resolveAnnotationAttrs: () => resolveAnnotationAttrs,\n    resolveBackgroundParam: () => resolveBackgroundParam,\n    resolveBorderAttrs: () => resolveBorderAttrs,\n    resolveCommonStyleDeclarations: () => resolveCommonStyleDeclarations,\n    resolveScalarValue: () => resolveScalarValue,\n    resolveStyleParam: () => resolveStyleParam,\n    transformInlineDirectivesOnLine: () => transformInlineDirectivesOnLine,\n    transformMarkdownForQOwnNotes: () => transformMarkdownForQOwnNotes,\n    updateMarkdownFrontmatterState: () => updateMarkdownFrontmatterState,\n    validateHexColor: () => validateHexColor\n  });\n\n  // Experiments/mdx-preview/qownnotes/yaml-lite.ts\n  function stripInlineComment(raw) {\n    let inQuote = null;\n    for (let i = 0; i < raw.length; i++) {\n      const ch = raw[i];\n      if (inQuote) {\n        if (ch === \"\\\\\" && inQuote === '\"' && i + 1 < raw.length) {\n          i++;\n          continue;\n        }\n        if (ch === inQuote) {\n          inQuote = null;\n        }\n        continue;\n      }\n      if (ch === '\"' || ch === \"'\") {\n        inQuote = ch;\n        continue;\n      }\n      if (ch === \"#\" && (i === 0 || raw[i - 1] === \" \" || raw[i - 1] === \"\t\")) {\n        return raw.slice(0, i).trimEnd();\n      }\n    }\n    return raw.trimEnd();\n  }\n  function splitFlowItems(inner) {\n    const items = [];\n    let current = \"\";\n    let inQuote = null;\n    let depth = 0;\n    for (let i = 0; i < inner.length; i++) {\n      const ch = inner[i];\n      if (inQuote) {\n        current += ch;\n        if (ch === \"\\\\\" && inQuote === '\"' && i + 1 < inner.length) {\n          i++;\n          current += inner[i];\n          continue;\n        }\n        if (ch === inQuote) {\n          inQuote = null;\n        }\n        continue;\n      }\n      if (ch === '\"' || ch === \"'\") {\n        inQuote = ch;\n        current += ch;\n        continue;\n      }\n      if (ch === \"[\" || ch === \"{\") {\n        depth++;\n        current += ch;\n        continue;\n      }\n      if (ch === \"]\" || ch === \"}\") {\n        depth = Math.max(0, depth - 1);\n        current += ch;\n        continue;\n      }\n      if (ch === \",\" && depth === 0) {\n        items.push(current.trim());\n        current = \"\";\n        continue;\n      }\n      current += ch;\n    }\n    if (current.trim().length > 0) {\n      items.push(current.trim());\n    }\n    return items;\n  }\n  function parseScalarOrFlow(rawVal) {\n    const trimmed = stripInlineComment(rawVal).trim();\n    if (trimmed === \"\" || trimmed === \"null\" || trimmed === \"~\") {\n      return null;\n    }\n    if (trimmed === \"true\") return true;\n    if (trimmed === \"false\") return false;\n    if (trimmed.startsWith('\"') && trimmed.endsWith('\"') || trimmed.startsWith(\"'\") && trimmed.endsWith(\"'\")) {\n      const quote = trimmed[0];\n      const inner = trimmed.slice(1, -1);\n      if (quote === \"'\") {\n        return inner.replace(/''/g, \"'\");\n      }\n      return inner.replace(/\\\\n/g, \"\\n\").replace(/\\\\t/g, \"\t\").replace(/\\\\\"/g, '\"').replace(/\\\\\\\\/g, \"\\\\\");\n    }\n    if (trimmed.startsWith(\"[\") && trimmed.endsWith(\"]\")) {\n      const inner = trimmed.slice(1, -1).trim();\n      if (!inner) return [];\n      return splitFlowItems(inner).map((item) => parseScalarOrFlow(item));\n    }\n    if (trimmed.startsWith(\"{\") && trimmed.endsWith(\"}\")) {\n      const inner = trimmed.slice(1, -1).trim();\n      if (!inner) return {};\n      const obj = {};\n      for (const pair of splitFlowItems(inner)) {\n        const colonIdx = findKeyColonIndex(pair);\n        if (colonIdx !== -1) {\n          const k = String(parseScalarOrFlow(pair.slice(0, colonIdx).trim()));\n          const v = parseScalarOrFlow(pair.slice(colonIdx + 1).trim());\n          obj[k] = v;\n        }\n      }\n      return obj;\n    }\n    if (/^-?(?:0|[1-9]\\d*)(?:\\.\\d+)?$/.test(trimmed)) {\n      const num = Number(trimmed);\n      if (!Number.isNaN(num)) {\n        return num;\n      }\n    }\n    return trimmed;\n  }\n  function findKeyColonIndex(lineContent) {\n    let inQuote = null;\n    for (let i = 0; i < lineContent.length; i++) {\n      const ch = lineContent[i];\n      if (inQuote) {\n        if (ch === \"\\\\\" && inQuote === '\"' && i + 1 < lineContent.length) {\n          i++;\n          continue;\n        }\n        if (ch === inQuote) {\n          inQuote = null;\n        }\n        continue;\n      }\n      if (ch === '\"' || ch === \"'\") {\n        inQuote = ch;\n        continue;\n      }\n      if (ch === \":\" && (i + 1 === lineContent.length || lineContent[i + 1] === \" \" || lineContent[i + 1] === \"\t\")) {\n        return i;\n      }\n    }\n    return -1;\n  }\n  function parse(yamlText) {\n    const rawLines = String(yamlText || \"\").replace(/\\r\\n?|\\u2028|\\u2029/g, \"\\n\").split(\"\\n\");\n    const lines = [];\n    for (const raw of rawLines) {\n      const withoutComment = stripInlineComment(raw);\n      if (!withoutComment.trim()) continue;\n      const match = withoutComment.match(/^([\\s\\u00A0]*)(.*)$/);\n      if (!match) continue;\n      lines.push({\n        indent: match[1].replace(/\\t/g, \"  \").replace(/\\u00A0/g, \" \").length,\n        content: match[2].trim()\n      });\n    }\n    if (lines.length === 0) {\n      return {};\n    }\n    let index = 0;\n    function parseBlock(minIndent) {\n      if (index >= lines.length || lines[index].indent < minIndent) {\n        return null;\n      }\n      const blockIndent = lines[index].indent;\n      const isSequence = lines[index].content === \"-\" || lines[index].content.startsWith(\"- \");\n      if (isSequence) {\n        const arr = [];\n        while (index < lines.length && lines[index].indent >= blockIndent) {\n          if (lines[index].indent > blockIndent) {\n            index++;\n            continue;\n          }\n          const line = lines[index];\n          if (line.content !== \"-\" && !line.content.startsWith(\"- \")) {\n            break;\n          }\n          const afterDash = line.content.slice(1).trim();\n          index++;\n          if (!afterDash) {\n            if (index < lines.length && lines[index].indent > blockIndent) {\n              arr.push(parseBlock(lines[index].indent));\n            } else {\n              arr.push(null);\n            }\n          } else {\n            const colonIdx = findKeyColonIndex(afterDash);\n            if (colonIdx !== -1) {\n              const key = String(parseScalarOrFlow(afterDash.slice(0, colonIdx).trim()));\n              const valPart = afterDash.slice(colonIdx + 1).trim();\n              const itemObj = {};\n              if (valPart) {\n                itemObj[key] = parseScalarOrFlow(valPart);\n              } else if (index < lines.length && lines[index].indent > blockIndent) {\n                itemObj[key] = parseBlock(lines[index].indent);\n              } else {\n                itemObj[key] = null;\n              }\n              while (index < lines.length && lines[index].indent > blockIndent) {\n                const prevIdx = index;\n                const extra = parseBlock(lines[index].indent);\n                if (extra && typeof extra === \"object\" && !Array.isArray(extra)) {\n                  Object.assign(itemObj, extra);\n                } else {\n                  if (index === prevIdx) index++;\n                  break;\n                }\n              }\n              arr.push(itemObj);\n            } else {\n              arr.push(parseScalarOrFlow(afterDash));\n            }\n          }\n        }\n        return arr;\n      }\n      const obj = {};\n      while (index < lines.length && lines[index].indent >= blockIndent) {\n        if (lines[index].indent > blockIndent) {\n          index++;\n          continue;\n        }\n        const line = lines[index];\n        if (line.content === \"-\" || line.content.startsWith(\"- \")) {\n          break;\n        }\n        const colonIdx = findKeyColonIndex(line.content);\n        if (colonIdx === -1) {\n          index++;\n          continue;\n        }\n        const rawKey = line.content.slice(0, colonIdx).trim();\n        const key = String(parseScalarOrFlow(rawKey));\n        const valPart = line.content.slice(colonIdx + 1).trim();\n        index++;\n        if (valPart) {\n          obj[key] = parseScalarOrFlow(valPart);\n        } else if (index < lines.length && (lines[index].indent > blockIndent || lines[index].indent === blockIndent && (lines[index].content === \"-\" || lines[index].content.startsWith(\"- \")))) {\n          obj[key] = parseBlock(lines[index].indent);\n        } else {\n          obj[key] = null;\n        }\n      }\n      return obj;\n    }\n    return parseBlock(0);\n  }\n  function formatYamlKey(key) {\n    if (/^[a-zA-Z0-9_-]+$/.test(key)) {\n      return key;\n    }\n    return JSON.stringify(key);\n  }\n  function formatYamlScalar(val) {\n    if (val === null || val === void 0) return \"null\";\n    if (typeof val === \"boolean\" || typeof val === \"number\") return String(val);\n    const str = String(val);\n    if (str === \"\" || str === \"true\" || str === \"false\" || str === \"null\" || /^-?\\d+(\\.\\d+)?$/.test(str) || /[:#[\\]{},&*?|<>=!%@`'\"]/.test(str) || /^\\s|\\s$/.test(str)) {\n      return JSON.stringify(str);\n    }\n    return str;\n  }\n  function stringify(value, options) {\n    var _a;\n    const indentStep = (_a = options == null ? void 0 : options.indent) != null ? _a : 2;\n    function serializeNode(node, level) {\n      const pad = \" \".repeat(level * indentStep);\n      if (node === null || node === void 0 || typeof node !== \"object\") {\n        return `${pad}${formatYamlScalar(node)}`;\n      }\n      if (Array.isArray(node)) {\n        if (node.length === 0) {\n          return `${pad}[]`;\n        }\n        return node.map((item) => {\n          if (item === null || item === void 0 || typeof item !== \"object\") {\n            return `${pad}- ${formatYamlScalar(item)}`;\n          }\n          const nested = serializeNode(item, level + 1).trimStart();\n          return `${pad}- ${nested}`;\n        }).join(\"\\n\");\n      }\n      const entries = Object.entries(node);\n      if (entries.length === 0) {\n        return `${pad}{}`;\n      }\n      return entries.map(([k, v]) => {\n        const formattedKey = formatYamlKey(k);\n        if (v === null || v === void 0 || typeof v !== \"object\") {\n          return `${pad}${formattedKey}: ${formatYamlScalar(v)}`;\n        }\n        if (Array.isArray(v) && v.length === 0) {\n          return `${pad}${formattedKey}: []`;\n        }\n        if (!Array.isArray(v) && Object.keys(v).length === 0) {\n          return `${pad}${formattedKey}: {}`;\n        }\n        return `${pad}${formattedKey}:\n${serializeNode(v, level + 1)}`;\n      }).join(\"\\n\");\n    }\n    return serializeNode(value, 0) + \"\\n\";\n  }\n  var yaml_lite_default = {\n    parse,\n    stringify\n  };\n\n  // Experiments/mdx-preview/src/core/logger.ts\n  var listeners = /* @__PURE__ */ new Set();\n  var recentLogs = [];\n  var MAX_LOGS = 100;\n  function logCompilerNotice(category, message, details) {\n    const entry = {\n      timestamp: Date.now(),\n      category,\n      message,\n      details\n    };\n    recentLogs.push(entry);\n    if (recentLogs.length > MAX_LOGS) {\n      recentLogs.shift();\n    }\n    if (typeof console !== \"undefined\" && typeof console.info === \"function\") {\n      if (details !== void 0) {\n        console.info(`[MDX Preview: ${category}] ${message}`, details);\n      } else {\n        console.info(`[MDX Preview: ${category}] ${message}`);\n      }\n    }\n    listeners.forEach((fn) => {\n      try {\n        fn(entry);\n      } catch (e) {\n      }\n    });\n  }\n\n  // Experiments/mdx-preview/src/core/stateParser.ts\n  function isEnumVariable(val) {\n    return typeof val === \"object\" && val !== null && !Array.isArray(val) && \"value\" in val && \"options\" in val && Array.isArray(val.options);\n  }\n  function resolveScalarValue(val) {\n    if (isEnumVariable(val)) {\n      return val.value;\n    }\n    if (typeof val === \"boolean\" || typeof val === \"number\" || typeof val === \"string\") {\n      return val;\n    }\n    return void 0;\n  }\n  function cloneDocumentState(state) {\n    return JSON.parse(JSON.stringify(state));\n  }\n  function extractStateFromFrontmatter(frontmatter, rootKey = \"state\") {\n    var _a;\n    if (!frontmatter || typeof frontmatter !== \"object\") {\n      return { data: {}, variables: {}, arrays: {} };\n    }\n    let rawState = frontmatter[rootKey];\n    if (!rawState || typeof rawState !== \"object\") {\n      if (frontmatter.state && typeof frontmatter.state === \"object\") {\n        rawState = frontmatter.state;\n      } else if (frontmatter.variables && typeof frontmatter.variables === \"object\" || frontmatter.arrays && typeof frontmatter.arrays === \"object\" || frontmatter.data && typeof frontmatter.data === \"object\") {\n        rawState = frontmatter;\n      } else {\n        return { data: {}, variables: {}, arrays: {} };\n      }\n    }\n    const data = rawState.data && typeof rawState.data === \"object\" && !Array.isArray(rawState.data) ? JSON.parse(JSON.stringify(rawState.data)) : {};\n    const variables = {};\n    const arrays = {};\n    const rawVariables = rawState.variables && typeof rawState.variables === \"object\" && !Array.isArray(rawState.variables) ? rawState.variables : {};\n    for (const [key, val] of Object.entries(rawVariables)) {\n      if (key === \"arrays\" && val && typeof val === \"object\" && !Array.isArray(val)) {\n        for (const [arrKey, arrVal] of Object.entries(val)) {\n          if (Array.isArray(arrVal)) {\n            arrays[arrKey] = arrVal.map((item) => resolveScalarValue(item)).filter((item) => item !== void 0);\n          }\n        }\n        continue;\n      }\n      if (Array.isArray(val)) {\n        arrays[key] = val.map((item) => resolveScalarValue(item)).filter((item) => item !== void 0);\n        continue;\n      }\n      if (isEnumVariable(val)) {\n        const opts = Array.isArray(val.options) ? [...val.options] : [];\n        const safeVal = val.value !== null && val.value !== void 0 ? val.value : (_a = opts[0]) != null ? _a : \"\";\n        variables[key] = {\n          value: safeVal,\n          options: opts\n        };\n      } else if (typeof val === \"boolean\" || typeof val === \"number\" || typeof val === \"string\") {\n        variables[key] = val;\n      } else if (val !== null && val !== void 0) {\n        variables[key] = String(val);\n      }\n    }\n    if (rawState.arrays && typeof rawState.arrays === \"object\" && !Array.isArray(rawState.arrays)) {\n      for (const [arrKey, arrVal] of Object.entries(rawState.arrays)) {\n        if (Array.isArray(arrVal)) {\n          arrays[arrKey] = arrVal.map((item) => resolveScalarValue(item)).filter((item) => item !== void 0);\n        }\n      }\n    }\n    return { data, variables, arrays };\n  }\n  function stateToRawYamlObject(state) {\n    const variablesOut = {};\n    for (const [k, v] of Object.entries(state.variables)) {\n      if (isEnumVariable(v)) {\n        variablesOut[k] = {\n          value: v.value,\n          options: [...v.options]\n        };\n      } else {\n        variablesOut[k] = v;\n      }\n    }\n    if (Object.keys(state.arrays).length > 0) {\n      variablesOut.arrays = __spreadValues({}, state.arrays);\n    }\n    return {\n      data: state.data,\n      variables: variablesOut\n    };\n  }\n  function updateMarkdownFrontmatterState(markdown, newState, rootKey = \"state\") {\n    const normalized = String(markdown || \"\").replace(/\\r\\n?|\\u2028|\\u2029/g, \"\\n\");\n    const fmRegex = /^(?:\\uFEFF)?(?:\\s*\\n)*---\\s*\\n([\\s\\S]*?)\\n(?:---|\\.\\.\\.)\\s*(\\n|$)/;\n    const match = normalized.match(fmRegex);\n    let parsedFm = {};\n    let body = normalized;\n    if (match) {\n      try {\n        parsedFm = yaml_lite_default.parse(match[1]) || {};\n      } catch (err) {\n        logCompilerNotice(\"YAML Frontmatter Parse Warning\", (err == null ? void 0 : err.message) || String(err));\n        parsedFm = {};\n      }\n      body = normalized.slice(match[0].length);\n    }\n    parsedFm[rootKey] = stateToRawYamlObject(newState);\n    const yamlStr = yaml_lite_default.stringify(parsedFm, { indent: 2 }).trimEnd();\n    return `---\n${yamlStr}\n---\n${body.startsWith(\"\\n\") ? body : \"\\n\" + body}`;\n  }\n\n  // Experiments/mdx-preview/src/core/conditionEngine.ts\n  var LEFT_OPERAND_PRECEDENCE = [\"var\", \"value\", \"flag\"];\n  var OPERATOR_PRECEDENCE = [\n    \"is\",\n    \"isNot\",\n    \"isTrue\",\n    \"isFalse\",\n    \"comesBefore\",\n    \"isLessThan\",\n    \"isLessOrEquals\",\n    \"isLesOrEquals\",\n    \"comesAfter\",\n    \"isGreaterThan\",\n    \"isGreater\",\n    \"isGreaterOrEquals\",\n    \"isIn\",\n    \"isInArray\",\n    \"isNotIn\",\n    \"isValid\",\n    \"isNotValid\",\n    \"isInValid\"\n  ];\n  function isNumericString(str) {\n    if (typeof str !== \"string\") return false;\n    const trimmed = str.trim();\n    if (trimmed === \"\") return false;\n    return !Number.isNaN(Number(trimmed));\n  }\n  function coerceOperands(left, rawRight, leftIsFromLiteralAttribute) {\n    if (left === void 0) {\n      return { leftVal: void 0, rightVal: rawRight };\n    }\n    if (typeof left === \"number\") {\n      if (typeof rawRight === \"number\") {\n        return { leftVal: left, rightVal: rawRight };\n      }\n      if (typeof rawRight === \"string\" && isNumericString(rawRight)) {\n        return { leftVal: left, rightVal: Number(rawRight.trim()) };\n      }\n      return { leftVal: left, rightVal: rawRight };\n    }\n    if (typeof left === \"boolean\") {\n      if (typeof rawRight === \"boolean\") {\n        return { leftVal: left, rightVal: rawRight };\n      }\n      if (rawRight === \"true\") return { leftVal: left, rightVal: true };\n      if (rawRight === \"false\") return { leftVal: left, rightVal: false };\n      return { leftVal: left, rightVal: rawRight };\n    }\n    if (leftIsFromLiteralAttribute && isNumericString(left) && typeof rawRight === \"string\" && isNumericString(rawRight)) {\n      return { leftVal: Number(left.trim()), rightVal: Number(rawRight.trim()) };\n    }\n    return { leftVal: left, rightVal: rawRight !== void 0 ? String(rawRight) : \"\" };\n  }\n  function evaluateBuiltinExpr(exprName, rawParam, state) {\n    var _a, _b, _c, _d, _e;\n    const paramStr = rawParam !== void 0 && rawParam !== null ? String(rawParam) : \"\";\n    const paramNum = Number(paramStr);\n    const juryHealth = Number(\n      (_b = resolveScalarValue((_a = state.variables.jury_health) != null ? _a : state.variables.juryHealth)) != null ? _b : 0\n    );\n    const scoreVal = Number((_c = resolveScalarValue(state.variables.score)) != null ? _c : 0);\n    const currentSceneVal = String(\n      (_e = resolveScalarValue((_d = state.variables.current_scene) != null ? _d : state.variables.currentScene)) != null ? _e : \"\"\n    );\n    switch (exprName) {\n      case \"isWinning\":\n      case \"is_winning\":\n        return juryHealth >= 1;\n      case \"isLosing\":\n      case \"is_losing\":\n        return juryHealth <= -1;\n      case \"isJuryHung\":\n      case \"is_jury_hung\":\n        return juryHealth > -1 && juryHealth < 1;\n      case \"isScoreAbove\":\n      case \"is_score_above\":\n        return scoreVal > (Number.isNaN(paramNum) ? 0 : paramNum);\n      case \"isScoreBelow\":\n      case \"is_score_below\":\n        return scoreVal < (Number.isNaN(paramNum) ? 0 : paramNum);\n      case \"isScoreEqual\":\n      case \"is_score_equal\":\n        return scoreVal === (Number.isNaN(paramNum) ? 0 : paramNum);\n      case \"isCurrentScene\":\n      case \"is_current_scene\":\n        return currentSceneVal === paramStr;\n      case \"hasVisitedScene\":\n      case \"has_visited_scene\": {\n        const scenes = state.arrays.visited_scenes || state.arrays.visitedScenes || [];\n        return scenes.includes(paramStr);\n      }\n      case \"hasInventoryItem\":\n      case \"has_inventory_item\":\n      case \"hasItem\":\n      case \"has_item\": {\n        const inv = state.arrays.inventory || state.arrays.items || [];\n        return inv.includes(paramStr);\n      }\n      case \"hasHadConversation\":\n      case \"has_had_conversation\": {\n        const convs = state.arrays.completed_conversations || state.arrays.completedConversations || state.arrays.conversations || [];\n        return convs.includes(paramStr);\n      }\n      case \"hasMetCharacter\":\n      case \"has_met_character\":\n      case \"hasMet\":\n      case \"has_met\": {\n        const chars = state.arrays.met_characters || state.arrays.metCharacters || [];\n        return chars.includes(paramStr);\n      }\n      case \"willTestify\":\n      case \"will_testify\": {\n        const witnesses = state.arrays.will_testify || state.arrays.willTestify || [];\n        return witnesses.includes(paramStr);\n      }\n      case \"hasCompletedRoute\":\n      case \"has_completed_route\": {\n        const routes = state.arrays.completed_routes || state.arrays.completedRoutes || [];\n        return routes.includes(paramStr);\n      }\n      default:\n        return null;\n    }\n  }\n  function evaluateDeclarativeAttrs(attrs, state, directiveName = \"if\") {\n    var _a, _b, _c, _d, _e;\n    if (!attrs || typeof attrs !== \"object\") {\n      return true;\n    }\n    if (\"expr\" in attrs && typeof attrs.expr === \"string\") {\n      const exprName = attrs.expr.trim();\n      const rawParam = (_e = (_d = (_c = (_b = (_a = attrs.var) != null ? _a : attrs.value) != null ? _b : attrs.flag) != null ? _c : attrs.item) != null ? _d : attrs.scene) != null ? _e : attrs.character;\n      const builtinResult = evaluateBuiltinExpr(exprName, rawParam, state);\n      const baseBool = builtinResult !== null ? builtinResult : evaluateConditionString(exprName, state);\n      if (\"isTrue\" in attrs && attrs.isTrue !== void 0) {\n        const expected = attrs.isTrue === false || attrs.isTrue === \"false\" ? false : true;\n        return baseBool === expected;\n      }\n      if (\"isFalse\" in attrs && attrs.isFalse !== void 0) {\n        const expected = attrs.isFalse === false || attrs.isFalse === \"false\" ? true : false;\n        return baseBool === expected;\n      }\n      if (\"is\" in attrs && attrs.is !== void 0) {\n        const expected = attrs.is === true || attrs.is === \"true\";\n        return baseBool === expected;\n      }\n      if (\"isNot\" in attrs && attrs.isNot !== void 0) {\n        const unexpected = attrs.isNot === true || attrs.isNot === \"true\";\n        return baseBool !== unexpected;\n      }\n      return baseBool;\n    }\n    const presentLeftKeys = LEFT_OPERAND_PRECEDENCE.filter((k) => k in attrs && attrs[k] !== void 0);\n    const presentOpKeys = OPERATOR_PRECEDENCE.filter((k) => k in attrs && attrs[k] !== void 0);\n    if (presentLeftKeys.length === 0 && \"cond\" in attrs && typeof attrs.cond === \"string\") {\n      return evaluateConditionString(attrs.cond, state);\n    }\n    if (presentLeftKeys.length === 0) {\n      if (\"item\" in attrs && typeof attrs.item === \"string\") {\n        const inv = state.arrays.inventory || state.arrays.items || [];\n        return inv.includes(attrs.item);\n      }\n      if (\"character\" in attrs && typeof attrs.character === \"string\") {\n        const chars = state.arrays.metCharacters || [];\n        return chars.includes(attrs.character);\n      }\n      if (\"scene\" in attrs && typeof attrs.scene === \"string\") {\n        const scenes = state.arrays.visitedScenes || [];\n        return resolveScalarValue(state.variables.currentScene) === attrs.scene || scenes.includes(attrs.scene);\n      }\n      if (presentOpKeys.length > 0) {\n        logCompilerNotice(\n          \"Condition Warning\",\n          `Missing condition base (expected flag, var, value, or expr) in :${directiveName}.`\n        );\n      }\n      return true;\n    }\n    const selectedLeftKey = presentLeftKeys[0];\n    if (presentLeftKeys.length > 1) {\n      const ignored = presentLeftKeys.slice(1).join(\", \");\n      logCompilerNotice(\n        \"Condition Warning\",\n        `Multiple left operands specified in :${directiveName} (found: ${presentLeftKeys.join(\n          \", \"\n        )}). Using '${selectedLeftKey}=\"${attrs[selectedLeftKey]}\"' and ignoring '${ignored}'.`\n      );\n    }\n    const selectedOpKey = presentOpKeys[0];\n    if (presentOpKeys.length > 1) {\n      const ignored = presentOpKeys.slice(1).join(\", \");\n      logCompilerNotice(\n        \"Condition Warning\",\n        `Conflicting operators specified in :${directiveName} (found: ${presentOpKeys.join(\n          \", \"\n        )}). Using '${selectedOpKey}=\"${attrs[selectedOpKey]}\"' and ignoring '${ignored}'.`\n      );\n    }\n    if (selectedLeftKey === \"flag\") {\n      const flagName = String(attrs.flag);\n      const rawFlagVal = state.variables[flagName];\n      const resolved = resolveScalarValue(rawFlagVal);\n      return Boolean(resolved);\n    }\n    const leftIsLiteral = selectedLeftKey === \"value\";\n    const rawLeft = leftIsLiteral ? attrs.value : state.variables[String(attrs.var)];\n    const scalarLeft = resolveScalarValue(rawLeft);\n    if (!selectedOpKey) {\n      return Boolean(scalarLeft);\n    }\n    const rawRight = attrs[selectedOpKey];\n    if (selectedOpKey === \"isValid\" || selectedOpKey === \"isNotValid\" || selectedOpKey === \"isInValid\") {\n      const negate = selectedOpKey === \"isNotValid\" || selectedOpKey === \"isInValid\";\n      const typeSpec = rawRight === \"\" || rawRight === void 0 || rawRight === true || rawRight === \"true\" ? \"enum\" : String(rawRight).toLowerCase().trim();\n      let isValidResult = false;\n      switch (typeSpec) {\n        case \"enum\":\n          if (isEnumVariable(rawLeft)) {\n            isValidResult = rawLeft.options.includes(rawLeft.value);\n          } else {\n            isValidResult = false;\n          }\n          break;\n        case \"boolean\":\n          if (typeof scalarLeft === \"boolean\") {\n            isValidResult = true;\n          } else if (leftIsLiteral && (scalarLeft === \"true\" || scalarLeft === \"false\")) {\n            isValidResult = true;\n          }\n          break;\n        case \"number\":\n          if (typeof scalarLeft === \"number\" && !Number.isNaN(scalarLeft)) {\n            isValidResult = true;\n          } else if (leftIsLiteral && typeof scalarLeft === \"string\" && isNumericString(scalarLeft)) {\n            isValidResult = true;\n          }\n          break;\n        case \"string\":\n          isValidResult = typeof scalarLeft === \"string\";\n          break;\n        default:\n          logCompilerNotice(\n            \"Condition Warning\",\n            `Unknown type '${typeSpec}' passed to ${selectedOpKey}. Expected one of: enum, boolean, number, string.`\n          );\n          isValidResult = false;\n          break;\n      }\n      return negate ? !isValidResult : isValidResult;\n    }\n    if (selectedOpKey === \"isIn\" || selectedOpKey === \"isInArray\" || selectedOpKey === \"isNotIn\") {\n      const negate = selectedOpKey === \"isNotIn\";\n      const arrayName = String(rawRight);\n      const targetArray = state.arrays[arrayName];\n      if (!Array.isArray(targetArray)) {\n        return negate ? true : false;\n      }\n      const found = targetArray.some((item) => {\n        const { leftVal: leftVal2, rightVal: rightVal2 } = coerceOperands(scalarLeft, item, leftIsLiteral);\n        return leftVal2 === rightVal2;\n      });\n      return negate ? !found : found;\n    }\n    if (selectedOpKey === \"isTrue\" || selectedOpKey === \"isFalse\") {\n      const expectedBool = selectedOpKey === \"isTrue\" ? rawRight === false || rawRight === \"false\" ? false : true : rawRight === false || rawRight === \"false\" ? true : false;\n      const { leftVal: leftVal2, rightVal: rightVal2 } = coerceOperands(scalarLeft, expectedBool, leftIsLiteral);\n      if (leftVal2 === void 0) {\n        return false;\n      }\n      return leftVal2 === rightVal2;\n    }\n    const { leftVal, rightVal } = coerceOperands(scalarLeft, rawRight, leftIsLiteral);\n    if (leftVal === void 0) {\n      return selectedOpKey === \"isNot\";\n    }\n    switch (selectedOpKey) {\n      case \"is\":\n        return leftVal === rightVal;\n      case \"isNot\":\n        return leftVal !== rightVal;\n      case \"comesBefore\":\n      case \"isLessThan\":\n        return leftVal < rightVal;\n      case \"isLessOrEquals\":\n      case \"isLesOrEquals\":\n        return leftVal <= rightVal;\n      case \"comesAfter\":\n      case \"isGreaterThan\":\n      case \"isGreater\":\n        return leftVal > rightVal;\n      case \"isGreaterOrEquals\":\n        return leftVal >= rightVal;\n      default:\n        return false;\n    }\n  }\n  function buildEvaluationScope(state) {\n    const flatVars = {};\n    for (const [key, val] of Object.entries(state.variables)) {\n      flatVars[key] = resolveScalarValue(val);\n    }\n    const variablesWithArrays = __spreadProps(__spreadValues({}, flatVars), {\n      arrays: state.arrays\n    });\n    return __spreadValues({\n      data: state.data,\n      variables: variablesWithArrays,\n      arrays: state.arrays,\n      flag: (id) => Boolean(resolveScalarValue(state.variables[id])),\n      getVar: (id) => resolveScalarValue(state.variables[id]),\n      num: (id) => {\n        const v = resolveScalarValue(state.variables[id]);\n        return typeof v === \"number\" ? v : Number(v) || 0;\n      },\n      str: (id) => {\n        const v = resolveScalarValue(state.variables[id]);\n        return v !== void 0 ? String(v) : \"\";\n      },\n      isIn: (val, arrayName) => {\n        const arr = state.arrays[arrayName];\n        return Array.isArray(arr) ? arr.includes(val) : false;\n      },\n      hasItem: (itemId) => {\n        const arr = state.arrays.inventory || state.arrays.items || [];\n        return arr.includes(itemId);\n      },\n      hasMet: (charId) => {\n        const arr = state.arrays.metCharacters || [];\n        return arr.includes(charId);\n      }\n    }, flatVars);\n  }\n  function evaluateCondition(expr, state) {\n    if (typeof expr === \"object\" && expr !== null) {\n      return evaluateDeclarativeAttrs(expr, state);\n    }\n    return evaluateConditionString(String(expr), state);\n  }\n  function evaluateConditionString(expression, state) {\n    if (!expression || typeof expression !== \"string\" || !expression.trim()) {\n      return true;\n    }\n    const trimmed = expression.trim();\n    if (trimmed in state.variables) {\n      return Boolean(resolveScalarValue(state.variables[trimmed]));\n    }\n    try {\n      const scope = buildEvaluationScope(state);\n      const fn = new Function(...Object.keys(scope), `return Boolean(${trimmed});`);\n      return Boolean(fn(...Object.values(scope)));\n    } catch (err) {\n      logCompilerNotice(\"Condition Evaluation Notice\", `\"${trimmed}\": ${(err == null ? void 0 : err.message) || err}`);\n      return false;\n    }\n  }\n  function evaluateDynamicExpression(expression, state) {\n    if (!expression || typeof expression !== \"string\") return \"\";\n    const trimmed = expression.trim();\n    if (trimmed in state.variables) {\n      return resolveScalarValue(state.variables[trimmed]);\n    }\n    try {\n      const scope = buildEvaluationScope(state);\n      const fn = new Function(...Object.keys(scope), `return (${trimmed});`);\n      const res = fn(...Object.values(scope));\n      if (isEnumVariable(res)) {\n        return res.value;\n      }\n      return res;\n    } catch (err) {\n      logCompilerNotice(\"Dynamic Expression Notice\", `\"${trimmed}\": ${(err == null ? void 0 : err.message) || err}`);\n      return `[Expr Error: ${trimmed}]`;\n    }\n  }\n\n  // Experiments/mdx-preview/qownnotes/qownnotes-bridge.ts\n  if (typeof String.prototype.trimEnd !== \"function\") {\n    String.prototype.trimEnd = function() {\n      return this.replace(/\\s+$/, \"\");\n    };\n  }\n  if (typeof String.prototype.trimStart !== \"function\") {\n    String.prototype.trimStart = function() {\n      return this.replace(/^\\s+/, \"\");\n    };\n  }\n  if (typeof Object.entries !== \"function\") {\n    Object.entries = function(obj) {\n      if (obj === null || obj === void 0) return [];\n      const out = [];\n      for (const k of Object.keys(obj)) {\n        out.push([k, obj[k]]);\n      }\n      return out;\n    };\n  }\n  if (typeof Object.values !== \"function\") {\n    Object.values = function(obj) {\n      if (obj === null || obj === void 0) return [];\n      return Object.keys(obj).map((k) => obj[k]);\n    };\n  }\n  if (typeof Object.getOwnPropertyDescriptors !== \"function\") {\n    Object.getOwnPropertyDescriptors = function(obj) {\n      if (obj === null || obj === void 0) return {};\n      const out = {};\n      for (const k of Object.getOwnPropertyNames(obj)) {\n        const desc = Object.getOwnPropertyDescriptor(obj, k);\n        if (desc !== void 0) out[k] = desc;\n      }\n      return out;\n    };\n  }\n  var HEX_COLOR_REGEX = /^#?(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;\n  function escapeHtml(raw) {\n    return String(raw).replace(/&/g, \"&amp;\").replace(/</g, \"&lt;\").replace(/>/g, \"&gt;\").replace(/\"/g, \"&quot;\").replace(/'/g, \"&#39;\");\n  }\n  function escapeCssValue(raw) {\n    return String(raw).replace(/[;{}<>\\\\]/g, \"\").trim();\n  }\n  function validateHexColor(rawHex) {\n    const trimmed = String(rawHex).trim();\n    if (!HEX_COLOR_REGEX.test(trimmed)) {\n      return null;\n    }\n    return trimmed.startsWith(\"#\") ? trimmed : `#${trimmed}`;\n  }\n  function resolveCommonStyleDeclarations(attrs, options = {}) {\n    if (!attrs) return [];\n    const {\n      allowColorAndBackground = true,\n      allowBorderAndRadius = true,\n      allowPaddingAndMargin = true\n    } = options;\n    const decls = [];\n    if (allowColorAndBackground) {\n      if (attrs.color !== void 0) {\n        const val = escapeCssValue(attrs.color);\n        if (val) decls.push(`color: ${val}`);\n      }\n      if (attrs.background !== void 0) {\n        const val = escapeCssValue(attrs.background);\n        if (val) decls.push(`background: ${val}`);\n      }\n    }\n    if (allowBorderAndRadius) {\n      if (attrs.border !== void 0) {\n        const val = escapeCssValue(attrs.border);\n        if (val) decls.push(`border: ${val}`);\n      }\n      if (attrs.radius !== void 0) {\n        const val = escapeCssValue(attrs.radius);\n        if (val) decls.push(`border-radius: ${val}`);\n      }\n    }\n    if (allowPaddingAndMargin) {\n      if (attrs.padding !== void 0) {\n        const val = escapeCssValue(attrs.padding);\n        if (val) decls.push(`padding: ${val}`);\n      }\n      if (attrs.margin !== void 0) {\n        const val = escapeCssValue(attrs.margin);\n        if (val) decls.push(`margin: ${val}`);\n      }\n    }\n    return decls;\n  }\n  function resolveStyleParam(_directiveName, attrs) {\n    var _a, _b;\n    if (!attrs) return {};\n    if (attrs.hex !== void 0) {\n      const normalized = validateHexColor(attrs.hex);\n      if (!normalized) {\n        return {};\n      }\n      return { value: normalized, fromHex: true };\n    }\n    const rawCss = (_b = (_a = attrs.css) != null ? _a : attrs.color) != null ? _b : attrs.name;\n    if (rawCss !== void 0) {\n      const escaped = escapeCssValue(rawCss);\n      if (!escaped) {\n        return {};\n      }\n      return { value: escaped, fromHex: false };\n    }\n    return {};\n  }\n  function resolveBackgroundParam(_directiveName, attrs) {\n    var _a;\n    if (!attrs) return {};\n    if (attrs.hex !== void 0) {\n      const normalized = validateHexColor(attrs.hex);\n      if (!normalized) {\n        return {};\n      }\n      return { property: \"background-color\", value: normalized };\n    }\n    if (attrs.name !== void 0) {\n      const escaped = escapeCssValue(attrs.name);\n      if (!escaped) {\n        return {};\n      }\n      return { property: \"background-color\", value: escaped };\n    }\n    const rawCss = (_a = attrs.css) != null ? _a : attrs.background;\n    if (rawCss !== void 0) {\n      const escaped = escapeCssValue(rawCss);\n      if (!escaped) {\n        return {};\n      }\n      return { property: \"background\", value: escaped };\n    }\n    return {};\n  }\n  function resolveAnnotationAttrs(attrs) {\n    var _a, _b;\n    if (!attrs) return {};\n    const rawMsg = (_b = (_a = attrs.message) != null ? _a : attrs.comment) != null ? _b : attrs.note;\n    const message = rawMsg !== void 0 && String(rawMsg).trim() !== \"\" ? String(rawMsg).trim() : void 0;\n    return { message };\n  }\n  function resolveBorderAttrs(attrs) {\n    if (!attrs) return {};\n    const rawCss = attrs.css !== void 0 ? escapeCssValue(attrs.css) : attrs.border !== void 0 ? escapeCssValue(attrs.border) : \"\";\n    const rawRadius = attrs.radius !== void 0 ? escapeCssValue(attrs.radius) : \"\";\n    return {\n      css: rawCss || void 0,\n      radius: rawRadius || void 0\n    };\n  }\n  function parseDirectiveAttributes(rawAttrBlock) {\n    const trimmed = rawAttrBlock.trim();\n    if (!trimmed) {\n      return { validSyntax: true, attributes: {} };\n    }\n    if (!trimmed.startsWith(\"{\") || !trimmed.endsWith(\"}\")) {\n      return { validSyntax: false, attributes: {} };\n    }\n    const inner = trimmed.slice(1, -1).trim();\n    if (!inner) {\n      return { validSyntax: true, attributes: {} };\n    }\n    const attributes = {};\n    const classes = [];\n    let i = 0;\n    while (i < inner.length) {\n      while (i < inner.length && (inner[i] === \" \" || inner[i] === \"\t\" || inner[i] === \",\")) {\n        i++;\n      }\n      if (i >= inner.length) break;\n      const ch = inner[i];\n      if (ch === \"#\" || ch === \".\") {\n        const prefix = ch;\n        i++;\n        let token = \"\";\n        while (i < inner.length && inner[i] !== \" \" && inner[i] !== \"\t\" && inner[i] !== \",\" && inner[i] !== '\"' && inner[i] !== \"'\") {\n          token += inner[i];\n          i++;\n        }\n        if (!token) {\n          return { validSyntax: false, attributes: {} };\n        }\n        if (prefix === \"#\") {\n          attributes.id = token;\n        } else {\n          classes.push(token);\n        }\n        continue;\n      }\n      let key = \"\";\n      while (i < inner.length && inner[i] !== \"=\" && inner[i] !== \" \" && inner[i] !== \"\t\" && inner[i] !== \",\") {\n        if (inner[i] === '\"' || inner[i] === \"'\" || inner[i] === \"{\" || inner[i] === \"}\") {\n          return { validSyntax: false, attributes: {} };\n        }\n        key += inner[i];\n        i++;\n      }\n      if (!key) {\n        return { validSyntax: false, attributes: {} };\n      }\n      while (i < inner.length && (inner[i] === \" \" || inner[i] === \"\t\")) {\n        i++;\n      }\n      if (i >= inner.length || inner[i] !== \"=\") {\n        attributes[key] = \"\";\n        continue;\n      }\n      i++;\n      while (i < inner.length && (inner[i] === \" \" || inner[i] === \"\t\")) {\n        i++;\n      }\n      if (i >= inner.length) {\n        return { validSyntax: false, attributes: {} };\n      }\n      const valStart = inner[i];\n      if (valStart === '\"' || valStart === \"'\") {\n        const quote = valStart;\n        i++;\n        let val = \"\";\n        let closed = false;\n        while (i < inner.length) {\n          const c = inner[i];\n          if (c === \"\\\\\" && i + 1 < inner.length) {\n            i++;\n            val += inner[i];\n            i++;\n            continue;\n          }\n          if (c === quote) {\n            closed = true;\n            i++;\n            break;\n          }\n          val += c;\n          i++;\n        }\n        if (!closed) {\n          return { validSyntax: false, attributes: {} };\n        }\n        attributes[key] = val;\n      } else {\n        let val = \"\";\n        while (i < inner.length && inner[i] !== \" \" && inner[i] !== \"\t\" && inner[i] !== \",\") {\n          if (inner[i] === '\"' || inner[i] === \"'\") {\n            return { validSyntax: false, attributes: {} };\n          }\n          val += inner[i];\n          i++;\n        }\n        attributes[key] = val;\n      }\n    }\n    if (classes.length > 0) {\n      attributes.class = classes.join(\" \");\n    }\n    return { validSyntax: true, attributes };\n  }\n  function analyzeContainerDirectives(fullText) {\n    const lines = fullText.split(/\\r?\\n/);\n    const matchedContainers = [];\n    const unclosedOpenLines = /* @__PURE__ */ new Set();\n    const orphanCloseLines = /* @__PURE__ */ new Set();\n    let inYamlFrontmatter = false;\n    let inCodeFence = false;\n    const openStack = [];\n    for (let i = 0; i < lines.length; i++) {\n      const line = lines[i];\n      if (i === 0 && /^---\\s*$/.test(line)) {\n        inYamlFrontmatter = true;\n        continue;\n      }\n      if (inYamlFrontmatter) {\n        if (/^(?:---|\\.\\.\\.)\\s*$/.test(line)) {\n          inYamlFrontmatter = false;\n        }\n        continue;\n      }\n      if (/^\\s*(?:```|~~~)/.test(line)) {\n        inCodeFence = !inCodeFence;\n        continue;\n      }\n      if (inCodeFence) {\n        continue;\n      }\n      const openMatch = line.match(/^\\s*(:{3,})([a-zA-Z0-9_-]+)(.*)$/);\n      if (openMatch) {\n        const colons = openMatch[1].length;\n        const name = openMatch[2];\n        const rawAttributes = openMatch[3] || \"\";\n        while (openStack.length > 0 && openStack[openStack.length - 1].colons <= colons) {\n          const unclosed = openStack.pop();\n          unclosedOpenLines.add(unclosed.lineIndex);\n        }\n        openStack.push({\n          lineIndex: i,\n          colons,\n          name,\n          rawAttributes\n        });\n        continue;\n      }\n      const closeMatch = line.match(/^\\s*(:{3,})\\s*$/);\n      if (closeMatch) {\n        const closeColons = closeMatch[1].length;\n        let matchIdx = -1;\n        for (let s = openStack.length - 1; s >= 0; s--) {\n          if (openStack[s].colons === closeColons) {\n            matchIdx = s;\n            break;\n          }\n          if (openStack[s].colons > closeColons) {\n            break;\n          }\n        }\n        if (matchIdx === -1) {\n          orphanCloseLines.add(i);\n          continue;\n        }\n        while (openStack.length - 1 > matchIdx) {\n          const unclosedInner = openStack.pop();\n          unclosedOpenLines.add(unclosedInner.lineIndex);\n        }\n        const matchedOpen = openStack.pop();\n        matchedContainers.push({\n          startLine: matchedOpen.lineIndex,\n          endLine: i,\n          colons: matchedOpen.colons,\n          name: matchedOpen.name,\n          rawAttributes: matchedOpen.rawAttributes\n        });\n      }\n    }\n    while (openStack.length > 0) {\n      const unclosed = openStack.pop();\n      unclosedOpenLines.add(unclosed.lineIndex);\n    }\n    matchedContainers.sort((a, b) => a.startLine - b.startLine);\n    const topLevelContainers = [];\n    for (const container of matchedContainers) {\n      const lastTop = topLevelContainers[topLevelContainers.length - 1];\n      if (!lastTop || container.startLine > lastTop.endLine) {\n        topLevelContainers.push(container);\n      }\n    }\n    return {\n      matchedContainers,\n      topLevelContainers,\n      unclosedOpenLines,\n      orphanCloseLines\n    };\n  }\n  function styleObjectToString(styleObj) {\n    if (!styleObj) return \"\";\n    if (typeof styleObj === \"string\") return styleObj;\n    const parts = [];\n    for (const [k, v] of Object.entries(styleObj)) {\n      if (v === void 0 || v === null || v === \"\") continue;\n      const cssKey = k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);\n      parts.push(`${cssKey}: ${escapeCssValue(String(v))}`);\n    }\n    return parts.join(\"; \");\n  }\n  function flattenChildrenArray(items, out = []) {\n    for (let i = 0; i < items.length; i++) {\n      const item = items[i];\n      if (Array.isArray(item)) {\n        flattenChildrenArray(item, out);\n      } else {\n        out.push(item);\n      }\n    }\n    return out;\n  }\n  function createReactShimElement(type, props, ...children) {\n    const flatChildren = flattenChildrenArray(children).filter((c) => c !== null && c !== void 0 && c !== false).map((c) => String(c)).join(\"\");\n    if (typeof type === \"function\") {\n      const res = type(__spreadProps(__spreadValues({}, props || {}), { children: flatChildren }));\n      return res !== null && res !== void 0 ? String(res) : \"\";\n    }\n    const tag = typeof type === \"string\" && type ? type : \"span\";\n    const attrParts = [];\n    if (props && typeof props === \"object\") {\n      if (props.style) {\n        const styleStr = styleObjectToString(props.style);\n        if (styleStr) {\n          attrParts.push(`style=\"${escapeHtml(styleStr)}\"`);\n        }\n      }\n      if (props.className || props.class) {\n        attrParts.push(`class=\"${escapeHtml(String(props.className || props.class))}\"`);\n      }\n      if (props.title) {\n        attrParts.push(`title=\"${escapeHtml(String(props.title))}\"`);\n      }\n    }\n    const openTag = attrParts.length > 0 ? `<${tag} ${attrParts.join(\" \")}>` : `<${tag}>`;\n    return `${openTag}${flatChildren}</${tag}>`;\n  }\n  function compileQOwnNotesCustomDirectives(sourceCode) {\n    if (!sourceCode || !sourceCode.trim()) {\n      return { registry: {}, error: null };\n    }\n    try {\n      const transformed = sourceCode.replace(/export\\s+default\\s+/, \"return \");\n      const reactShim = {\n        createElement: createReactShimElement,\n        Fragment: \"span\"\n      };\n      const factory = new Function(\"React\", transformed);\n      const exported = factory(reactShim);\n      if (exported && typeof exported === \"object\") {\n        return { registry: exported, error: null };\n      }\n      return {\n        registry: {},\n        error: \"Custom directives file must export a default object mapping directive names to functions.\"\n      };\n    } catch (err) {\n      return {\n        registry: {},\n        error: (err == null ? void 0 : err.message) || String(err)\n      };\n    }\n  }\n  function formatCustomHandlerResult(result, defaultTag) {\n    if (result === null || result === void 0 || result === false) {\n      return \"\";\n    }\n    if (typeof result === \"string\") {\n      return result;\n    }\n    if (typeof result === \"object\") {\n      const tag = result.tag || defaultTag;\n      const styleStr = styleObjectToString(result.style);\n      const titleAttr = result.title ? ` title=\"${escapeHtml(String(result.title))}\"` : \"\";\n      const styleAttr = styleStr ? ` style=\"${escapeHtml(styleStr)}\"` : \"\";\n      const inner = result.html !== void 0 ? String(result.html) : result.text !== void 0 ? escapeHtml(String(result.text)) : \"\";\n      return `<${tag}${styleAttr}${titleAttr}>${inner}</${tag}>`;\n    }\n    return String(result);\n  }\n  function evaluateSingleDirective(kind, name, label, attrs, innerContent, state, frontmatter, customRegistry) {\n    var _a, _b, _c, _d;\n    const evalCond = (expr) => evaluateCondition(expr, state);\n    const evalExpr = (expr) => evaluateDynamicExpression(expr, state);\n    if (customRegistry && typeof customRegistry[name] === \"function\") {\n      try {\n        const ctx = {\n          kind,\n          name,\n          label,\n          attrs,\n          state,\n          frontmatter,\n          children: innerContent,\n          evaluateCondition: evalCond,\n          evaluateExpression: evalExpr\n        };\n        const res = customRegistry[name](ctx);\n        return formatCustomHandlerResult(res, kind === \"container\" ? \"div\" : \"span\");\n      } catch (err) {\n        return `<span style=\"color: #e11d48; font-family: monospace;\">[Error in :${escapeHtml(\n          name\n        )}: ${escapeHtml((err == null ? void 0 : err.message) || String(err))}]</span>`;\n      }\n    }\n    switch (name) {\n      case \"if\":\n      case \"unless\": {\n        const condResult = evaluateCondition(attrs, state);\n        const show = name === \"if\" ? condResult : !condResult;\n        if (!show) {\n          return \"\";\n        }\n        const commonDecls = resolveCommonStyleDeclarations(attrs);\n        if (kind === \"container\") {\n          if (commonDecls.length > 0) {\n            const tag = innerContent.includes(\"\\n\\n\") ? \"div\" : \"p\";\n            return `<${tag} style=\"${escapeHtml(commonDecls.join(\"; \"))};\">${innerContent}</${tag}>`;\n          }\n          return innerContent;\n        }\n        const styleAttr = commonDecls.length > 0 ? ` style=\"${escapeHtml(commonDecls.join(\"; \"))};\"` : \"\";\n        return `<span${styleAttr}>${innerContent}</span>`;\n      }\n      case \"var\": {\n        const target = label || attrs.name || attrs.var || attrs.id;\n        let val = \"\";\n        if (attrs.expr) {\n          val = evalExpr(attrs.expr);\n        } else if (target) {\n          const rawVar = (_a = state.variables) == null ? void 0 : _a[target];\n          if (rawVar !== void 0) {\n            val = resolveScalarValue(rawVar);\n          } else if (frontmatter && target in frontmatter) {\n            val = resolveScalarValue(frontmatter[target]);\n          } else {\n            val = evalExpr(target);\n          }\n        }\n        const text = escapeHtml(String(val !== void 0 && val !== null ? val : \"\"));\n        const styles = resolveCommonStyleDeclarations(attrs);\n        const styleAttr = styles.length > 0 ? ` style=\"${escapeHtml(styles.join(\"; \"))};\"` : \"\";\n        return `<span class=\"cd-var-pill\"${styleAttr}>${text}</span>`;\n      }\n      case \"flag\": {\n        const key = label || attrs.name || attrs.flag || \"\";\n        const raw = (_b = state.variables) == null ? void 0 : _b[key];\n        const active = Boolean(resolveScalarValue(raw));\n        const bg = active ? \"#064e3b\" : \"#1e293b\";\n        const fg = active ? \"#34d399\" : \"#94a3b8\";\n        const styles = [\n          `background-color: ${bg}`,\n          `color: ${fg}`,\n          \"font-family: monospace\",\n          \"font-size: small\",\n          \"padding: 1px 5px\",\n          ...resolveCommonStyleDeclarations(attrs)\n        ];\n        return `<span class=\"cd-flag-pill\" style=\"${escapeHtml(styles.join(\"; \"))};\">${escapeHtml(\n          key\n        )}: <strong>${active ? \"TRUE\" : \"FALSE\"}</strong></span>`;\n      }\n      case \"color\": {\n        const { value } = resolveStyleParam(\"color\", attrs);\n        const tag = kind === \"container\" ? innerContent.includes(\"\\n\\n\") ? \"div\" : \"p\" : \"span\";\n        const styles = resolveCommonStyleDeclarations(attrs);\n        if (value) {\n          styles.push(`color: ${value}`);\n        }\n        const styleAttr = styles.length > 0 ? ` style=\"${escapeHtml(styles.join(\"; \"))};\"` : \"\";\n        return `<${tag}${styleAttr}>${innerContent}</${tag}>`;\n      }\n      case \"background\": {\n        const { property, value } = resolveBackgroundParam(\"background\", attrs);\n        const tag = kind === \"container\" ? innerContent.includes(\"\\n\\n\") ? \"div\" : \"p\" : \"span\";\n        const pad = tag === \"span\" ? \"1px 5px\" : \"6px 10px\";\n        const styles = [];\n        if (property && value) {\n          styles.push(`${property}: ${value}`);\n          if (attrs.padding === void 0) styles.push(`padding: ${pad}`);\n        }\n        styles.push(...resolveCommonStyleDeclarations(attrs));\n        if (property && value) {\n          styles.push(`${property}: ${value}`);\n        }\n        const styleAttr = styles.length > 0 ? ` style=\"${escapeHtml(styles.join(\"; \"))};\"` : \"\";\n        return `<${tag}${styleAttr}>${innerContent}</${tag}>`;\n      }\n      case \"border\": {\n        const { css } = resolveBorderAttrs(attrs);\n        const tag = kind === \"container\" ? innerContent.includes(\"\\n\\n\") ? \"div\" : \"p\" : \"span\";\n        const styles = resolveCommonStyleDeclarations(attrs);\n        if (css) styles.push(`border: ${css}`);\n        const styleAttr = styles.length > 0 ? ` style=\"${escapeHtml(styles.join(\"; \"))};\"` : \"\";\n        return `<${tag}${styleAttr}>${innerContent}</${tag}>`;\n      }\n      case \"comment\": {\n        const { message } = resolveAnnotationAttrs(attrs);\n        const userDecls = resolveCommonStyleDeclarations(attrs, { allowColorAndBackground: false });\n        const styles = [\n          \"background-color: #fef3c7\",\n          \"color: #92400e\",\n          \"border-bottom: 2px dashed #f59e0b\",\n          \"padding: 1px 4px\",\n          ...userDecls\n        ];\n        const titleAttr = message ? ` title=\"${escapeHtml(message)}\"` : \"\";\n        if (kind !== \"container\") {\n          const bodySpan = `<span class=\"cd-comment-span\" style=\"${escapeHtml(\n            styles.join(\"; \")\n          )};\"${titleAttr}>${innerContent}</span>`;\n          if (!message) {\n            return bodySpan;\n          }\n          const chipStyles = [\n            \"background-color: #fde68a\",\n            \"color: #78350f\",\n            \"border-bottom: 2px dashed #f59e0b\",\n            \"font-family: monospace\",\n            \"font-size: small\",\n            \"font-weight: bold\",\n            \"padding: 1px 4px\"\n          ];\n          const chipSpan = `<span class=\"cd-comment-chip\" title=\"${escapeHtml(\n            message\n          )}\" style=\"${escapeHtml(chipStyles.join(\"; \"))};\">[${escapeHtml(message)}]</span>`;\n          return `${bodySpan}${chipSpan}`;\n        }\n        const tag = innerContent.includes(\"\\n\\n\") ? \"div\" : \"p\";\n        const chipHtml = message ? ` <span class=\"cd-comment-chip\" title=\"${escapeHtml(\n          message\n        )}\" style=\"background-color: #fde68a; color: #78350f; font-family: monospace; font-size: small; font-weight: bold; padding: 0px 4px;\">[${escapeHtml(\n          message\n        )}]</span>` : \"\";\n        return `<${tag} class=\"cd-comment-span\" style=\"${escapeHtml(\n          styles.join(\"; \")\n        )};\"${titleAttr}>${innerContent}${chipHtml}</${tag}>`;\n      }\n      case \"todo\": {\n        const { message } = resolveAnnotationAttrs(attrs);\n        const userDecls = resolveCommonStyleDeclarations(attrs, { allowColorAndBackground: false });\n        const styles = [\n          \"background-color: #ffe4e6\",\n          \"color: #9f1239\",\n          \"border-bottom: 2px solid #f43f5e\",\n          \"padding: 1px 4px\",\n          ...userDecls\n        ];\n        const titleAttr = message ? ` title=\"${escapeHtml(message)}\"` : \"\";\n        if (kind !== \"container\") {\n          const badgeStyles = [\n            \"background-color: #e11d48\",\n            \"color: #ffffff\",\n            \"border-bottom: 2px solid #f43f5e\",\n            \"font-family: monospace\",\n            \"font-size: small\",\n            \"font-weight: bold\",\n            \"padding: 1px 4px\"\n          ];\n          const badgeSpan = `<span class=\"cd-todo-badge\" style=\"${escapeHtml(\n            badgeStyles.join(\"; \")\n          )};\"${titleAttr}>TODO</span>`;\n          const bodySpan = `<span class=\"cd-todo-span\" style=\"${escapeHtml(\n            styles.join(\"; \")\n          )};\"${titleAttr}>${innerContent}</span>`;\n          if (!message) {\n            return `${badgeSpan}${bodySpan}`;\n          }\n          const chipStyles = [\n            \"background-color: #fecdd3\",\n            \"color: #881337\",\n            \"border-bottom: 2px solid #f43f5e\",\n            \"font-family: monospace\",\n            \"font-size: small\",\n            \"font-weight: bold\",\n            \"padding: 1px 4px\"\n          ];\n          const chipSpan = `<span class=\"cd-comment-chip cd-todo-chip\" title=\"${escapeHtml(\n            message\n          )}\" style=\"${escapeHtml(chipStyles.join(\"; \"))};\">[${escapeHtml(message)}]</span>`;\n          return `${badgeSpan}${bodySpan}${chipSpan}`;\n        }\n        const tag = innerContent.includes(\"\\n\\n\") ? \"div\" : \"p\";\n        const badgeHtml = `<span class=\"cd-todo-badge\" style=\"background-color: #e11d48; color: #ffffff; font-family: monospace; font-size: small; font-weight: bold; padding: 0px 4px;\">TODO</span> `;\n        const chipHtml = message ? ` <span class=\"cd-comment-chip cd-todo-chip\" title=\"${escapeHtml(\n          message\n        )}\" style=\"background-color: #fecdd3; color: #881337; font-family: monospace; font-size: small; font-weight: bold; padding: 0px 4px;\">[${escapeHtml(\n          message\n        )}]</span>` : \"\";\n        return `<${tag} class=\"cd-todo-span\" style=\"${escapeHtml(\n          styles.join(\"; \")\n        )};\"${titleAttr}>${badgeHtml}${innerContent}${chipHtml}</${tag}>`;\n      }\n      case \"badge\": {\n        const variant = attrs.variant || \"info\";\n        const palette = {\n          success: { bg: \"#064e3b\", fg: \"#34d399\" },\n          danger: { bg: \"#881337\", fg: \"#fda4af\" },\n          warning: { bg: \"#78350f\", fg: \"#fcd34d\" },\n          purple: { bg: \"#4c1d95\", fg: \"#c4b5fd\" },\n          info: { bg: \"#1e3a8a\", fg: \"#93c5fd\" }\n        };\n        const colors = palette[variant] || palette.info;\n        const text = innerContent || escapeHtml(attrs.text || \"Badge\");\n        const styles = [\n          `background-color: ${colors.bg}`,\n          `color: ${colors.fg}`,\n          \"font-family: monospace\",\n          \"font-size: small\",\n          \"font-weight: bold\",\n          \"padding: 1px 6px\",\n          ...resolveCommonStyleDeclarations(attrs, {\n            allowColorAndBackground: false,\n            allowBorderAndRadius: false\n          })\n        ];\n        return `<span class=\"cd-badge\" style=\"${escapeHtml(styles.join(\"; \"))};\">${text}</span>`;\n      }\n      case \"callout\": {\n        const type = attrs.type || \"info\";\n        const borderColors = {\n          info: { border: \"#3b82f6\", bg: \"#eff6ff\", title: \"#1d4ed8\" },\n          warning: { border: \"#f59e0b\", bg: \"#fffbeb\", title: \"#b45309\" },\n          danger: { border: \"#ef4444\", bg: \"#fef2f2\", title: \"#b91c1c\" },\n          success: { border: \"#10b981\", bg: \"#ecfdf5\", title: \"#047857\" }\n        };\n        const theme = borderColors[type] || borderColors.info;\n        const attrLabel = (_c = attrs.label) != null ? _c : attrs.title;\n        const attrBody = (_d = attrs.children) != null ? _d : attrs.text;\n        let resolvedTitle;\n        let resolvedBody;\n        if (kind === \"container\") {\n          resolvedTitle = attrLabel != null ? attrLabel : label;\n          resolvedBody = innerContent ? innerContent : attrBody ? escapeHtml(attrBody) : \"\";\n        } else if (attrLabel !== void 0) {\n          resolvedTitle = attrLabel;\n          resolvedBody = innerContent ? innerContent : attrBody ? escapeHtml(attrBody) : \"\";\n        } else if (attrBody !== void 0) {\n          resolvedTitle = label;\n          resolvedBody = escapeHtml(attrBody);\n        } else {\n          resolvedTitle = void 0;\n          resolvedBody = innerContent;\n        }\n        const commonDecls = resolveCommonStyleDeclarations(attrs);\n        if (kind === \"text\") {\n          if (!resolvedTitle) {\n            const spanStyles = [\n              `border-left: 3px solid ${theme.border}`,\n              `background-color: ${theme.bg}`,\n              \"padding: 1px 6px\",\n              ...commonDecls\n            ];\n            return `<span class=\"cd-callout\" style=\"${escapeHtml(\n              spanStyles.join(\"; \")\n            )};\">${resolvedBody}</span>`;\n          }\n          const titleStyles = [\n            `border-left: 3px solid ${theme.border}`,\n            `background-color: ${theme.bg}`,\n            \"font-weight: bold\",\n            `color: ${theme.title}`,\n            \"padding: 1px 4px 1px 6px\",\n            ...resolveCommonStyleDeclarations(attrs, {\n              allowColorAndBackground: false,\n              allowPaddingAndMargin: false\n            })\n          ];\n          if (attrs.background !== void 0) {\n            const bgVal = escapeCssValue(attrs.background);\n            if (bgVal) titleStyles.push(`background: ${bgVal}`);\n          }\n          const bodyStyles = [\n            `background-color: ${theme.bg}`,\n            \"padding: 1px 6px 1px 2px\",\n            ...commonDecls\n          ];\n          const titleSpan = `<span class=\"cd-callout-title\" style=\"${escapeHtml(\n            titleStyles.join(\"; \")\n          )};\">${escapeHtml(resolvedTitle)}:</span>`;\n          const bodySpan = `<span class=\"cd-callout\" style=\"${escapeHtml(\n            bodyStyles.join(\"; \")\n          )};\">${resolvedBody}</span>`;\n          return `${titleSpan}${bodySpan}`;\n        }\n        const titleHtml = resolvedTitle ? `<div style=\"font-weight: bold; color: ${theme.title}; margin-bottom: 4px;\">${escapeHtml(\n          resolvedTitle\n        )}</div>` : \"\";\n        const divStyles = [\n          `border-left: 4px solid ${theme.border}`,\n          `background-color: ${theme.bg}`,\n          \"padding: 8px 12px\",\n          \"margin: 8px 0\",\n          ...commonDecls\n        ];\n        return `<div class=\"cd-callout\" style=\"${escapeHtml(\n          divStyles.join(\"; \")\n        )};\">${titleHtml}<div>${resolvedBody}</div></div>`;\n      }\n      case \"dialogue\": {\n        const speaker = attrs.speaker || label || \"Speaker\";\n        const mood = attrs.mood ? ` <span style=\"font-size: small; color: #64748b; font-style: italic;\">(${escapeHtml(\n          attrs.mood\n        )})</span>` : \"\";\n        const styles = [\n          \"border-left: 3px solid #6366f1\",\n          \"padding: 6px 12px\",\n          \"margin: 8px 0\",\n          ...resolveCommonStyleDeclarations(attrs)\n        ];\n        return `<div class=\"cd-dialogue\" style=\"${escapeHtml(\n          styles.join(\"; \")\n        )};\"><div style=\"font-weight: bold; color: #4f46e5;\">${escapeHtml(\n          speaker\n        )}${mood}</div><div>${innerContent}</div></div>`;\n      }\n      case \"choice\": {\n        const flagKey = attrs.flag || attrs.var || \"\";\n        const buttonLabel = attrs.label || label || \"Persist Live State to Default\";\n        const styles = [\n          \"border: 1px solid #4f46e5\",\n          \"background-color: #1e1b4b\",\n          \"color: #e0e7ff\",\n          \"padding: 8px 12px\",\n          \"margin: 8px 0\",\n          ...resolveCommonStyleDeclarations(attrs)\n        ];\n        const targetHint = flagKey ? ` (${escapeHtml(flagKey)})` : \"\";\n        return `<div class=\"cd-choice\" style=\"${escapeHtml(styles.join(\"; \"))};\">${innerContent ? `<div>${innerContent}</div>` : \"\"}<div style=\"margin-top: 4px;\"><span style=\"background-color: #4f46e5; color: #ffffff; font-family: monospace; font-size: small; font-weight: bold; padding: 2px 8px;\">[${escapeHtml(\n          buttonLabel\n        )}${targetHint}]</span></div></div>`;\n      }\n      default:\n        return null;\n    }\n  }\n  function transformInlineDirectivesOnLine(lineText, state, frontmatter, customRegistry) {\n    const len = lineText.length;\n    let out = \"\";\n    let i = 0;\n    while (i < len) {\n      if (lineText[i] === \"`\") {\n        let tickCount = 0;\n        const start = i;\n        while (i < len && lineText[i] === \"`\") {\n          tickCount++;\n          i++;\n        }\n        const closingTicks = \"`\".repeat(tickCount);\n        const closeIdx = lineText.indexOf(closingTicks, i);\n        if (closeIdx !== -1) {\n          i = closeIdx + tickCount;\n          out += lineText.slice(start, i);\n          continue;\n        } else {\n          out += lineText.slice(start);\n          break;\n        }\n      }\n      if (lineText[i] !== \":\") {\n        out += lineText[i];\n        i++;\n        continue;\n      }\n      let colonEnd = i;\n      while (colonEnd < len && lineText[colonEnd] === \":\") {\n        colonEnd++;\n      }\n      const colons = colonEnd - i;\n      const prevChar = i > 0 ? lineText[i - 1] : \"\";\n      const isLeafAtStart = colons === 2 && /^\\s*$/.test(lineText.slice(0, i));\n      const isInline = colons === 1 && (i === 0 || !/[a-zA-Z0-9_\\\\]/.test(prevChar));\n      if (!isLeafAtStart && !isInline) {\n        out += lineText.slice(i, colonEnd);\n        i = colonEnd;\n        continue;\n      }\n      let nameEnd = colonEnd;\n      while (nameEnd < len && /[a-zA-Z0-9_-]/.test(lineText[nameEnd])) {\n        nameEnd++;\n      }\n      if (nameEnd === colonEnd) {\n        out += lineText.slice(i, colonEnd);\n        i = colonEnd;\n        continue;\n      }\n      const name = lineText.slice(colonEnd, nameEnd);\n      let cursor = nameEnd;\n      let hasBracket = false;\n      let labelContent = \"\";\n      if (cursor < len && lineText[cursor] === \"[\") {\n        hasBracket = true;\n        let depth = 0;\n        let j = cursor;\n        const labelStart = cursor + 1;\n        let labelEnd = -1;\n        while (j < len) {\n          const ch = lineText[j];\n          if (ch === \"\\\\\" && j + 1 < len) {\n            j += 2;\n            continue;\n          }\n          if (ch === \"[\") {\n            depth++;\n          } else if (ch === \"]\") {\n            depth--;\n            if (depth === 0) {\n              labelEnd = j;\n              j++;\n              break;\n            }\n          }\n          j++;\n        }\n        if (depth !== 0 || labelEnd === -1) {\n          out += lineText.slice(i, nameEnd);\n          i = nameEnd;\n          continue;\n        }\n        labelContent = lineText.slice(labelStart, labelEnd);\n        cursor = j;\n      }\n      let hasBraces = false;\n      let rawAttrBlock = \"\";\n      if (cursor < len && lineText[cursor] === \"{\") {\n        hasBraces = true;\n        let depth = 0;\n        let inQuote = null;\n        let j = cursor;\n        const braceStart = cursor;\n        let braceEnd = -1;\n        while (j < len) {\n          const ch = lineText[j];\n          if (ch === \"\\\\\" && j + 1 < len) {\n            j += 2;\n            continue;\n          }\n          if (inQuote) {\n            if (ch === inQuote) {\n              inQuote = null;\n            }\n            j++;\n            continue;\n          }\n          if (ch === '\"' || ch === \"'\") {\n            inQuote = ch;\n            j++;\n            continue;\n          }\n          if (ch === \"{\") {\n            depth++;\n          } else if (ch === \"}\") {\n            depth--;\n            if (depth === 0) {\n              j++;\n              braceEnd = j;\n              break;\n            }\n          }\n          j++;\n        }\n        if (depth !== 0 || inQuote !== null || braceEnd === -1) {\n          out += lineText.slice(i, nameEnd);\n          i = nameEnd;\n          continue;\n        }\n        rawAttrBlock = lineText.slice(braceStart, braceEnd);\n        cursor = j;\n      }\n      if (!hasBracket && !hasBraces) {\n        out += lineText.slice(i, cursor);\n        i = cursor;\n        continue;\n      }\n      const parsedAttrs = parseDirectiveAttributes(rawAttrBlock);\n      if (!parsedAttrs.validSyntax) {\n        out += lineText.slice(i, cursor);\n        i = cursor;\n        continue;\n      }\n      const transformedInner = hasBracket ? transformInlineDirectivesOnLine(labelContent, state, frontmatter, customRegistry) : \"\";\n      const kind = isLeafAtStart ? \"leaf\" : \"text\";\n      const rendered = evaluateSingleDirective(\n        kind,\n        name,\n        hasBracket ? labelContent : void 0,\n        parsedAttrs.attributes,\n        transformedInner,\n        state,\n        frontmatter,\n        customRegistry\n      );\n      if (rendered === null) {\n        out += lineText.slice(i, cursor);\n      } else {\n        out += rendered;\n      }\n      i = cursor;\n    }\n    return out;\n  }\n  function transformMarkdownLines(lines, state, frontmatter, customRegistry, isRootDocument) {\n    const joined = lines.join(\"\\n\");\n    const analysis = analyzeContainerDirectives(joined);\n    const topContainers = analysis.topLevelContainers;\n    const containerByStart = /* @__PURE__ */ new Map();\n    for (const c of topContainers) {\n      containerByStart.set(c.startLine, c);\n    }\n    const outLines = [];\n    let inYamlFrontmatter = false;\n    let inCodeFence = false;\n    let i = 0;\n    while (i < lines.length) {\n      const line = lines[i];\n      if (isRootDocument && i === 0 && /^---\\s*$/.test(line)) {\n        inYamlFrontmatter = true;\n        outLines.push(line);\n        i++;\n        continue;\n      }\n      if (inYamlFrontmatter) {\n        outLines.push(line);\n        if (/^(?:---|\\.\\.\\.)\\s*$/.test(line)) {\n          inYamlFrontmatter = false;\n        }\n        i++;\n        continue;\n      }\n      if (/^\\s*(?:```|~~~)/.test(line)) {\n        inCodeFence = !inCodeFence;\n        outLines.push(line);\n        i++;\n        continue;\n      }\n      if (inCodeFence) {\n        outLines.push(line);\n        i++;\n        continue;\n      }\n      const matchedContainer = containerByStart.get(i);\n      if (matchedContainer) {\n        const rawTail = matchedContainer.rawAttributes.trim();\n        let label;\n        let rawAttrBlock = rawTail;\n        if (rawTail.startsWith(\"[\")) {\n          const closeBracket = rawTail.indexOf(\"]\");\n          if (closeBracket !== -1) {\n            label = rawTail.slice(1, closeBracket);\n            rawAttrBlock = rawTail.slice(closeBracket + 1).trim();\n          }\n        }\n        const parsedFenceAttrs = parseDirectiveAttributes(rawAttrBlock);\n        if (!parsedFenceAttrs.validSyntax) {\n          outLines.push(\n            transformInlineDirectivesOnLine(line, state, frontmatter, customRegistry)\n          );\n          i++;\n          continue;\n        }\n        const innerLines = lines.slice(\n          matchedContainer.startLine + 1,\n          matchedContainer.endLine\n        );\n        const transformedInner = transformMarkdownLines(\n          innerLines,\n          state,\n          frontmatter,\n          customRegistry,\n          false\n        );\n        const renderedContainer = evaluateSingleDirective(\n          \"container\",\n          matchedContainer.name,\n          label,\n          parsedFenceAttrs.attributes,\n          transformedInner,\n          state,\n          frontmatter,\n          customRegistry\n        );\n        if (renderedContainer === null) {\n          outLines.push(line);\n          outLines.push(transformedInner);\n          outLines.push(lines[matchedContainer.endLine]);\n        } else if (renderedContainer !== \"\") {\n          outLines.push(renderedContainer);\n        }\n        i = matchedContainer.endLine + 1;\n        continue;\n      }\n      outLines.push(\n        transformInlineDirectivesOnLine(line, state, frontmatter, customRegistry)\n      );\n      i++;\n    }\n    return outLines.join(\"\\n\");\n  }\n  function extractYamlFrontmatterBlock(markdown) {\n    const normalized = String(markdown || \"\").replace(/^\\uFEFF/, \"\").replace(/\\r\\n?|\\u2028|\\u2029/g, \"\\n\");\n    const lines = normalized.split(\"\\n\");\n    let openIdx = -1;\n    const maxScan = Math.min(lines.length, 6);\n    for (let i = 0; i < maxScan; i++) {\n      const trimmed = lines[i].trim();\n      if (trimmed === \"---\") {\n        openIdx = i;\n        break;\n      }\n      if (trimmed !== \"\" && !trimmed.startsWith(\"#\") && i > 0) {\n        break;\n      }\n    }\n    if (openIdx === -1) {\n      return null;\n    }\n    for (let j = openIdx + 1; j < lines.length; j++) {\n      const trimmed = lines[j].trim();\n      if (trimmed === \"---\" || trimmed === \"...\") {\n        return lines.slice(openIdx + 1, j).join(\"\\n\");\n      }\n    }\n    return null;\n  }\n  function hasYamlFrontmatter(markdown) {\n    return extractYamlFrontmatterBlock(markdown) !== null;\n  }\n  function parseMarkdownFrontmatterAndState(markdown, rootKey = \"state\") {\n    const yamlBlock = extractYamlFrontmatterBlock(markdown);\n    if (yamlBlock === null) {\n      return {\n        frontmatter: {},\n        extractedState: { data: {}, variables: {}, arrays: {} },\n        hasStateFrontmatter: false\n      };\n    }\n    try {\n      const parsed = yaml_lite_default.parse(yamlBlock) || {};\n      const extractedState = extractStateFromFrontmatter(parsed, rootKey);\n      const hasStateData = Object.keys(extractedState.variables || {}).length > 0 || Object.keys(extractedState.arrays || {}).length > 0 || Object.keys(extractedState.data || {}).length > 0;\n      const hasStateFrontmatter = Boolean(\n        parsed && typeof parsed === \"object\" && (rootKey in parsed || \"state\" in parsed) || hasStateData\n      );\n      return {\n        frontmatter: parsed,\n        extractedState,\n        hasStateFrontmatter\n      };\n    } catch (e) {\n      return {\n        frontmatter: {},\n        extractedState: { data: {}, variables: {}, arrays: {} },\n        hasStateFrontmatter: false\n      };\n    }\n  }\n  function transformMarkdownForQOwnNotes(markdown, liveState, customRegistry = {}, rootKey = \"state\", fallbackFrontmatter) {\n    const { frontmatter, extractedState, hasStateFrontmatter } = parseMarkdownFrontmatterAndState(markdown, rootKey);\n    const activeState = liveState || extractedState;\n    const activeFrontmatter = Object.keys(frontmatter).length > 0 ? frontmatter : fallbackFrontmatter || {};\n    const normalized = String(markdown || \"\").replace(/\\r\\n?|\\u2028|\\u2029/g, \"\\n\");\n    const lines = normalized.split(\"\\n\");\n    const transformed = transformMarkdownLines(\n      lines,\n      activeState,\n      activeFrontmatter,\n      customRegistry,\n      true\n    );\n    return {\n      markdown: transformed,\n      extractedState,\n      activeState,\n      hasStateFrontmatter\n    };\n  }\n  function buildNoteFileUrl(fullNoteFilePath) {\n    const raw = String(fullNoteFilePath || \"\").trim();\n    if (!raw) {\n      return \"\";\n    }\n    const normalized = raw.replace(/\\\\/g, \"/\");\n    const encodedPath = normalized.split(\"/\").map((seg) => encodeURIComponent(seg)).join(\"/\");\n    if (encodedPath.startsWith(\"/\")) {\n      return `file://${encodedPath}`;\n    }\n    return `file:///${encodedPath}`;\n  }\n  function renderInteractiveStateInspector(defaultState, liveState, noteFileUrl = \"\", debugNoteInfo) {\n    var _a, _b;\n    const actions = [];\n    const baseUrl = String(noteFileUrl || \"\").trim();\n    function makeActionLink(actionCmd, innerHtml, titleText) {\n      const idx = actions.length;\n      actions.push(actionCmd);\n      const href = baseUrl ? `${baseUrl}#__qon_act_${idx}__` : `#__qon_act_${idx}__`;\n      const titleAttr = titleText ? ` title=\"${escapeHtml(titleText)}\"` : \"\";\n      return `<a href=\"${escapeHtml(href)}\"${titleAttr} style=\"text-decoration: none;\">${innerHtml}</a>`;\n    }\n    const varEntries = Object.entries(liveState.variables || {});\n    const arrEntries = Object.entries(liveState.arrays || {});\n    const dataEntries = Object.entries(liveState.data || {});\n    if (varEntries.length === 0 && arrEntries.length === 0 && dataEntries.length === 0) {\n      const debugHtml = debugNoteInfo ? `<br/><span style=\"font-family: monospace; font-size: 10px; color: #94a3b8;\">${escapeHtml(\n        debugNoteInfo\n      )}</span>` : \"\";\n      return {\n        html: `<div style=\"font-family: sans-serif; font-size: 11px; color: #64748b; padding: 4px;\">\n      <b>Custom Directives State</b><br/>\n      <span>No <code>state:</code> block found in current note frontmatter.</span>${debugHtml}\n    </div>`,\n        actions\n      };\n    }\n    const isDirty = JSON.stringify(defaultState) !== JSON.stringify(liveState);\n    const statusBadge = isDirty ? `<span style=\"background-color: #fef3c7; color: #b45309; font-family: monospace; font-size: 10px; font-weight: bold; padding: 1px 4px;\">LIVE MODIFIED</span>` : `<span style=\"background-color: #e2e8f0; color: #475569; font-family: monospace; font-size: 10px; padding: 1px 4px;\">IN SYNC</span>`;\n    const resetBtn = makeActionLink(\n      \"reset\",\n      `<span style=\"background-color: #f1f5f9; color: #334155; font-family: sans-serif; font-size: 10px; padding: 1px 5px; border: 1px solid #cbd5e1;\">Reset</span>`,\n      \"Reset live state to YAML frontmatter defaults\"\n    );\n    const saveBtn = makeActionLink(\n      \"save\",\n      `<span style=\"background-color: #e0f2fe; color: #0369a1; font-family: sans-serif; font-size: 10px; font-weight: bold; padding: 1px 5px; border: 1px solid #7dd3fc;\">Save to YAML</span>`,\n      \"Write current live state to note YAML frontmatter\"\n    );\n    const rows = [];\n    if (varEntries.length > 0) {\n      rows.push(\n        `<div style=\"margin-top: 6px; margin-bottom: 2px; font-size: 10px; font-weight: bold; color: #64748b; text-transform: uppercase;\">Variables (${varEntries.length}) - Click to toggle or edit</div>`\n      );\n      rows.push(`<table width=\"100%\" cellspacing=\"0\" cellpadding=\"2\" style=\"font-size: 11px;\">`);\n      for (const [key, val] of varEntries) {\n        const defVal = (_a = defaultState.variables) == null ? void 0 : _a[key];\n        const changed = JSON.stringify(val) !== JSON.stringify(defVal);\n        const keyStyle = changed ? \"font-family: monospace; font-weight: bold; color: #d97706;\" : \"font-family: monospace; color: #334155;\";\n        const encodedKey = encodeURIComponent(key);\n        let valHtml = \"\";\n        let keyHtml = `${escapeHtml(key)}${changed ? \" *\" : \"\"}`;\n        if (typeof val === \"boolean\") {\n          const bg = val ? \"#064e3b\" : \"#1e293b\";\n          const fg = val ? \"#34d399\" : \"#94a3b8\";\n          const pillHtml = `<span style=\"background-color: ${bg}; color: ${fg}; font-family: monospace; font-weight: bold; padding: 1px 6px;\">${val ? \"TRUE\" : \"FALSE\"}</span>`;\n          valHtml = makeActionLink(\n            `toggle:${encodedKey}`,\n            pillHtml,\n            `Click to toggle ${key}`\n          );\n          keyHtml = makeActionLink(\n            `toggle:${encodedKey}`,\n            `<span style=\"${keyStyle}\">${escapeHtml(key)}${changed ? \" *\" : \"\"}</span>`,\n            `Click to toggle ${key}`\n          );\n        } else if (isEnumVariable(val)) {\n          const optionLinks = val.options.map((opt) => {\n            const optStr = String(opt);\n            const isCurrent = String(val.value) === optStr;\n            const encodedOpt = encodeURIComponent(optStr);\n            if (isCurrent) {\n              return makeActionLink(\n                `enum:${encodedKey}:${encodedOpt}`,\n                `<span style=\"background-color: #312e81; color: #c7d2fe; font-family: monospace; font-weight: bold; padding: 1px 5px;\">${escapeHtml(\n                  optStr\n                )}</span>`,\n                `Current value: ${optStr}`\n              );\n            }\n            return makeActionLink(\n              `enum:${encodedKey}:${encodedOpt}`,\n              `<span style=\"background-color: #f1f5f9; color: #475569; font-family: monospace; padding: 1px 5px;\">${escapeHtml(\n                optStr\n              )}</span>`,\n              `Set ${key} to ${optStr}`\n            );\n          });\n          valHtml = optionLinks.join(\" \");\n        } else if (typeof val === \"number\") {\n          const decBtn = makeActionLink(\n            `dec:${encodedKey}`,\n            `<span style=\"background-color: #f1f5f9; color: #334155; font-family: monospace; font-weight: bold; padding: 0px 5px;\">-</span>`,\n            `Decrement ${key}`\n          );\n          const editNumBtn = makeActionLink(\n            `edit:${encodedKey}`,\n            `<span style=\"font-family: monospace; color: #0284c7; font-weight: bold; padding: 0px 4px;\">${escapeHtml(\n              String(val)\n            )}</span>`,\n            `Click to enter a value for ${key}`\n          );\n          const incBtn = makeActionLink(\n            `inc:${encodedKey}`,\n            `<span style=\"background-color: #f1f5f9; color: #334155; font-family: monospace; font-weight: bold; padding: 0px 5px;\">+</span>`,\n            `Increment ${key}`\n          );\n          valHtml = `${decBtn} ${editNumBtn} ${incBtn}`;\n          keyHtml = makeActionLink(\n            `edit:${encodedKey}`,\n            `<span style=\"${keyStyle}\">${escapeHtml(key)}${changed ? \" *\" : \"\"}</span>`,\n            `Click to edit ${key}`\n          );\n        } else {\n          valHtml = makeActionLink(\n            `edit:${encodedKey}`,\n            `<span style=\"font-family: monospace; color: #0284c7; font-weight: bold;\">${escapeHtml(\n              JSON.stringify(val)\n            )}</span>`,\n            `Click to edit ${key}`\n          );\n          keyHtml = makeActionLink(\n            `edit:${encodedKey}`,\n            `<span style=\"${keyStyle}\">${escapeHtml(key)}${changed ? \" *\" : \"\"}</span>`,\n            `Click to edit ${key}`\n          );\n        }\n        rows.push(\n          `<tr><td style=\"${keyStyle}\">${keyHtml}</td><td align=\"right\">${valHtml}</td></tr>`\n        );\n      }\n      rows.push(`</table>`);\n    }\n    if (arrEntries.length > 0) {\n      rows.push(\n        `<div style=\"margin-top: 6px; margin-bottom: 2px; font-size: 10px; font-weight: bold; color: #64748b; text-transform: uppercase;\">Arrays (${arrEntries.length}) - Click item to toggle or [+] to add</div>`\n      );\n      for (const [arrKey, items] of arrEntries) {\n        const defItems = ((_b = defaultState.arrays) == null ? void 0 : _b[arrKey]) || [];\n        const changed = JSON.stringify(items) !== JSON.stringify(defItems);\n        const encodedArrKey = encodeURIComponent(arrKey);\n        const activeChips = items.map(\n          (item, idx) => makeActionLink(\n            `arr_del:${encodedArrKey}:${idx}`,\n            `<span style=\"background-color: #e2e8f0; color: #0f172a; font-family: monospace; font-size: 10px; padding: 1px 5px;\">${escapeHtml(\n              String(item)\n            )} x</span>`,\n            `Remove \"${String(item)}\" from ${arrKey}`\n          )\n        );\n        const removedDefaultChips = defItems.filter((defItem) => !items.some((it) => String(it) === String(defItem))).map(\n          (defItem) => makeActionLink(\n            `arr_push:${encodedArrKey}:${encodeURIComponent(String(defItem))}`,\n            `<span style=\"background-color: #f8fafc; color: #94a3b8; font-family: monospace; font-size: 10px; padding: 1px 5px;\">+ ${escapeHtml(\n              String(defItem)\n            )}</span>`,\n            `Restore \"${String(defItem)}\" to ${arrKey}`\n          )\n        );\n        const addChip = makeActionLink(\n          `arr_add:${encodedArrKey}`,\n          `<span style=\"background-color: #e0f2fe; color: #0284c7; font-family: monospace; font-size: 10px; font-weight: bold; padding: 1px 5px;\">[+]</span>`,\n          `Add item to ${arrKey}`\n        );\n        const allChips = [...activeChips, ...removedDefaultChips, addChip].join(\" \");\n        rows.push(\n          `<div style=\"font-size: 11px; margin-bottom: 4px;\"><span style=\"font-family: monospace; font-weight: bold; color: ${changed ? \"#d97706\" : \"#334155\"};\">${escapeHtml(arrKey)} (${items.length}):</span> ${allChips}</div>`\n        );\n      }\n    }\n    const html = `<div style=\"font-family: sans-serif; font-size: 11px; padding: 4px;\">\n    <div style=\"margin-bottom: 4px;\"><b>Custom Directives</b> ${statusBadge} ${resetBtn} ${saveBtn}</div>\n    ${rows.join(\"\\n\")}\n  </div>`;\n    return { html, actions };\n  }\n  function renderStateInspectorHtml(defaultState, liveState, debugNoteInfo, noteFileUrl = \"\") {\n    return renderInteractiveStateInspector(defaultState, liveState, noteFileUrl, debugNoteInfo).html;\n  }\n  return __toCommonJS(qownnotes_bridge_exports);\n})();\n\nreturn CustomDirectivesCore;"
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
        var markerIdx = str.indexOf("\n---\n__qon_act_0__");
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
            var probeSuffix = "\n---\n" + lines.join("\n");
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

        var m = selected.match(/^__qon_act_(\d+)__$/);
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
            script.addHighlightingRule("^(__qon_act_\\d+__)$", "__qon_act_", 17, 1, -1);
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
