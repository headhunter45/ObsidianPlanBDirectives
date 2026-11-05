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
  DEFAULT_DOCUMENT_STATE,
  extractStateFromFrontmatter,
  updateMarkdownFrontmatterState,
  createDefaultDirectives,
  compileDirectivesSource,
  compileMarkdownWithDirectives,
  logCompilerNotice,
} from '../src/core';
import {
  CustomDirectivesPluginSettings,
  DEFAULT_SETTINGS,
  CustomDirectivesSettingTab,
} from './settings';
import { StateInspectorLeaf, VIEW_TYPE_STATE_INSPECTOR } from './StateInspectorLeaf';

const DIRECTIVE_SYNTAX_REGEX = /(?:^|\s):{1,3}[a-zA-Z0-9_-]+/;

export default class CustomDirectivesPlugin extends Plugin {
  settings: CustomDirectivesPluginSettings = DEFAULT_SETTINGS;
  directiveRegistry: DirectiveRegistry = createDefaultDirectives();
  private liveStateByPath: Map<string, DocumentState> = new Map();
  private mountedSectionRoots: Set<Root> = new Set();

  async onload(): Promise<void> {
    await this.loadSettings();
    await this.reloadCustomDirectives();

    this.registerView(
      VIEW_TYPE_STATE_INSPECTOR,
      (leaf: WorkspaceLeaf) => new StateInspectorLeaf(leaf, this)
    );

    this.addRibbonIcon('sliders', 'Toggle State Inspector', () => {
      void this.toggleStateInspectorView();
    });

    this.addCommand({
      id: 'toggle-state-inspector',
      name: 'Toggle State Inspector',
      hotkeys: [{ modifiers: ['Mod', 'Shift'], key: 's' }],
      callback: () => {
        void this.toggleStateInspectorView();
      },
    });

    this.addSettingTab(new CustomDirectivesSettingTab(this.app, this));

    this.registerEvent(
      this.app.workspace.on('file-open', () => {
        this.refreshInspectorLeaves();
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
        this.refreshInspectorLeaves();
      })
    );

    this.registerMarkdownPostProcessor(
      (el: HTMLElement, ctx: MarkdownPostProcessorContext) => {
        const sectionInfo = ctx.getSectionInfo(el);
        const rawBlock = sectionInfo
          ? sectionInfo.text
              .split(/\r?\n/)
              .slice(sectionInfo.lineStart, sectionInfo.lineEnd + 1)
              .join('\n')
          : el.innerText || '';

        if (!DIRECTIVE_SYNTAX_REGEX.test(rawBlock)) {
          return;
        }

        const defaultState = extractStateFromFrontmatter(
          ctx.frontmatter || {},
          this.settings.frontmatterRootKey
        );
        const liveState = this.liveStateByPath.get(ctx.sourcePath) || defaultState;

        const handleUpdateState = (updater: StateUpdaterFn) => {
          const nextDefault = updater(defaultState, liveState);
          void this.persistStateToPath(ctx.sourcePath, nextDefault);
        };

        const compiled = compileMarkdownWithDirectives(
          rawBlock,
          liveState,
          this.directiveRegistry,
          handleUpdateState,
          this.settings.frontmatterRootKey
        );

        el.innerHTML = '';
        const mountNode = document.createElement('div');
        mountNode.className = 'custom-directives-rendered-block';
        el.appendChild(mountNode);

        const root = createRoot(mountNode);
        this.mountedSectionRoots.add(root);
        root.render(compiled.element);
      }
    );
  }

  onunload(): void {
    for (const root of this.mountedSectionRoots) {
      root.unmount();
    }
    this.mountedSectionRoots.clear();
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
        return;
      }

      const sourceCode = await this.app.vault.adapter.read(targetPath);
      const { registry, error } = compileDirectivesSource(sourceCode);
      this.directiveRegistry = registry;
      if (error) {
        logCompilerNotice('Obsidian Custom Directives Error', error);
      }
    } catch (err: any) {
      logCompilerNotice(
        'Obsidian Custom Directives Load Warning',
        err?.message || String(err)
      );
      this.directiveRegistry = createDefaultDirectives();
    }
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
    const activeFile = this.app.workspace.getActiveFile();
    const defaultState = this.getActiveFileDefaultState(activeFile);
    if (!activeFile) {
      return { defaultState, liveState: defaultState };
    }
    if (!this.liveStateByPath.has(activeFile.path)) {
      this.liveStateByPath.set(
        activeFile.path,
        JSON.parse(JSON.stringify(defaultState))
      );
    }
    const liveState = this.liveStateByPath.get(activeFile.path) || defaultState;
    return { defaultState, liveState };
  }

  setActiveLiveState(nextState: DocumentState): void {
    const activeFile = this.app.workspace.getActiveFile();
    if (!activeFile) return;
    this.liveStateByPath.set(activeFile.path, nextState);
    this.refreshInspectorLeaves();
    this.app.workspace.trigger('markdown-preview-rerender');
  }

  resetActiveLiveState(): void {
    const activeFile = this.app.workspace.getActiveFile();
    if (!activeFile) return;
    const defaultState = this.getActiveFileDefaultState(activeFile);
    this.liveStateByPath.set(
      activeFile.path,
      JSON.parse(JSON.stringify(defaultState))
    );
    this.refreshInspectorLeaves();
    this.app.workspace.trigger('markdown-preview-rerender');
  }

  async saveActiveLiveStateToFrontmatter(): Promise<void> {
    const activeFile = this.app.workspace.getActiveFile();
    if (!activeFile) return;
    const { liveState } = this.getActiveStates();
    await this.persistStateToPath(activeFile.path, liveState);
    new Notice('Saved live state to YAML frontmatter.');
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
  }

  refreshInspectorLeaves(): void {
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_STATE_INSPECTOR);
    for (const leaf of leaves) {
      if (leaf.view instanceof StateInspectorLeaf) {
        leaf.view.renderInspector();
      }
    }
  }

  async toggleStateInspectorView(): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE_STATE_INSPECTOR);
    if (existing.length > 0) {
      for (const leaf of existing) {
        leaf.detach();
      }
      return;
    }

    const rightLeaf = this.app.workspace.getRightLeaf(false);
    if (rightLeaf) {
      await rightLeaf.setViewState({
        type: VIEW_TYPE_STATE_INSPECTOR,
        active: true,
      });
      this.app.workspace.revealLeaf(rightLeaf);
    }
  }
}

