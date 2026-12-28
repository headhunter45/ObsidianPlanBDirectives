import { App, PluginSettingTab, Setting, Notice } from 'obsidian';
import type CustomDirectivesPlugin from './main';

export interface CustomDirectivesPluginSettings {
  customDirectivesPath: string;
  frontmatterRootKey: string;
}

export const DEFAULT_SETTINGS: CustomDirectivesPluginSettings = {
  customDirectivesPath: 'scripts/custom-directives.js',
  frontmatterRootKey: 'state',
};

export class CustomDirectivesSettingTab extends PluginSettingTab {
  plugin: CustomDirectivesPlugin;

  constructor(app: App, plugin: CustomDirectivesPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.replaceChildren();

    new Setting(containerEl)
      .setName('Custom directives file path')
      .setDesc(
        'Vault-relative path to a JavaScript or TypeScript file exporting custom directive handlers (default: scripts/custom-directives.js).'
      )
      .addText((text) =>
        text
          .setPlaceholder('scripts/custom-directives.js')
          .setValue(this.plugin.settings.customDirectivesPath)
          .onChange(async (value) => {
            this.plugin.settings.customDirectivesPath =
              value.trim() || 'scripts/custom-directives.js';
            await this.plugin.saveSettings();
          })
      )
      .addButton((btn) =>
        btn
          .setButtonText('Reload Directives')
          .setCta()
          .onClick(async () => {
            await this.plugin.reloadCustomDirectives();
            new Notice(
              `Reloaded custom directives from ${this.plugin.settings.customDirectivesPath}`
            );
          })
      );

    new Setting(containerEl)
      .setName('Frontmatter state root key')
      .setDesc('Top-level YAML frontmatter key holding data, variables, and arrays (default: state).')
      .addText((text) =>
        text
          .setPlaceholder('state')
          .setValue(this.plugin.settings.frontmatterRootKey)
          .onChange(async (value) => {
            this.plugin.settings.frontmatterRootKey = value.trim() || 'state';
            await this.plugin.saveSettings();
          })
      );
  }
}
