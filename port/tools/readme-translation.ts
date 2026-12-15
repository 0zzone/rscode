#!/usr/bin/env bun
// Writes the translation block of README.md (between the `translation` markers): how many of the port's UI strings
// reach the display language, and how many of those each VS Code language pack translates.
// Needs upstream/ and the network (Open VSX); run after a change to the strings that go through app/src/nls.rs or to
// a pack of port/extensions/language-pack-*:
// bun port/tools/readme-translation.ts
// Approximation: literal command and view ids stand in for runtime registrations. Dynamically assembled strings
// are outside the scan. Count each English text once, including when several units share it.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { readLedger } from './ledger.ts';
import { vscodeSrc } from './vscode-src.ts';

const root = join(import.meta.dir, '../..');
if (import.meta.main) {
	const version = JSON.parse(readFileSync(join(vscodeSrc, 'package.json'), 'utf8')).version;
	// build/lib/i18n.ts `defaultLanguages` then `extraLanguages`, by their language pack ids.
	const packIds = ['zh-hant', 'zh-hans', 'ja', 'ko', 'de', 'fr', 'es', 'ru', 'it', 'pt-BR', 'tr', 'cs', 'pl'];

	const index = upstreamIndex();
	const app = join(root, 'native/crates/app/src');
	const reference = JSON.parse(readFileSync(join(app, 'command_palette/reference-commands.json'), 'utf8'));
	const sources = files(app, '.rs')
		.filter(file => !/(^|\/)tests?(\.rs|\/)|_tests\.rs$|\/(scroll_frame_time|retained_check)\.rs$/.test(relative(app, file)))
		.map(file => readFileSync(file, 'utf8'));
	const ported = portStrings(index, reference, readLedger().units, sources);
	const routed = [...ported.values()].filter(string => string.routed);
	const ownPacks = ownLanguagePacks();
	checkPlaceholders(ownPacks, index);
	const packs = [...(await Promise.all(packIds.map(languagePack))), ...ownPacks];

	const lines = [
		`**RSCode looks up ${routed.length} of ${ported.size} detected UI strings in the selected language pack (${percent(routed.length, ported.size)}%).** The estimate matches English text in RSCode against VS Code ${version} messages. It skips omitted features and checks command and view IDs against the source. It counts shared text once, even if some uses still show English.`,
		'',
		'Pack coverage measures how many of those lookups return a translation. UI coverage uses all detected strings, including those RSCode still displays in English. Packs come from Open VSX or ship with RSCode (`port/extensions/language-pack-*`).',
		'',
		'| Language | Version | Pack coverage | UI coverage |',
		'|---|---|---:|---|',
	];
	for (const pack of packs) {
		const translated = routed.filter(string => string.keys.some(key => pack.contents[key.module]?.[key.key])).length;
		lines.push(`| ${pack.name} (${pack.locale}) | ${pack.version} | ${translated} / ${routed.length} (${percent(translated, routed.length)}%) | ${bar(translated, ported.size)} |`);
	}

	const readmePath = join(root, 'README.md');
	const readme = readFileSync(readmePath, 'utf8');
	const start = '<!-- translation:start -->';
	const end = '<!-- translation:end -->';
	if (!readme.includes(start) || !readme.includes(end)) {
		throw new Error(`README.md has no ${start} ... ${end} block`);
	}
	writeFileSync(readmePath, readme.slice(0, readme.indexOf(start) + start.length) + '\n' + lines.join('\n') + '\n' + readme.slice(readme.indexOf(end)));
}

// English message to its `localize` calls, as app/build.rs indexes src/vs.
function upstreamIndex() {
	const call = /\blocalize2?\(\s*(?:'([^']+)'|"([^"]+)"|\{\s*key:\s*['"]([^'"]+)['"](?:[^{}]|\{[^{}]*\})*\})\s*,\s*(?:"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`)/g;
	const src = join(vscodeSrc, 'src');
	const messages = new Map<string, { module: string; key: string }[]>();
	for (const file of files(join(src, 'vs'), '.ts')) {
		const module = relative(src, file).replace(/\.ts$/, '').replaceAll('\\', '/');
		for (const match of readFileSync(file, 'utf8').matchAll(call)) {
			const key = match[1] ?? match[2] ?? match[3];
			const message = unescape(match[4] ?? match[5] ?? match[6]);
			const keys = messages.get(message) ?? [];
			keys.push({ module, key });
			messages.set(message, keys);
		}
	}
	return messages;
}

// The port's UI strings by English text: whether a call of app/src/nls.rs looks them up, and the keys it can find.
type Reference = {
	commandPalette: { id: string; title: string; titleKey?: string; category?: string; categoryKey?: string; description?: string; descriptionKey?: string }[];
	nlsKeys: Record<string, Record<string, string>>;
};

export function portStrings(index: ReturnType<typeof upstreamIndex>, reference: Reference, units: string[], sources: string[]) {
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
	const strings = new Map<string, { routed: boolean; keys: { module: string; key: string }[] }>();
	const add = (english: string, routed: boolean, key?: string) => {
		const keys = (key ? [split(key)] : index.get(english))?.filter(included);
		if (!keys?.length) {
			return;
		}
		const seen = strings.get(english);
		if (!seen || (routed && !seen.routed)) {
			strings.set(english, { routed, keys });
		}
	};
	const literals = new Set<string>();
	const literal = /"((?:[^"\\\n]|\\.)*)"/g;
	const lookup = /\b(?:localize_key|localize_in|main_label)\(/g;
	for (const source of sources) {
		// An external `mod tests;` often precedes the production code. Only skip inline test bodies.
		const text = source.replace(/^#\[cfg\(test\)\]\s*mod \w+\s*\{[\s\S]*?^\}/gm, '').replace(/^\s*\/\/.*$/gm, '');
		const routedSpans: [number, number][] = [];
		for (const match of text.matchAll(lookup)) {
			routedSpans.push([match.index, closingParen(text, match.index + match[0].length)]);
		}
		for (const match of text.matchAll(literal)) {
			const english = unescape(match[1]);
			literals.add(english);
			const span = routedSpans.find(([from, to]) => match.index > from && match.index < to);
			const call = span && text.slice(span[0], span[1]);
			const key = call?.match(/Some\("([^"]+#[^"]+)"\)/)?.[1];
			const main = call?.match(/^main_label\("([^"]+)"/)?.[1];
			if (english !== key && english !== main) {
				add(english, !!span, main ? `vs/platform/menubar/electron-main/menubar#${main}` : key);
			}
		}
	}
	// command_palette.rs enabled_commands hides unregistered commands. view_containers.rs also generates .focus ids.
	for (const item of reference.commandPalette) {
		if (!literals.has(item.id) && !(item.id.endsWith('.focus') && literals.has(item.id.slice(0, -6)))) {
			continue;
		}
		if (item.titleKey && !included(split(item.titleKey))) {
			continue;
		}
		for (const field of ['title', 'category', 'description'] as const) {
			const key = item[`${field}Key`];
			if (item[field]) {
				add(item[field], true, key);
			}
		}
	}
	for (const [scope, labels] of Object.entries(reference.nlsKeys)) {
		for (const [english, key] of Object.entries(labels)) {
			if (literals.has(english) && (scope.startsWith('Menubar') || literals.has(scope))) {
				add(english, true, key);
			}
		}
	}
	return strings;
}

async function languagePack(id: string) {
	const cache = join(tmpdir(), 'rscode-language-packs');
	mkdirSync(cache, { recursive: true });
	const latest = await (await openVsx(`https://open-vsx.org/api/MS-CEINTL/vscode-language-pack-${id}`)).json();
	const vsix = join(cache, `${id}-${latest.version}.vsix`);
	if (!existsSync(vsix)) {
		writeFileSync(vsix, new Uint8Array(await (await openVsx(latest.files.download)).arrayBuffer()));
	}
	const manifest = JSON.parse(unzip(vsix, 'extension/package.json'));
	const localization = manifest.contributes.localizations[0];
	const main = localization.translations.find((translation: { id: string }) => translation.id === 'vscode').path.replace(/^\.\//, '');
	const contents: Record<string, Record<string, string>> = JSON.parse(unzip(vsix, `extension/${main}`)).contents;
	return { name: localization.localizedLanguageName, locale: localization.languageId, version: manifest.version, contents };
}

// The packs the port ships as built-in extensions: languages VS Code has no pack for (port/notes.md "Built-in extensions").
function ownLanguagePacks() {
	const extensions = join(root, 'port/extensions');
	return readdirSync(extensions)
		.filter(name => name.startsWith('language-pack-'))
		.sort()
		.map(name => {
			const manifest = JSON.parse(readFileSync(join(extensions, name, 'package.json'), 'utf8'));
			const localization = manifest.contributes.localizations[0];
			const main = localization.translations.find((translation: { id: string }) => translation.id === 'vscode').path;
			const contents: Record<string, Record<string, string>> = JSON.parse(readFileSync(join(extensions, name, main), 'utf8')).contents;
			return { name: localization.localizedLanguageName, locale: localization.languageId, version: manifest.version, contents };
		});
}

// A translation takes the arguments of upstream's message for its key: one written from a formatted title ("Show
// References" for "Show {0}") would replace every title the key gives.
function checkPlaceholders(packs: { locale: string; contents: Record<string, Record<string, string>> }[], index: ReturnType<typeof upstreamIndex>) {
	const placeholders = (text: string) => [...new Set(text.match(/\{\d+\}/g))].sort().join();
	const upstream = new Map<string, string[]>();
	for (const [message, keys] of index) {
		for (const { module, key } of keys) {
			upstream.set(`${module}#${key}`, [...(upstream.get(`${module}#${key}`) ?? []), message]);
		}
	}
	const wrong = packs.flatMap(pack =>
		Object.entries(pack.contents).flatMap(([module, keys]) =>
			Object.entries(keys)
				.filter(([key, text]) => upstream.get(`${module}#${key}`)?.every(message => placeholders(message) !== placeholders(text)))
				.map(([key, text]) => `${pack.locale} ${module}#${key}: "${text}" for "${upstream.get(`${module}#${key}`)![0]}"`),
		),
	);
	if (wrong.length) {
		throw new Error(`translations whose {n} arguments differ from upstream's message:\n${wrong.join('\n')}`);
	}
}

async function openVsx(url: string) {
	const response = await fetch(url);
	if (!response.ok) {
		throw new Error(`${url}: ${response.status}`);
	}
	return response;
}

function unzip(archive: string, path: string) {
	const run = Bun.spawnSync(['unzip', '-p', archive, path]);
	if (run.exitCode !== 0) {
		throw new Error(`unzip -p ${archive} ${path}: ${run.stderr}`);
	}
	return run.stdout.toString();
}

function closingParen(text: string, from: number) {
	let depth = 1;
	let inString = false;
	for (let i = from; i < text.length; i++) {
		const char = text[i];
		if (inString) {
			if (char === '\\') {
				i++;
			} else if (char === '"') {
				inString = false;
			}
		} else if (char === '"') {
			inString = true;
		} else if (char === '(') {
			depth++;
		} else if (char === ')' && --depth === 0) {
			return i;
		}
	}
	return text.length;
}

function split(key: string) {
	const [module, name] = key.split('#');
	return { module, key: name };
}

function unescape(literal: string) {
	return literal.replace(/\\(u\{([0-9a-fA-F]+)\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|.)/g, (_, escape, braced, hex4, hex2) => {
		const code = braced ?? hex4 ?? hex2;
		if (code) {
			return String.fromCodePoint(parseInt(code, 16));
		}
		return { n: '\n', t: '\t', r: '\r', '0': '\0' }[escape as string] ?? escape;
	});
}

function files(folder: string, extension: string): string[] {
	const found: string[] = [];
	for (const entry of readdirSync(folder, { withFileTypes: true })) {
		const path = join(folder, entry.name);
		if (entry.isDirectory() && entry.name !== 'test') {
			found.push(...files(path, extension));
		} else if (entry.name.endsWith(extension) && !entry.name.endsWith('.d.ts')) {
			found.push(path);
		}
	}
	return found;
}

function percent(done: number, all: number) {
	return Math.round((done / all) * 1000) / 10;
}

function bar(done: number, all: number) {
	const coverage = percent(done, all);
	const filled = Math.floor(coverage / 5);
	return `\`${'█'.repeat(filled)}${'░'.repeat(20 - filled)}\` ${coverage}%`;
}
