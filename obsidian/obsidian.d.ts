declare module 'obsidian' {
  export class App {
    vault: Vault;
    workspace: Workspace;
    metadataCache: MetadataCache;
    fileManager: FileManager;
  }

  export class Vault {
    adapter: DataAdapter;
    getAbstractFileByPath(path: string): TAbstractFile | null;
    getMarkdownFiles(): TFile[];
    read(file: TFile): Promise<string>;
    modify(file: TFile, data: string): Promise<void>;
    on(name: string, callback: (...args: any[]) => any): EventRef;
  }

  export interface DataAdapter {
    exists(normalizedPath: string): Promise<boolean>;
    read(normalizedPath: string): Promise<string>;
  }

  export class TAbstractFile {
    path: string;
    name: string;
  }

  export class TFile extends TAbstractFile {
    basename: string;
    extension: string;
  }

  export class Workspace {
    getActiveFile(): TFile | null;
    getLeavesOfType(viewType: string): WorkspaceLeaf[];
    getRightLeaf(split: boolean): WorkspaceLeaf | null;
    revealLeaf(leaf: WorkspaceLeaf): void;
    onLayoutReady(callback: () => any): void;
    on(name: string, callback: (...args: any[]) => any): EventRef;
    trigger(name: string, ...data: any[]): void;
  }

  export class WorkspaceLeaf {
    view: View;
    setViewState(viewState: { type: string; active?: boolean }): Promise<void>;
    detach(): void;
  }

  export class MetadataCache {
    getFileCache(file: TFile): { frontmatter?: Record<string, any> } | null;
    on(name: string, callback: (...args: any[]) => any): EventRef;
  }

  export class FileManager {
    processFrontMatter(file: TFile, fn: (frontmatter: any) => void): Promise<void>;
  }

  export interface EventRef {}

  export interface MarkdownPostProcessorContext {
    sourcePath: string;
    frontmatter: Record<string, any> | undefined;
    getSectionInfo(el: HTMLElement): {
      text: string;
      lineStart: number;
      lineEnd: number;
    } | null;
    addChild(child: MarkdownRenderChild): void;
  }

  export class MarkdownRenderChild extends Component {
    containerEl: HTMLElement;
    constructor(containerEl: HTMLElement);
  }

  export class Component {
    load(): void;
    unload(): void;
    addChild<T extends Component>(component: T): T;
    registerEvent(eventRef: EventRef): void;
    registerDomEvent<K extends keyof DocumentEventMap>(
      el: Document,
      type: K,
      callback: (this: Document, ev: DocumentEventMap[K]) => any,
      options?: boolean | AddEventListenerOptions
    ): void;
    registerDomEvent<K extends keyof HTMLElementEventMap>(
      el: HTMLElement,
      type: K,
      callback: (this: HTMLElement, ev: HTMLElementEventMap[K]) => any,
      options?: boolean | AddEventListenerOptions
    ): void;
  }

  export class Modal {
    app: App;
    containerEl: HTMLElement;
    modalEl: HTMLElement;
    titleEl: HTMLElement;
    contentEl: HTMLElement;
    constructor(app: App);
    open(): void;
    close(): void;
    onOpen(): void;
    onClose(): void;
  }

  export class MarkdownRenderer {
    static render(
      app: App,
      markdown: string,
      el: HTMLElement,
      sourcePath: string,
      component: Component
    ): Promise<void>;
  }

  export class View extends Component {
    app: App;
    leaf: WorkspaceLeaf;
    containerEl: HTMLElement;
    constructor(leaf: WorkspaceLeaf);
    getViewType(): string;
    getDisplayText(): string;
    getIcon(): string;
    onOpen(): Promise<void>;
    onClose(): Promise<void>;
  }

  export class ItemView extends View {
    contentEl: HTMLElement;
  }

  export class Plugin extends Component {
    app: App;
    manifest: any;
    loadData(): Promise<any>;
    saveData(data: any): Promise<void>;
    addRibbonIcon(icon: string, title: string, callback: (evt: MouseEvent) => any): HTMLElement;
    addCommand(command: {
      id: string;
      name: string;
      callback?: () => any;
      hotkeys?: Array<{ modifiers: string[]; key: string }>;
    }): void;
    addSettingTab(settingTab: PluginSettingTab): void;
    registerView(type: string, viewCreator: (leaf: WorkspaceLeaf) => View): void;
    registerMarkdownPostProcessor(
      postProcessor: (el: HTMLElement, ctx: MarkdownPostProcessorContext) => Promise<any> | void
    ): void;
    registerEditorExtension(extension: any): void;
    registerObsidianProtocolHandler(
      action: string,
      handler: (params: Record<string, string>) => any
    ): void;
  }

  export const editorLivePreviewField: any;
  export const editorInfoField: any;

  export class PluginSettingTab {
    app: App;
    containerEl: HTMLElement;
    constructor(app: App, plugin: Plugin);
    display(): void;
    hide(): void;
  }

  export class Setting {
    constructor(containerEl: HTMLElement);
    setName(name: string): this;
    setDesc(desc: string): this;
    addText(cb: (text: TextComponent) => any): this;
    addButton(cb: (btn: ButtonComponent) => any): this;
  }

  export interface TextComponent {
    setPlaceholder(placeholder: string): this;
    setValue(value: string): this;
    onChange(callback: (value: string) => any): this;
  }

  export interface ButtonComponent {
    setButtonText(name: string): this;
    setCta(): this;
    onClick(callback: (evt: MouseEvent) => any): this;
  }

  export class Notice {
    constructor(message: string, timeout?: number);
  }

  export function normalizePath(path: string): string;
}

