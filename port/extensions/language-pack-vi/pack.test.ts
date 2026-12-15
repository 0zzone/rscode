import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const manifest = JSON.parse(readFileSync(join(import.meta.dir, 'package.json'), 'utf8'));
const localization = manifest.contributes.localizations[0];
const main = localization.translations.find((translation: { id: string }) => translation.id === 'vscode');
const contents: Record<string, Record<string, string>> = JSON.parse(readFileSync(join(import.meta.dir, main.path), 'utf8')).contents;
const translations = Object.entries(contents).flatMap(([module, keys]) => Object.entries(keys).map(([key, text]) => ({ id: `${module}#${key}`, text })));

test('the manifest contributes the vscode translations of vi', () => {
	expect(localization.languageId).toBe('vi');
	expect(localization.localizedLanguageName).toBe('Tiếng Việt');
	expect(manifest.keywords).toContain('lp-vi');
	expect(existsSync(join(import.meta.dir, main.path))).toBe(true);
	expect(translations.length).toBeGreaterThan(1500);
});

test('every translation is text with at most one mnemonic', () => {
	// Preserve separators in phrases joined directly to a label, link or argument.
	const broken = translations.filter(({ id, text }) => {
		const prefix = id === 'vs/platform/languagePacks/common/languagePacks#currentDisplayLanguage'
			|| id === 'vs/base/browser/ui/inputbox/inputBox#history.inputbox.hint.suffix.inparens'
			|| id === 'vs/base/browser/ui/inputbox/inputBox#history.inputbox.hint.suffix.noparens' ? ' ' : '';
		const suffix = id === 'vs/workbench/services/preferences/common/preferencesValidation#validations.objectPattern' ? '\n'
			: id === 'vs/workbench/contrib/interactive/browser/replInputHintContentWidget#emptyHintText'
			|| id === 'vs/workbench/contrib/comments/browser/reactionsAction#comment.toggleableReaction'
			|| /^vs\/workbench\/contrib\/search\/browser\/searchView#(no(OpenEditor)?Results(Found|Includes|Excludes|IncludesExcludes)|searchCanceled|searchWithoutFolder)$/.test(id) ? ' ' : '';
		return typeof text !== 'string' || !text.trim() || prefix + text.trim() + suffix !== text || text.split('&&').length > 2;
	});
	expect(broken).toEqual([]);
});

// Common Vietnamese UI words that must not lose diacritics (ASCII-folded Vietnamese).
test('no translation drops Vietnamese diacritics on common UI words', () => {
	const dropped = /(^|[^\p{L}])(tep|thu muc|chinh sua|tim kiem|thay the|cai dat|cua so|tro giup|go loi|phim tat|bang lenh|khong gian lam viec|trinh soan thao|ban do thu nho|kiem soat nguon)(?=$|[^\p{L}])/iu;
	expect(translations.filter(({ text }) => dropped.test(text))).toEqual([]);
});
