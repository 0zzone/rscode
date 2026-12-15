import { expect, test } from 'bun:test';
import { portStrings } from './readme-translation.ts';

const chat = 'vs/workbench/contrib/chat/browser/actions';
const files = 'vs/workbench/contrib/files/browser/actions';
const units = [
	'| workbench/contrib/chat | workbench contribution |  | removed |  | decision |',
	'| workbench/parts/sessions | workbench part |  | n/a |  | decision |',
	'| workbench/contrib/files | workbench contribution | M32 | ported | [3 S] gap | check |',
];

test('omitted features contribute neither localized nor untranslated texts, including labels in shared modules', () => {
	const index = new Map([
		['Chat', [{ module: chat, key: 'title' }, { module: 'vs/workbench/contrib/preferences/browser/settingsLayout', key: 'chat' }]],
		['Sessions', [{ module: 'vs/workbench/browser/parts/sessions/browser', key: 'sessions' }]],
		['Open', [{ module: chat, key: 'open' }, { module: files, key: 'open' }]],
	]);
	const reference = {
		commandPalette: [{ id: 'chat.open', title: 'Open Chat', titleKey: chat + '#open', category: 'Unused', categoryKey: files + '#unused' }],
		nlsKeys: { MenubarViewMenu: { Open: chat + '#open' } },
	};
	const result = portStrings(index, reference, units, ['"chat.open" "Chat" "Open" "Sessions"']);
	expect([...result.keys()]).toEqual(['Open']);
	expect(result.get('Open')).toEqual({ routed: false, keys: [{ module: files, key: 'open' }] });
});

test('only referenced commands, views and menu labels count, including generated focus commands and descriptions', () => {
	const reference = {
		commandPalette: [
			{ id: 'missing', title: 'Missing', titleKey: files + '#missing' },
			{ id: 'files.focus', title: 'Focus Files', titleKey: files + '#focus', description: 'Focus the view', descriptionKey: files + '#description' },
		],
		nlsKeys: { files: { Files: files + '#files' }, missing: { Hidden: files + '#hidden' }, MenubarFileMenu: { Open: files + '#open', Other: files + '#other' } },
	};
	const result = portStrings(new Map(), reference, units, [`#[cfg(test)]
mod tests;
// "missing"
"files" "Files" "Open" "Hidden"
#[cfg(test)]
mod tests_inline {
    "missing" "Other"
}`]);
	expect([...result.keys()].sort()).toEqual(['Files', 'Focus Files', 'Focus the view', 'Open']);
	expect([...result.values()].every(item => item.routed)).toBe(true);
});

test('a shared label counts once, with its display language key, and a similarly named unit stays in scope', () => {
	const index = new Map([['Open', [{ module: files, key: 'open' }]], ['Clone a remote repository', [{ module: chat.replace('/chat/', '/chatHistory/'), key: 'clone' }]]]);
	const result = portStrings(index, { commandPalette: [], nlsKeys: {} }, units, ['"Open" "Clone a remote repository" main_label("miOpen", "Open")']);
	expect(result.size).toBe(2);
	expect(result.get('Open')).toEqual({ routed: true, keys: [{ module: 'vs/platform/menubar/electron-main/menubar', key: 'miOpen' }] });
});
