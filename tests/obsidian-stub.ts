// Just enough of the Obsidian API to load the plugin outside Obsidian.
export class Plugin {
  constructor(public app: any) {}
}
export class TFile {
  constructor(public path: string) {}
}
export class ItemView {}
export class Component {
  load(): void {}
  unload(): void {}
}
export class MarkdownRenderChild extends Component {
  constructor(public containerEl: HTMLElement) {
    super();
  }
}
export class Modal {}
export class Notice {}
export class PluginSettingTab {}
export class Setting {}
export class WorkspaceLeaf {}
export const MarkdownRenderer = {};
export const editorLivePreviewField = {};
export const normalizePath = (p: string) => p;
