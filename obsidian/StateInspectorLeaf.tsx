import React from 'react';
import { createRoot, Root } from 'react-dom/client';
import { ItemView, WorkspaceLeaf } from 'obsidian';
import { StateInspectorDock } from '../src/components/StateInspectorDock';
import type CustomDirectivesPlugin from './main';

export const VIEW_TYPE_STATE_INSPECTOR = 'custom-directives-state-inspector';

export class StateInspectorLeaf extends ItemView {
  plugin: CustomDirectivesPlugin;
  private root: Root | null = null;

  constructor(leaf: WorkspaceLeaf, plugin: CustomDirectivesPlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType(): string {
    return VIEW_TYPE_STATE_INSPECTOR;
  }

  getDisplayText(): string {
    return 'State Inspector';
  }

  getIcon(): string {
    return 'sliders';
  }

  async onOpen(): Promise<void> {
    this.contentEl.innerHTML = '';
    this.contentEl.classList.add('custom-directives-inspector-container');
    this.root = createRoot(this.contentEl);
    this.renderInspector();
  }

  renderInspector(): void {
    if (!this.root) return;

    const { defaultState, liveState } = this.plugin.getActiveStates();

    this.root.render(
      <StateInspectorDock
        isOpen={true}
        onClose={() => {
          this.leaf.detach();
        }}
        defaultState={defaultState}
        liveState={liveState}
        onChangeLiveState={(nextState) => {
          this.plugin.setActiveLiveState(nextState);
        }}
        onSaveToDefault={() => {
          void this.plugin.saveActiveLiveStateToFrontmatter();
        }}
        onResetToDefault={() => {
          this.plugin.resetActiveLiveState();
        }}
      />
    );
  }

  async onClose(): Promise<void> {
    if (this.root) {
      this.root.unmount();
      this.root = null;
    }
  }
}
