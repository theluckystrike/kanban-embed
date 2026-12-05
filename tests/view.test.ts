import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, MarkdownRenderer, Menu, type Component } from 'obsidian-test-mocks/obsidian';
import KanbanEmbedPlugin from '../src/main';
import * as pro from '../src/pro';
import { BoardEmbed } from '../src/view';
import manifest from '../manifest.json';

afterEach(() => {
	pro.resetPro();
	vi.restoreAllMocks();
});

describe('board embed', () => {
	it('unloads the rendered card text of the old board on each redraw', async () => {
		const app = App.createConfigured__({ files: { 'Board.md': '---\nkanban-plugin: board\n---\n\n## A\n- [ ] a\n' } });
		const plugin = new KanbanEmbedPlugin(app as never, manifest as never);
		await plugin.loadSettings();
		const owners: Component[] = [];
		vi.spyOn(MarkdownRenderer, 'render').mockImplementation(async (_app, _md, _el, _path, component) => {
			owners.push(component as never);
		});
		const embed = new BoardEmbed(plugin, document.createElement('div'), 'board: [[Board]]', 'Note.md');
		embed.load();
		await embed.draw();
		expect(owners).toHaveLength(1);
		const first = owners[0]!;
		expect(first).not.toBe(embed);
		const unloaded = vi.fn();
		first.register(unloaded);
		await app.vault.modify(app.vault.getFileByPath('Board.md')!, '---\nkanban-plugin: board\n---\n\n## A\n- [ ] b\n');
		await embed.draw();
		expect(owners).toHaveLength(2);
		expect(unloaded).toHaveBeenCalledTimes(1);
		embed.unload();
	});

	it('ignores schedule and draw calls after onunload', async () => {
		const app = App.createConfigured__({ files: { 'Board.md': '---\nkanban-plugin: board\n---\n\n## A\n- [ ] a\n' } });
		const plugin = new KanbanEmbedPlugin(app as never, manifest as never);
		await plugin.loadSettings();
		vi.spyOn(MarkdownRenderer, 'render').mockImplementation(async () => undefined);
		const embed = new BoardEmbed(plugin, document.createElement('div'), 'board: [[Board]]', 'Note.md');
		embed.load();
		await embed.draw();
		const before = embed.draws;
		embed.unload();
		embed.schedule(0);
		await embed.draw();
		expect(embed.draws).toBe(before);
		expect(plugin.embeds.size).toBe(0);
	});

	it('adds accessible lane landmarks and restores focus to Add a card on Escape', async () => {
		vi.spyOn(pro, 'isPro').mockReturnValue(true);
		const app = App.createConfigured__({ files: { 'Board.md': '---\nkanban-plugin: board\n---\n\n## Todo\n- [ ] Ship fix\n' } });
		const plugin = new KanbanEmbedPlugin(app as never, manifest as never);
		await plugin.loadSettings();
		vi.spyOn(MarkdownRenderer, 'render').mockImplementation(async () => undefined);
		const host = document.createElement('div');
		document.body.appendChild(host);
		const embed = new BoardEmbed(plugin, host, 'board: [[Board]]', 'Note.md');
		embed.load();
		await embed.draw();
		const lane = host.querySelector('.kanban-embed-lane');
		expect(lane?.getAttribute('role')).toBe('region');
		expect(lane?.getAttribute('aria-label')).toBe('Lane Todo');
		const addBtn = host.querySelector<HTMLButtonElement>('.kanban-embed-add');
		expect(addBtn?.getAttribute('type')).toBe('button');
		expect(addBtn?.getAttribute('aria-label')).toBe('Add a card to Todo');
		addBtn!.click();
		const input = host.querySelector<HTMLInputElement>('.kanban-embed-add-input');
		expect(input?.getAttribute('aria-label')).toBe('New card text for Todo');
		input!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
		expect(host.querySelector('.kanban-embed-add-form')).toBeNull();
		expect(document.activeElement).toBe(addBtn);
		embed.unload();
		host.remove();
	});

	it('renders a polite status warning when a board file fails to read and still renders readable boards', async () => {
		vi.spyOn(pro, 'isPro').mockReturnValue(true);
		const app = App.createConfigured__({
			files: {
				'Good.md': '---\nkanban-plugin: board\n---\n\n## Todo\n- [ ] Keep going\n',
				'Broken.md': '---\nkanban-plugin: board\n---\n\n## Todo\n- [ ] Unreadable\n',
			},
		});
		const plugin = new KanbanEmbedPlugin(app as never, manifest as never);
		await plugin.loadSettings();
		vi.spyOn(MarkdownRenderer, 'render').mockImplementation(async () => undefined);
		const origRead = app.vault.cachedRead.bind(app.vault);
		vi.spyOn(app.vault, 'cachedRead').mockImplementation(async (file) => {
			if (file.path === 'Broken.md') throw new Error('disk read failed');
			return origRead(file);
		});
		const host = document.createElement('div');
		const embed = new BoardEmbed(plugin, host, 'boards: [[Good]], [[Broken]]', 'Note.md');
		embed.load();
		await embed.draw();
		const warning = host.querySelector('.kanban-embed-note.mod-warning');
		expect(warning?.textContent).toBe('Could not read Broken.md.');
		expect(warning?.getAttribute('role')).toBe('status');
		expect(warning?.getAttribute('aria-live')).toBe('polite');
		expect(host.querySelectorAll('.kanban-embed-card')).toHaveLength(1);
		embed.unload();
	});

	it('sets live count status, descriptive card ARIA labels, swimlane cell landmarks, and keyboard menu positioning', async () => {
		vi.spyOn(pro, 'isPro').mockReturnValue(true);
		const app = App.createConfigured__({
			files: {
				'Board.md': '---\nkanban-plugin: board\n---\n\n## Todo\n- [ ] Ship fix #alpha\n- [x] Done task #alpha\n',
			},
		});
		const plugin = new KanbanEmbedPlugin(app as never, manifest as never);
		await plugin.loadSettings();
		vi.spyOn(MarkdownRenderer, 'render').mockImplementation(async () => undefined);
		const showAtPosition = vi.spyOn(Menu.prototype, 'showAtPosition');
		const host = document.createElement('div');
		document.body.appendChild(host);
		const embed = new BoardEmbed(plugin, host, 'board: [[Board]]\nswimlane: tag', 'Note.md');
		embed.load();
		await embed.draw();

		const count = host.querySelector('.kanban-embed-count');
		expect(count?.getAttribute('role')).toBe('status');
		expect(count?.getAttribute('aria-live')).toBe('polite');

		const cell = host.querySelector('.kanban-embed-swim-cell');
		expect(cell?.getAttribute('role')).toBe('region');
		expect(cell?.getAttribute('aria-label')).toBe('#alpha, lane Todo');

		const boxes = host.querySelectorAll<HTMLInputElement>('.kanban-embed-check');
		expect(boxes[0]?.getAttribute('aria-label')).toBe('Mark Ship fix #alpha as done');
		expect(boxes[1]?.getAttribute('aria-label')).toBe('Mark Done task #alpha as not done');

		const moreBtn = host.querySelector<HTMLButtonElement>('.kanban-embed-more')!;
		expect(moreBtn.getAttribute('aria-label')).toBe('Card actions for Ship fix #alpha');
		vi.spyOn(moreBtn, 'getBoundingClientRect').mockReturnValue({
			left: 42,
			bottom: 84,
			top: 60,
			right: 66,
			width: 24,
			height: 24,
			x: 42,
			y: 60,
			toJSON: () => ({}),
		});
		moreBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
		expect(showAtPosition).toHaveBeenCalledWith({ x: 42, y: 84 });

		embed.unload();
		host.remove();
	});
});
