/**
 * SPDX-FileCopyrightText: 2026 Tom Hicks <headhunter3@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * The NextWiki plugin interface, for plugin authors. Copy this file into your
 * plugin's repository; it has no dependency on NextWiki itself. It is MIT
 * licensed so it can sit in a repository under any license.
 *
 * Interface version 2. Keep in step with src/plugins.ts.
 */

import type * as CMState from '@codemirror/state'
import type * as CMView from '@codemirror/view'

export type ViewMode = 'working' | 'published' | 'export'

export interface PageInfo {
	wikiId: number
	path: string
	/** Properties of the version on screen. */
	frontmatter: Record<string, unknown>
	mode: ViewMode
	/** Whether this user may write (editors on the working copy). */
	canWrite: boolean
}

export interface PluginHelpers {
	/** Changes properties of a page; null removes a key. Rejected for readers. */
	setProperties(path: string, patch: Record<string, unknown>, message?: string): Promise<void>
	/** Index data of every page (path, title, frontmatter). */
	pages(): Array<{ path: string, title: string, frontmatter: Record<string, unknown> }>
	/** Markdown of a page in the current view. */
	loadNote(path: string): Promise<string | null>
	/** Text of a script in the wiki folder, only if an editor approved this exact version. */
	loadApprovedScript(path: string): Promise<string | null>
	/** Shows a short message. */
	notify(message: string, type?: 'info' | 'success' | 'error'): void
	/** Asks the page to render again (after state changes). */
	refresh(): void
	/** Renders markdown with the wiki's renderer, as sanitized HTML. */
	renderMarkdown(markdown: string): Promise<string>
}

export interface SectionContext extends PageInfo {
	/** The block's markdown. */
	source: string
	lineStart: number
	lineEnd: number
	helpers: PluginHelpers
}

export interface SectionRenderer {
	id: string
	/** Whether the plugin draws this block of markdown. */
	claims(markdown: string): boolean
	/** Draws into the element; returns a cleanup function. */
	mount(el: HTMLElement, ctx: SectionContext): void | (() => void)
	/** Safe to run in the static export (no writes, no private data). */
	exportSafe?: boolean
}

export interface CardRow {
	/** Wiki path of the row's note (or `file.csv#3` for data rows). */
	path: string
	values: Record<string, unknown>
}

export interface CardAction {
	id: string
	label: string
	when?(row: CardRow): boolean
	run(row: CardRow, helpers: PluginHelpers): void | Promise<void>
}

export type ProtocolHandler = (params: Record<string, string>, helpers: PluginHelpers) => void | Promise<void>

/**
 * Something a plugin shows in the right sidebar. By default each panel is a
 * tab of its own, beside NextWiki's Page tab (properties, outline, links).
 */
export interface SidePanel {
	id: string
	/** The tab's name, or the section's heading with placement 'page'. */
	title: string
	/** Whether the panel shows for this page; it shows on every page without it. */
	when?(page: PageInfo): boolean
	/**
	 * Whether the sidebar should open by itself when this page opens, on this
	 * panel's tab. The sidebar starts closed otherwise.
	 */
	autoOpen?(page: PageInfo): boolean
	/** 'tab' (the default) for a tab of its own, 'page' for a section at the top of the Page tab. */
	placement?: 'tab' | 'page'
	/** SVG markup for the tab's icon; a puzzle piece without it. */
	icon?: string
	/** Tabs sort by order, then title. The Page tab is 0 and plugin tabs default to 10. */
	order?: number
	mount(el: HTMLElement, ctx: PageInfo & { helpers: PluginHelpers }): void | (() => void)
}

export interface PageHeader {
	id: string
	/** Whether the header shows for this page (for example by a frontmatter property). */
	when(page: PageInfo): boolean
	mount(el: HTMLElement, ctx: PageInfo & { helpers: PluginHelpers }): void | (() => void)
}

export interface PluginDefinition {
	id: string
	sections?: SectionRenderer[]
	cardActions?: CardAction[]
	/** Handlers for `obsidian://<name>?...` links, keyed by name. */
	protocolHandlers?: Record<string, ProtocolHandler>
	editorExtensions?: Array<CMState.Extension | ((info: PageInfo & { helpers: PluginHelpers }) => CMState.Extension)>
	panels?: SidePanel[]
	pageHeaders?: PageHeader[]
}

export interface NextWikiApi {
	version: number
	register(plugin: PluginDefinition): void
	/** The page on screen, with helpers bound to it, or null outside a page. */
	currentPage(): (PageInfo & { helpers: PluginHelpers }) | null
	/**
	 * The editor's own CodeMirror modules. Use these instead of bundling
	 * CodeMirror, so your extensions work with the editor's instances.
	 */
	codemirror: {
		state: typeof CMState
		view: typeof CMView
		/** True in live preview mode, false in source mode. */
		editorLivePreviewField: CMState.StateField<boolean>
	}
}

declare global {
	interface Window {
		NextWiki?: NextWikiApi
	}
	interface WindowEventMap {
		/** Fired once window.NextWiki exists. */
		'nextwiki:ready': Event
	}
}
