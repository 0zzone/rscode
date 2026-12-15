import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const manifest = JSON.parse(readFileSync(join(import.meta.dir, 'package.json'), 'utf8'));
const localization = manifest.contributes.localizations[0];
const main = localization.translations.find((translation: { id: string }) => translation.id === 'vscode');
const contents: Record<string, Record<string, string>> = JSON.parse(readFileSync(join(import.meta.dir, main.path), 'utf8')).contents;
const translations = Object.entries(contents).flatMap(([module, keys]) => Object.entries(keys).map(([key, text]) => ({ id: `${module}#${key}`, text })));

test('the manifest contributes the vscode translations of nb', () => {
	expect(localization.languageId).toBe('nb');
	expect(existsSync(join(import.meta.dir, main.path))).toBe(true);
	expect(translations.length).toBeGreaterThan(1500);
});

test('every translation is text with at most one mnemonic', () => {
	// languagePacks.ts appends this suffix directly to the locale.
	const broken = translations.filter(({ id, text }) => {
		const prefix = id === 'vs/platform/languagePacks/common/languagePacks#currentDisplayLanguage' ? ' ' : '';
		// replInputHintContentWidget.ts and reactionsAction.ts concatenate the next phrase directly.
		const suffix = id === 'vs/workbench/contrib/interactive/browser/replInputHintContentWidget#emptyHintText'
			|| id === 'vs/workbench/contrib/comments/browser/reactionsAction#comment.toggleableReaction' ? ' ' : '';
		return typeof text !== 'string' || !text.trim() || prefix + text.trim() + suffix !== text || text.split('&&').length > 2;
	});
	expect(broken).toEqual([]);
});

// The letters a translation typed without a Norwegian keyboard loses: å, ø and æ written as a, o and ae.
test('no translation drops å, ø or æ', () => {
	const dropped = /(^|[^\p{L}])(apne|sok|kjor|hoyre|forste|folge|losning|storre|oppforing|feilsok|sla|ga til|na|pa)(?=$|[^\p{L}])/iu;
	expect(translations.filter(({ text }) => dropped.test(text))).toEqual([]);
});
