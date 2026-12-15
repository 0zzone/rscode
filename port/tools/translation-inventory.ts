// Offline companion to readme-translation.ts. Source order is significant: two equal labels can
// have different lookup paths. Keys on unrouted sites are possible upstream matches, not proof.
export type Key = { module: string; key: string };
export type Index = Map<string, Key[]>;
export type Contents = Record<string, Record<string, string>>;
export type Reference = {
	commandPalette: { id: string; title: string; titleKey?: string; category?: string; categoryKey?: string; description?: string; descriptionKey?: string }[];
	nlsKeys: Record<string, Record<string, string>>;
};

function includedKeys(units: string[]) {
	const omitted = new Set<string>();
	for (const row of units) {
		const [id, , , status] = row.slice(2).split(' | ');
		if (status === 'removed' || status === 'n/a') {
			omitted.add('vs/' + id.replace('workbench/parts/', 'workbench/browser/parts/'));
		}
	}
	// Some omitted features also contribute messages outside their own folder, e.g. Chat in Settings.
	// Match module/key pairs, never English words (a Git remote is unrelated to Remote Development).
	const included = ({ module, key }: { module: string; key: string }) => {
		for (let end = module.indexOf('/'); end !== -1; end = module.indexOf('/', end + 1)) {
			if (omitted.has(module.slice(0, end))) {
				return false;
			}
		}
		if (module === 'vs/workbench/contrib/preferences/browser/settingsLayout' &&
			((key === 'browser' && omitted.has('vs/workbench/contrib/browserView')) ||
			 (key === 'remote' && omitted.has('vs/workbench/contrib/remote')))) {
			return false;
		}
		if (module === 'vs/workbench/contrib/accessibility/browser/accessibilityConfiguration'
			&& omitted.has('vs/workbench/contrib/sessions') && /^verbosity\.(newSessionWelcome|sessions?[A-Z])/.test(key)) {
			return false;
		}
		if (module.startsWith('vs/sessions/')) {
			return !omitted.has('vs/workbench/browser/parts/sessions');
		}
		if (omitted.has('vs/workbench/contrib/chat') && (
			/\/(chat|chatAgentTools)\//.test(module) ||
			/(^|\.)(chat([A-Z]|$)|agentSandbox\.|openChat$)|^installWithCopilot$/.test(key) ||
			(module.endsWith('/argv') && /^(prompt|addFile|agents|reuseWindowForChat|newWindowForChat)$/.test(key))
		)) {
			return false;
		}
		if (omitted.has('vs/workbench/contrib/speech') && (/\/(voice|dictation)\//.test(module) || /\.voice(Mode|Recording)/.test(key))) {
			return false;
		}
		if (omitted.has('vs/workbench/contrib/mcp') && /^(mcp|addMcp|mcpServers|chatMcp)$/.test(key)) {
			return false;
		}
		if (omitted.has('vs/workbench/contrib/remote') && /^(openRemoteSettings(JSON)?|userSettingsRemote)$/.test(key)) {
			return false;
		}
		if (omitted.has('vs/workbench/contrib/userDataSync') && /^(settingsSync|turn sync)$/.test(key)) {
			return false;
		}
		return !(omitted.has('vs/workbench/contrib/issue') && key === 'issueReporter');
	};
	return included;
}

function split(key: string) {
	const hash = key.indexOf('#');
	return { module: key.slice(0, hash), key: key.slice(hash + 1) };
}

export function unescape(literal: string) {
	return literal.replace(/\\(u\{([0-9a-fA-F]+)\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|.)/g, (_, escape, braced, hex4, hex2) => {
		const code = braced ?? hex4 ?? hex2;
		if (code) {
			return String.fromCodePoint(parseInt(code, 16));
		}
		return { n: '\n', t: '\t', r: '\r', '0': '\0' }[escape as string] ?? escape;
	});
}

type Source = { file: string; text: string };
type Site = {
	file: string;
	line?: number;
	column?: number;
	symbol: string;
	surface: string;
	issue: number;
	english: string;
	keys: Key[];
	dynamic: boolean;
	status: 'lookup' | 'missing lookup' | 'missing pack entry' | 'invariant' | 'false positive' | 'review';
	reason: string;
};

// The M34 surface tickets. Prefer the actual menu or source over an ambiguous English match.
function owner(name: string) {
	if (/notebook|webview|custom_?editor|preview|interactivewindow/i.test(name)) return 777;
	if (/problems|markers|debug|testing|test_coverage|breakpoint/i.test(name)) return 776;
	if (/terminal|tasks?|output|shell_integration/i.test(name)) return 775;
	if (/scm|source_?control|commit|git_|timeline/i.test(name)) return 774;
	if (/extensions?|localization|language_?pack|gallery|vsix/i.test(name)) return 773;
	if (/settings|preferences|profile|keybindings?|keyboard_?shortcuts/i.test(name)) return 772;
	if (/explorer|openeditors|search|replace|workspace|files?|folders?/i.test(name)) return 770;
	if (/editor|diff|suggest|hover|peek|folding|snippet|rename|find_|formatting|code_action/i.test(name)) return 771;
	if (/dialogs?|notifications?|window|opener|update|lifecycle|trust|shutdown/i.test(name)) return 769;
	return 768;
}

// Rust's implicit {}, captured {name} and explicit {0} correspond to nls.ts _format's numbered arguments.
function template(text: string) {
	const names = new Map<string, number>();
	let next = 0;
	return text.replace(/\{\{|\}\}|\{(\w*)(?::[^{}]*)?\}/g, (hole, name) => {
		if (name === undefined) return hole[0];
		if (!name) return '{' + next++ + '}';
		if (/^\d+$/.test(name)) return '{' + name + '}';
		if (!names.has(name)) names.set(name, next++);
		return '{' + names.get(name) + '}';
	});
}

type Frame = { start: number; arg: number; call: string; symbol: string; test: boolean };

// Keep offsets into the original source. Skip comments, chars, byte strings and test items as tokens,
// so braces in a raw string or a nested block comment cannot end a test module.
function* literals({ file, text }: Source, registrations?: Set<string>) {
	const token = /\/\/[^\n]*|\/\*|(?:b|c)?r(#*)"[\s\S]*?"\1|(?:b|c)?"(?:[^"\\]|\\[\s\S])*"|'(?:\\(?:u\{[\da-fA-F]+\}|x..|.)|[^'\\\n])'|#\[\s*(?:cfg\(\s*test\s*\)|(?:\w+::)?test)\s*\]|(?<!')\b(?:fn|const(?!\s+fn\b)|static|mod)\s+(?:mut\s+)?(\w+)|[(){}\[\],;]/g;
	const stack: Frame[] = [];
	let test = false;
	let symbol = '';
	let line = 1;
	let lineStart = 0;
	let newline = text.indexOf('\n');
	for (let match; (match = token.exec(text));) {
		const [part, hashes, declaration] = match;
		const at = match.index;
		const frame = stack.at(-1);
		if (part === '/*') {
			const comment = /\/\*|\*\//g;
			comment.lastIndex = token.lastIndex;
			let depth = 1;
			for (let delimiter; depth && (delimiter = comment.exec(text));) depth += delimiter[0] === '/*' ? 1 : -1;
			token.lastIndex = depth ? text.length : comment.lastIndex;
		} else if (part.startsWith('#[')) {
			test = true;
		} else if (declaration) {
			symbol = declaration;
		} else if ('([{'.includes(part)) {
			const call = part === '(' ? text.slice(Math.max(0, at - 64), at).match(/(\w+!?)\s*$/)?.[1] ?? '' : '';
			if (registrations && !test && !frame?.test && call === 'register') {
				const id = text.slice(at + 1, at + 128).match(/^\s*((?:\w+::)*[A-Z_][A-Z_0-9]*)\s*,/)?.[1];
				if (id) registrations.add(id);
			}
			stack.push({ start: at, arg: 0, call, symbol: symbol || frame?.symbol || '', test: test || !!frame?.test });
			if (part === '{') {
				test = false;
				symbol = '';
			}
		} else if (')]}'.includes(part)) {
			stack.pop();
		} else if (part === ';' && (!frame || text[frame.start] !== '[')) {
			test = false;
			symbol = '';
		} else if (part === ',' && frame) {
			frame.arg++;
		} else if (!test && !frame?.test && (part.startsWith('"') || part.startsWith('r'))) {
			while (newline !== -1 && newline < at) {
				line++;
				lineStart = newline + 1;
				newline = text.indexOf('\n', lineStart);
			}
			const english = hashes === undefined ? unescape(part.slice(1, -1)) : part.slice(2 + hashes.length, -1 - hashes.length);
			const location = { file, line, column: at - lineStart + 1, symbol: symbol || frame?.symbol || '<module>' };
			const prefix = frame && at - frame.start < 2048 ? text.slice(frame.start + 1, at) : '';
			yield { location, english, frame, prefix, parent: stack.at(-2), at, end: token.lastIndex };
		}
	}
}

// keyCodes.ts, native-keymap and Chromium's DOM code table define stable keyboard identifiers.
const keyboardTables: Record<string, string[]> = {
	'keybindings/key_codes.rs': ['KEY_CODES', 'SCAN_CODES', 'NATIVE_WINDOWS_KEY_CODES'],
	'keybindings/scan_codes.rs': ['SCAN_CODE_INFO'],
	'keyboard_layout.rs': ['MAC_KEY_CODES'],
	'keyboard_layout/windows.rs': ['WINDOWS_SCAN_CODES', 'VKEY_NAMES'],
	'keyboard_layout/linux.rs': ['XKB_KEY_CODES'],
};

const menubar = 'vs/platform/menubar/electron-main/menubar#';
const paletteFile = 'native/crates/app/src/command_palette/reference-commands.json';

export function inventory(index: Index, reference: Reference, units: string[], sources: Source[], pack?: Contents): Site[] {
	const included = includedKeys(units);
	const sites: Site[] = [];
	const defaults = new Map<string, string>();
	for (const [message, keys] of index) {
		for (const { module, key } of keys) defaults.set(module + '#' + key, message);
	}
	const ids = new Set(reference.commandPalette.map(item => item.id));
	const registered = new Set<string>();
	const mainLabels = new Map<string, string>();
	const menuOverrides = new Map<string, string>();
	const seen = new Set<string>();
	const constants = new Map<string, Set<string>>();
	const resolve = (path: string, file: string) => {
		const parts = path.split('::');
		const name = parts.pop()!;
		const module = parts.pop() ?? file.split('/').pop()!.replace(/\.rs$/, '');
		const values = constants.get(module + '::' + name) ?? constants.get(name);
		return values?.size === 1 ? [...values][0] : undefined;
	};
	const add = (location: Pick<Site, 'file' | 'line' | 'column' | 'symbol'>, surface: string, english: string,
		key: string | undefined, lookup: boolean, dynamic: boolean, reason: string, excluded?: Site['status']) => {
		const matches = key ? [split(key)] : index.get(dynamic ? template(english) : english) ?? [];
		const keys = matches.filter(included);
		if (matches.length && !keys.length) return;
		const area = owner(surface);
		const issue = surface === 'Action Tooltip' ? owner(key ?? '') : area === 768 ? owner(location.file + '/' + location.symbol) : area;
		let status: Site['status'] = excluded ?? (keys.length ? 'missing lookup' : 'review');
		if (lookup && keys.length) {
			status = pack && !keys.some(({ module, key }) => {
				const value = pack[module]?.[key];
				return typeof value === 'string' && value.length > 0;
			}) ? 'missing pack entry' : 'lookup';
		}
		sites.push({ ...location, issue, surface, english, keys, dynamic, status, reason });
	};

	// References to scope constants can live in another file. Resolve only unambiguous definitions.
	const registrations = new Map<string, Set<string>>();
	for (const source of sources) {
		const names = new Set<string>();
		registrations.set(source.file, names);
		const module = source.file.split('/').pop()!.replace(/\.rs$/, '');
		for (const { location, english, at, end, prefix } of literals(source, names)) {
			if (location.symbol === 'build_workbench_menus') {
				const menu = prefix.match(/^MenuId::(\w+),\s*$/)?.[1];
				const key = source.text.slice(end, end + 512).match(/^\)\s*=>\s*crate::nls::localize_key\(Some\("(vs\/[^"]+#[^"]+)"\), title\)/)?.[1];
				if (menu && key) menuOverrides.set(menu + '/' + english, key);
			}
			if (english === 'miPreferences' && source.text.slice(at - 11, at) === 'main_label(') mainLabels.set('&&Preferences', menubar + english);
			if (location.symbol === 'top_level_label') {
				const key = source.text.slice(at + english.length + 2, at + english.length + 80).match(/^\s*=>\s*"(\w+)"/)?.[1];
				if (key) mainLabels.set('&&' + english, menubar + key);
			}
			if (!/\bconst \w+:\s*&(?:'static )?str\s*=\s*$/.test(source.text.slice(Math.max(0, at - 128), at))) continue;
			for (const name of [location.symbol, module + '::' + location.symbol]) {
				const values = constants.get(name) ?? new Set();
				values.add(english);
				constants.set(name, values);
			}
		}
	}
	for (const source of sources) {
		const keyboardNames = Object.entries(keyboardTables).find(([file]) => source.file.endsWith('/' + file))?.[1];
		for (const name of registrations.get(source.file)!) {
			const id = resolve(name, source.file);
			if (id) registered.add(id);
		}
		for (const { location, english, frame, prefix, parent, at, end } of literals(source)) {
			if (!english) continue;
			seen.add(english);
			const call = frame?.call ?? '';
			const symbol = location.symbol;
			const dynamic = /^(?:format|format_args|anyhow|bail|write|writeln)!$/.test(call) && frame?.arg === (call.startsWith('write') ? 1 : 0);
			const surface = source.file.split('/').pop()!.replace(/\.rs$/, '');
			// src/cli.ts resolves the help formatter in English before --locale is parsed.
			// argv/tests.rs help_matches_upstream_text compares the complete output with a pack installed.
			if (surface === 'argv' && /^(HELP_CATEGORIES|CLI_DATA_DIR|PROFILE|OPTIONS|CHAT_OPTIONS|build_help_message|build_stdin_message|build_version_message)$/.test(symbol)) {
				add(location, surface, english, undefined, false, dynamic, 'English CLI output before locale resolution', 'invariant');
				continue;
			}
			if (source.file.endsWith('/suggest/memory.rs') && (symbol === 'NAMES' || (dynamic && english.startsWith('{language}/')))) {
				add(location, surface, english, undefined, false, dynamic, 'stored suggestion kind or cache key', 'invariant');
				continue;
			}
			if (surface === 'settings_editor' && /^(value_type|is_simple_type|object_renderable_schema_type)$/.test(symbol)
				&& /^(string|number|integer|boolean|array|null|object|enum)$/.test(english)) {
				add(location, surface, english, undefined, false, false, 'JSON schema type identifier', 'invariant');
				continue;
			}
			if ((symbol === 'build_movable_views' && call === 'view' && frame?.arg === 3) || (symbol === 'tree_view_default_container' && frame?.arg === 1)) {
				add(location, surface, english, undefined, false, false, 'view icon identifier', 'false positive');
				continue;
			}
			// Inactive Settings groups share labels like Appearance with active groups.
			// Limit exclusions to the particular TOC node and its ledger decision.
			if (surface === 'settings_editor' && symbol === 'TOC_DATA') {
				const node = prefix.match(/^\s*(?:id:\s*)?"([^"]+)",\s*(?:label:\s*)?\|\|\s*$/)?.[1];
				const key = node?.startsWith('chat/') ? 'chat' : node?.split('/').pop();
				if (key && !included({ module: 'vs/workbench/contrib/preferences/browser/settingsLayout', key })) continue;
			}
			if (symbol === 'build_workbench_menus' && /^MenuId::\w+,\s*$/.test(prefix) && /^\)\s*=>\s*crate::nls::localize_key/.test(source.text.slice(end))) continue;
			if (symbol === 'build_movable_views' && call === 'view' && frame?.arg === 1) {
				const id = prefix.split(',')[0].trim();
				const scope = resolve(id, source.file);
				const key = id === 'FILE_VIEW' ? 'vs/workbench/contrib/files/browser/explorerViewlet#folders'
					: id === 'NOTEBOOK_VARIABLES_VIEW' ? 'vs/workbench/contrib/notebook/browser/contrib/notebookVariables/notebookVariables#notebookVariables'
					: reference.nlsKeys[scope ?? '']?.[english];
				add(location, scope ?? surface, english, key, !!key, false, 'composite_label');
				continue;
			}
			// customize_layout.rs and quick_access.rs store the owning key before each label.
			if ((surface === 'customize_layout' && symbol === 'SECTIONS')
				|| (surface === 'goto_symbol' && frame?.arg === 1)
				|| (surface === 'quick_access' && (symbol === 'HELP_ENTRIES' || symbol === 'PROVIDER_HELP'))) {
				const key = prefix.match(/"(vs\/[^"]+#[^"]+)"\s*,\s*$/)?.[1];
				if (key) {
					add(location, surface, english, key, true, false, 'keyed picker label');
					continue;
				}
			}
			// command_palette.rs editor_action_picks reads (id, label, key, precondition).
			if (symbol === 'EDITOR_ACTIONS' && frame?.arg === 1 && source.file.endsWith('/command_palette.rs')) {
				const key = source.text.slice(end, end + 512).match(/^\s*,\s*"(vs\/[^"]+#[^"]+)"/)?.[1];
				if (key) {
					add(location, 'Editor Actions', english, key, true, true, 'editor_action_picks');
					continue;
				}
			}
			// parse_setting looks up core descriptions, deprecations and enum values through
			// the SETTINGS table. description_lines also resolves individual bullet points.
			if (source.file.endsWith('/default_settings/messages.rs') && (symbol === 'SETTINGS' || symbol === 'description_lines') && /^vs\/.*#/.test(english)) {
				const message = defaults.get(english);
				if (message) {
					add(location, 'Settings', message, english, true, true, 'core schema ' + symbol);
				} else if (included(split(english))) {
					sites.push({ ...location, issue: 772, surface: 'Settings', english: '', keys: [split(english)], dynamic: true,
						status: 'review', reason: 'core schema key absent from upstream message index' });
				}
				continue;
			}
			// hover.rs action_title looks up the key selected by (command, title). This route
			// belongs to the tooltip only, even when a context menu shares both strings.
			if (symbol === 'action_title') {
				const tail = source.text.slice(end, end + 512);
				const command = prefix.match(/^\s*"([^"]+)"\s*,\s*$/)?.[1];
				const key = tail.match(/^\s*\)\s*=>\s*"(vs\/[^"]+#[^"]+)"/)?.[1];
				if (command && key) {
					add(location, 'Action Tooltip', english, key, true, false, 'action_title ' + command);
					continue;
				}
				const scope = tail.match(/^\s*,\s*_\s*\)\s*=>\s*return (?:crate::nls::)?localize_in\("([^"]+)",\s*title\)/)?.[1];
				if (scope) {
					for (const [title, key] of Object.entries(reference.nlsKeys[scope] ?? {})) {
						add(location, 'Action Tooltip', title, key, true, false, 'action_title ' + english);
					}
					continue;
				}
			}
			// enabled_commands requires a registered handler. Include tables iterated by registration
			// routines, as well as direct registrations. A mention in a menu or execute call isn't one.
			if (ids.has(english) && ((call === 'register' && frame?.arg === 0) || (!call && /^(?:register_.*|.*_(?:COMMANDS|ACTIONS))$/.test(symbol)))) {
				registered.add(english);
			}
			if (call === 'Some' && parent?.arg === 0 && parent.call.startsWith('localize_')) continue;
			if (/^(localize_key|localize_formatted|localize_args|main_label|localize_in)$/.test(call)) {
				if (frame?.arg === 0) continue;
				if (frame?.arg === 1) {
					const first = prefix.match(/"([^"]+)"/)?.[1];
					const constant = prefix.match(/([\w:]+)\)?\s*,\s*$/)?.[1];
					const guard = source.text.slice(Math.max(0, at - 128), at).match(/id\s*==\s*(\w+)\s*=>\s*crate::nls::localize_in\(id,\s*$/)?.[1];
					const arm = symbol === 'container_title' ? source.text.slice(Math.max(0, at - 128), at).match(/(\w+_CONTAINER)\s*=>\s*crate::nls::localize_in\(id,\s*$/)?.[1] : undefined;
					const scope = first ?? resolve(guard ?? arm ?? constant ?? '', source.file);
					const scoped = call === 'localize_in';
					let key = scope?.includes('#') ? scope : undefined;
					if (scoped) key = reference.nlsKeys[scope ?? '']?.[english];
					if (call === 'main_label' && first) key = menubar + first;
					add(location, scoped ? scope ?? surface : surface, english, key, !!key || /^\s*None\s*,/.test(prefix),
						call === 'localize_args' || call === 'localize_formatted', call);
					continue;
				}
			}
			// menus.rs WORKBENCH_MENUS has (menu, submenu, id, title, ...). Only the owning
			// MenuId can route this title through menu_group_actions, never another scope.
			const titleArg = symbol === 'APPEARANCE_TOGGLES' ? 2 : 3;
			const menu = frame?.arg === titleArg && prefix.match(/^\s*MenuId::(\w+)\s*,/)?.[1]
				|| prefix.match(/^\s*menu:\s*MenuId::(\w+),[^{}]*title:\s*$/)?.[1];
			if (menu) {
				const key = menu === 'MenubarMainMenu' ? mainLabels.get(english) : menuOverrides.get(menu + '/' + english) ?? reference.nlsKeys[menu]?.[english];
				add(location, menu, english, key, !!key, false, 'menu_group_actions');
				continue;
			}
			const before = source.text.slice(Math.max(0, at - 64), at);
			const after = source.text.slice(end, end + 128);
			const view = call === 'new' && frame?.arg === 1 && /ViewDescriptor::new\(/.test(before)
				? prefix.match(/"([^"]+)"/)?.[1]
				: symbol === 'VIEW_CONTAINERS' && frame?.arg === 2 ? after.match(/^\s*,\s*"([^"]+)"/)?.[1] : undefined;
			if (view) {
				const key = reference.nlsKeys[view]?.[english];
				add(location, view, english, key, !!key, false, 'view title');
				continue;
			}
			if ((symbol === 'EDITOR_ACTIONS' && call === 'Some' && parent?.arg === 3)
				|| (symbol === 'APPEARANCE_TOGGLES' && (frame?.arg ?? 0) > 2)
				|| (symbol === 'SCM_MENUS' && ((frame?.arg ?? 0) > 2 || (call === 'Some' && (parent?.arg ?? 0) > 2)))
				|| (symbol === 'TOC_DATA' && /^[\w.-]+\*$/.test(english))) {
				add(location, surface, english, undefined, false, false, 'registration group, context expression or settings pattern', 'false positive');
				continue;
			}
			// Generated from vs/base/common/keyCodes.ts. These strings are key names and
			// settings syntax, even if a command elsewhere uses the same word (e.g. Delete).
			if (keyboardNames?.includes(symbol)) {
				add(location, surface, english, undefined, false, false, 'KeyCodeUtils or keyboard layout identifier', 'invariant');
				continue;
			}
			if (ids.has(english) || /^(register|execute_command|command_id|id|icon|color|expect|panic!|debug!|trace!|eprintln!|println!)$/.test(call)
				|| /\b(id|command|command_id|group|icon):\s*$/.test(before) || /^\s*(?:=>|\||:)/.test(after)
				|| /(?:==|!=|\w\[|\.get\()\s*$/.test(before) || /^(?:file|untitled|vscode|https?)$/.test(english)
				|| (symbol === 'WORKBENCH_MENUS' && frame?.arg !== 3) || (dynamic && /^\{[^{}]*\}$/.test(english))
				|| /^#[\da-fA-F]{3,8}$|^(?:MainThread|ExtHost)[A-Z]/.test(english)
				|| /^[a-zA-Z_]\w*(?:\.\w+)+$/.test(english) || /^vs\/.*#/.test(english)) {
				add(location, surface, english, undefined, false, dynamic, 'identifier, match pattern or diagnostic', 'false positive');
			} else if (/^(?:(?:Ctrl|Alt|Cmd|Shift|Meta)\+)+\S+$|^(?:VS Code|RSCode|GitHub|Open VSX|https?:\/\/\S+)$/.test(english)) {
				add(location, surface, english, undefined, false, dynamic, 'shortcut, product name or URL', 'invariant');
			} else if (index.has(english) || /[a-zA-Z]/.test(english)) {
				const message = dynamic ? template(english) : english;
				const reason = index.has(message) ? 'upstream message match' : 'no upstream message match';
				const internal = !index.has(message) && !/\s/.test(message) && /^[a-z_][\w:/.-]*$/.test(message);
				add(location, surface, english, undefined, false, dynamic, internal ? 'identifier-like literal' : reason, internal ? 'false positive' : undefined);
			}
		}
	}
	for (const [i, item] of reference.commandPalette.entries()) {
		if (!registered.has(item.id) && !(item.id.endsWith('.focus') && seen.has(item.id.slice(0, -6)))) continue;
		if (item.titleKey && !included(split(item.titleKey))) continue;
		for (const field of ['title', 'category', 'description'] as const) {
			const key = item[`${field}Key`];
			const english = item[field];
			if (english) {
				const symbol = `commandPalette[${i}].${field} (${item.id})`;
				add({ file: paletteFile, symbol }, 'Command Palette', english, key, true, false, key ? 'reference key' : 'English index');
			}
		}
	}
	return sites;
}

// Bundled packs preserve the separators VS Code includes when joining two labels,
// markdown lines or a message and a link. Other entries have no outer whitespace.
export function validTranslation(id: string, text: string) {
	if (typeof text !== 'string' || !text.trim() || text.split('&&').length > 2) return false;
	const { module, key } = split(id);
	const prefix = id === 'vs/platform/languagePacks/common/languagePacks#currentDisplayLanguage'
		|| (module === 'vs/base/browser/ui/inputbox/inputBox' && /^history\.inputbox\.hint\.suffix\.(inparens|noparens)$/.test(key));
	const newline = id === 'vs/workbench/services/preferences/common/preferencesValidation#validations.objectPattern'
		|| (module === 'vs/workbench/contrib/userDataProfile/browser/userDataProfilesEditor'
			&& /^(contents source description|default profile contents description|copy info|none info|default info)$/.test(key));
	const space = id === 'vs/workbench/contrib/interactive/browser/replInputHintContentWidget#emptyHintText'
		|| id === 'vs/workbench/contrib/comments/browser/reactionsAction#comment.toggleableReaction'
		|| id === 'vs/workbench/contrib/mergeEditor/browser/view/editors/resultCodeEditorView#mergeEditor.remainingConflict'
		|| (module === 'vs/workbench/contrib/search/browser/searchView'
			&& /^(no(OpenEditor)?Results(Found|Includes|Excludes|IncludesExcludes)|searchCanceled|searchWithoutFolder)$/.test(key));
	return (prefix ? ' ' : '') + text.trim() + (newline ? '\n' : space ? ' ' : '') === text;
}
