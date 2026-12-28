import { createRoot, Root } from 'react-dom/client';
import {
  Plugin,
  TFile,
  WorkspaceLeaf,
  MarkdownPostProcessorContext,
  Notice,
  normalizePath,
} from 'obsidian';
import {
  DocumentState,
  DirectiveRegistry,
  StateUpdaterFn,
  UpdateStateFn,
  DEFAULT_DOCUMENT_STATE,
  cloneDocumentState,
  extractStateFromFrontmatter,
  mergeSavedChangesIntoLive,
  updateMarkdownFrontmatterState,
  createDefaultDirectives,
  compileDirectivesSource,
  compileMarkdownWithDirectives,
  findTopLevelContainerRanges,
  logCompilerNotice,
} from '../src/core';
import {
  CustomDirectivesPluginSettings,
  DEFAULT_SETTINGS,
  CustomDirectivesSettingTab,
} from './settings';
import { StateInspectorLeaf, VIEW_TYPE_STATE_INSPECTOR } from './StateInspectorLeaf';
import {
  createLivePreviewExtension,
  liveStateRefreshEffect,
} from './livePreviewExtension';
import { registerPlanBAssetActions } from './assetActions';

const DIRECTIVE_SYNTAX_REGEX = /(?:^|[^a-zA-Z0-9/]):{1,}[a-zA-Z][a-zA-Z0-9_-]*/;

interface MountedDirectiveSection {
  root: Root;
  el: HTMLElement;
  sourcePath: string;
  rawBlock: string;
  frontmatter: Record<string, any>;
}

export default class CustomDirectivesPlugin extends Plugin {
  settings: CustomDirectivesPluginSettings = DEFAULT_SETTINGS;
  directiveRegistry: DirectiveRegistry = createDefaultDirectives();
  private liveStateByPath: Map<string, DocumentState> = new Map();
  private currentLiveState: DocumentState | null = null;
  private lastMarkdownFile: TFile | null = null;
  private mountedSections: Set<MountedDirectiveSection> = new Set();

  async onload(): Promise<void> {
    await this.loadSettings();
    await this.reloadCustomDirectives();

    this.registerView(
      VIEW_TYPE_STATE_INSPECTOR,
      (leaf: WorkspaceLeaf) => new StateInspectorLeaf(leaf, this)
    );

    this.app.workspace.onLayoutReady(() => {
      void this.ensureStateInspectorLeaf();
    });

    this.addSettingTab(new CustomDirectivesSettingTab(this.app, this));

    this.registerEvent(
      this.app.workspace.on('file-open', (file: TFile | null) => {
        if (file) {
          this.lastMarkdownFile = file;
        }
        this.refreshInspectorLeaves();
      })
    );

    this.registerEvent(
      this.app.workspace.on('active-leaf-change', (leaf: WorkspaceLeaf | null) => {
        const viewFile = (leaf?.view as any)?.file;
        if (viewFile instanceof TFile) {
          this.lastMarkdownFile = viewFile;
          this.refreshInspectorLeaves();
        }
      })
    );

    this.registerEvent(
      this.app.metadataCache.on('changed', (file: TFile) => {
        if (file) {
          this.lastMarkdownFile = file;
        }
        this.refreshInspectorLeaves();
        this.rerenderAllMountedSections();
      })
    );

    this.registerEvent(
      this.app.vault.on('modify', (file: any) => {
        if (
          file &&
          file.path &&
          normalizePath(file.path) === normalizePath(this.settings.customDirectivesPath)
        ) {
          void this.reloadCustomDirectives();
        }
      })
    );

    this.registerMarkdownPostProcessor(
      (el: HTMLElement, ctx: MarkdownPostProcessorContext) => {
        if (ctx.sourcePath) {
          const abstractFile = this.app.vault.getAbstractFileByPath(ctx.sourcePath);
          if (abstractFile instanceof TFile) {
            this.lastMarkdownFile = abstractFile;
          }
        }

        const sectionInfo =
          ctx.getSectionInfo(el) ||
          (el.firstElementChild ? ctx.getSectionInfo(el.firstElementChild as HTMLElement) : null);

        let rawBlock = '';

        if (sectionInfo) {
          const allLines = sectionInfo.text.split(/\r?\n/);
          const containerRanges = findTopLevelContainerRanges(sectionInfo.text);

          // Check if this element falls inside a multi-line `:::` container directive
          for (const range of containerRanges) {
            // If this block is a subsequent paragraph/heading/closing fence inside an already-started container, hide it
            if (sectionInfo.lineStart > range.startLine && sectionInfo.lineStart <= range.endLine) {
              el.hidden = true;
              el.replaceChildren();
              return;
            }
          }

          let sliceStart = sectionInfo.lineStart;
          let sliceEnd = sectionInfo.lineEnd;

          // Expand sliceEnd if any top-level container starts within [sliceStart, sliceEnd]
          let expanded = true;
          while (expanded) {
            expanded = false;
            for (const range of containerRanges) {
              if (
                range.startLine >= sliceStart &&
                range.startLine <= sliceEnd &&
                range.endLine > sliceEnd
              ) {
                sliceEnd = range.endLine;
                expanded = true;
              }
            }
          }

          rawBlock = allLines.slice(sliceStart, sliceEnd + 1).join('\n');
        } else {
          rawBlock = el.textContent || el.innerText || '';
        }

        if (!DIRECTIVE_SYNTAX_REGEX.test(rawBlock)) {
          return;
        }

        el.replaceChildren();
        const root = createRoot(el);
        const section: MountedDirectiveSection = {
          root,
          el,
          sourcePath: ctx.sourcePath || '',
          rawBlock,
          frontmatter: ctx.frontmatter || {},
        };

        this.mountedSections.add(section);
        this.renderDirectiveSection(section);
      }
    );

    this.registerEditorExtension(createLivePreviewExtension(this));
    registerPlanBAssetActions(this);

    // Trigger initial re-render on any already-open Markdown Reading Views & Live Preview views
    window.setTimeout(() => {
      this.rerenderAllMarkdownPreviews();
      this.notifyLivePreviewViews();
      this.refreshInspectorLeaves();
    }, 100);
  }

  getCurrentFilePath(): string {
    return this.getTargetMarkdownFile()?.path || '';
  }

  private getTargetMarkdownFile(): TFile | null {
    const active = this.app.workspace.getActiveFile();
    if (active) {
      this.lastMarkdownFile = active;
      return active;
    }

    const mdLeaves = this.app.workspace.getLeavesOfType('markdown');
    for (const leaf of mdLeaves) {
      const viewFile = (leaf.view as any)?.file;
      if (viewFile instanceof TFile) {
        this.lastMarkdownFile = viewFile;
        return viewFile;
      }
    }

    return this.lastMarkdownFile;
  }

  private renderDirectiveSection(section: MountedDirectiveSection): void {
    const file = section.sourcePath
      ? this.app.vault.getAbstractFileByPath(section.sourcePath)
      : this.getTargetMarkdownFile();

    const defaultState =
      file instanceof TFile
        ? this.getActiveFileDefaultState(file)
        : extractStateFromFrontmatter(
            section.frontmatter,
            this.settings.frontmatterRootKey
          );

    const key = section.sourcePath ? normalizePath(section.sourcePath) : '';
    const liveState =
      (key ? this.liveStateByPath.get(key) : undefined) ||
      this.currentLiveState ||
      defaultState;

    const handleUpdateState: UpdateStateFn = (updater, changedVariables) => {
      const targetPath =
        section.sourcePath || this.getTargetMarkdownFile()?.path || '';
      if (targetPath) {
        void this.applyStateUpdate(targetPath, updater, changedVariables);
      }
    };

    const frontmatter =
      file instanceof TFile
        ? this.getActiveFrontmatter(file, section.frontmatter)
        : section.frontmatter || {};

    const compiled = compileMarkdownWithDirectives(
      section.rawBlock,
      liveState,
      this.directiveRegistry,
      handleUpdateState,
      this.settings.frontmatterRootKey,
      frontmatter
    );

    section.root.render(compiled.element);
  }

  private rerenderAllMountedSections(): void {
    this.notifyLivePreviewViews();

    if (this.mountedSections.size === 0) {
      this.rerenderAllMarkdownPreviews();
      return;
    }

    for (const section of Array.from(this.mountedSections)) {
      this.renderDirectiveSection(section);
    }
  }

  private notifyLivePreviewViews(): void {
    const mdLeaves = this.app.workspace.getLeavesOfType('markdown');
    for (const leaf of mdLeaves) {
      const cm = (leaf.view as any)?.editor?.cm;
      if (cm && typeof cm.dispatch === 'function') {
        try {
          cm.dispatch({
            effects: liveStateRefreshEffect.of(Date.now()),
          });
        } catch {
          // The editor may already be gone.
        }
      }
    }
  }

  private rerenderAllMarkdownPreviews(): void {
    const mdLeaves = this.app.workspace.getLeavesOfType('markdown');
    for (const leaf of mdLeaves) {
      const view = leaf.view as any;
      if (view?.previewMode && typeof view.previewMode.rerender === 'function') {
        try {
          view.previewMode.rerender(true);
        } catch {
          // A view that can't rerender keeps its old output.
        }
      }
    }
  }

  onunload(): void {
    for (const section of this.mountedSections) {
      try {
        section.root.unmount();
      } catch {
        // Already unmounted.
      }
    }
    this.mountedSections.clear();
  }

  async loadSettings(): Promise<void> {
    const saved = await this.loadData();
    this.settings = Object.assign({}, DEFAULT_SETTINGS, saved || {});
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
    await this.reloadCustomDirectives();
  }

  async reloadCustomDirectives(): Promise<void> {
    const targetPath = normalizePath(
      this.settings.customDirectivesPath || 'scripts/custom-directives.js'
    );
    try {
      const exists = await this.app.vault.adapter.exists(targetPath);
      if (!exists) {
        this.directiveRegistry = createDefaultDirectives();
        this.rerenderAllMountedSections();
        return;
      }

      const sourceCode = await this.app.vault.adapter.read(targetPath);
      const { registry, error } = compileDirectivesSource(sourceCode);
      this.directiveRegistry = registry;
      if (error) {
        logCompilerNotice('Obsidian Custom Directives Error', error);
      }
      this.rerenderAllMountedSections();
    } catch (err: any) {
      logCompilerNotice(
        'Obsidian Custom Directives Load Warning',
        err?.message || String(err)
      );
      this.directiveRegistry = createDefaultDirectives();
      this.rerenderAllMountedSections();
    }
  }

  getActiveFrontmatter(
    file: TFile | null = null,
    fallback: Record<string, any> = {}
  ): Record<string, any> {
    const target = file || this.getTargetMarkdownFile();
    if (!target) {
      return fallback || {};
    }
    const cache = this.app.metadataCache.getFileCache(target);
    if (cache?.frontmatter && typeof cache.frontmatter === 'object') {
      return cache.frontmatter;
    }
    return fallback || {};
  }

  getActiveFileDefaultState(file: TFile | null): DocumentState {
    if (!file) {
      return JSON.parse(JSON.stringify(DEFAULT_DOCUMENT_STATE));
    }
    const cache = this.app.metadataCache.getFileCache(file);
    const fm = cache?.frontmatter || {};
    return extractStateFromFrontmatter(fm, this.settings.frontmatterRootKey);
  }

  getActiveStates(): { defaultState: DocumentState; liveState: DocumentState } {
    const activeFile = this.getTargetMarkdownFile();
    const defaultState = this.getActiveFileDefaultState(activeFile);
    if (!activeFile) {
      return {
        defaultState,
        liveState: this.currentLiveState || defaultState,
      };
    }

    const key = normalizePath(activeFile.path);
    const existingLive = this.liveStateByPath.get(key);

    // Initialize liveState if not present, or if existingLive was empty before metadataCache loaded
    if (
      !existingLive ||
      (Object.keys(existingLive.variables).length === 0 &&
        Object.keys(defaultState.variables).length > 0)
    ) {
      const initialLive = JSON.parse(JSON.stringify(defaultState));
      this.liveStateByPath.set(key, initialLive);
      this.currentLiveState = initialLive;
      return { defaultState, liveState: initialLive };
    }

    this.currentLiveState = existingLive;
    return { defaultState, liveState: existingLive };
  }

  setActiveLiveState(nextState: DocumentState): void {
    this.currentLiveState = nextState;
    const activeFile = this.getTargetMarkdownFile();
    if (activeFile) {
      this.liveStateByPath.set(normalizePath(activeFile.path), nextState);
    }
    this.refreshInspectorLeaves();
    this.rerenderAllMountedSections();
  }

  resetActiveLiveState(): void {
    const activeFile = this.getTargetMarkdownFile();
    const defaultState = this.getActiveFileDefaultState(activeFile);
    const resetCopy = JSON.parse(JSON.stringify(defaultState));
    this.currentLiveState = resetCopy;
    if (activeFile) {
      this.liveStateByPath.set(normalizePath(activeFile.path), resetCopy);
    }
    this.refreshInspectorLeaves();
    this.rerenderAllMountedSections();
  }

  async saveActiveLiveStateToFrontmatter(): Promise<void> {
    const activeFile = this.getTargetMarkdownFile();
    if (!activeFile) return;
    const { liveState } = this.getActiveStates();
    await this.persistStateToPath(activeFile.path, liveState);
    new Notice('Saved live state to YAML frontmatter.');
  }

  /**
   * Runs a directive's state update against the current saved and live state, shows the result
   * in open views, and saves it to frontmatter.
   */
  async applyStateUpdate(
    filePath: string,
    updater: StateUpdaterFn,
    changedVariables: string[] = []
  ): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(filePath);
    if (!(file instanceof TFile)) return;

    const key = normalizePath(filePath);
    const defaultState = this.getActiveFileDefaultState(file);
    const liveState = this.liveStateByPath.get(key) || defaultState;
    const nextDefault = updater(
      cloneDocumentState(defaultState),
      cloneDocumentState(liveState)
    );

    const nextLive = mergeSavedChangesIntoLive(
      defaultState,
      nextDefault,
      liveState,
      changedVariables
    );
    this.liveStateByPath.set(key, nextLive);
    if (this.getTargetMarkdownFile()?.path === file.path) {
      this.currentLiveState = nextLive;
    }

    await this.persistStateToPath(filePath, nextDefault);
  }

  async persistStateToPath(filePath: string, nextDefaultState: DocumentState): Promise<void> {
    const abstractFile = this.app.vault.getAbstractFileByPath(filePath);
    if (!abstractFile || !(abstractFile instanceof TFile)) return;

    const rootKey = this.settings.frontmatterRootKey || 'state';

    if (this.app.fileManager && typeof this.app.fileManager.processFrontMatter === 'function') {
      await this.app.fileManager.processFrontMatter(abstractFile, (fm: any) => {
        fm[rootKey] = {
          data: nextDefaultState.data || {},
          variables: {
            ...(nextDefaultState.variables || {}),
            arrays: nextDefaultState.arrays || {},
          },
        };
      });
    } else {
      const content = await this.app.vault.read(abstractFile);
      const updated = updateMarkdownFrontmatterState(content, nextDefaultState, rootKey);
      await this.app.vault.modify(abstractFile, updated);
    }

    this.refreshInspectorLeaves();
    this.rerenderAllMountedSections();
  }

  refreshInspectorLeaves(): void {
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_STATE_INSPECTOR);
    for (const leaf of leaves) {
      if (leaf.view instanceof StateInspectorLeaf) {
        leaf.view.renderInspector();
      }
    }
  }

  async ensureStateInspectorLeaf(): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE_STATE_INSPECTOR);
    if (existing.length > 0) {
      return;
    }

    const rightLeaf = this.app.workspace.getRightLeaf(false);
    if (rightLeaf) {
      await rightLeaf.setViewState({
        type: VIEW_TYPE_STATE_INSPECTOR,
        active: true,
      });
    }
  }
}
