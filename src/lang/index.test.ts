import { describe, expect, it } from 'vitest';
import { GAP_TIMEOUT_MS, KEYWORD_TIMEOUT_MS } from '../config.ts';
import { LlmError, type Generate, type GenerateRequest } from '../core/llm.ts';
import { englishForms, englishWords } from './en.ts';
import { getLanguage, languages } from './index.ts';
import { GAP_PREFIX, gapKeywords, KEYWORD_PREFIX, keywords } from './keywords.ts';
import { languageNames } from './names.ts';

describe('language registry', () => {
  it('looks up each registered language by code', () => {
    expect(getLanguage('en')).toMatchObject({ code: 'en', name: 'English', endonym: 'English' });
    expect(getLanguage('ko')).toMatchObject({ code: 'ko', name: 'Korean', endonym: '한국어' });
    expect(languages.map((l) => l.code)).toEqual(['en', 'ko', 'es', 'fr', 'de', 'pt', 'ja', 'zh']);
  });

  it('lists the same languages, in the same order and with the same names, as the UI does', () => {
    expect(languages.map(({ code, name, endonym }) => ({ code, name, endonym }))).toEqual(languageNames);
  });

  it('rejects an unknown code', () => {
    expect(getLanguage('xx')).toBeNull();
    expect(getLanguage('')).toBeNull();
  });

  it('does not treat navi as a human language', () => {
    expect(getLanguage('navi')).toBeNull();
  });

  it('tells the model only how to write a language, never how to read one', () => {
    for (const { note } of languages) if (note) expect(note).toMatch(/^When writing /);
  });
});

describe('keywords', () => {
  function model(answer: string[]) {
    const requests: GenerateRequest<unknown>[] = [];
    const generate: Generate = async <T,>(request: GenerateRequest<T>) => {
      requests.push(request);
      return { output: request.schema.parse({ keywords: answer }), model: request.model, usage: { uncachedInput: 0, cachedRead: 0, cacheWrite: 0, output: 0 } };
    };
    return { generate, requests };
  }

  it('asks the model through the seam it is given, the same way for any text', async () => {
    for (const text of ['My mother gave me a new bow.', '어머니가 나에게 새 활을 주었어.']) {
      const { generate, requests } = model(['bow']);
      await keywords(text, { generate, model: 'test-model' });
      expect(requests).toEqual([expect.objectContaining({ model: 'test-model', prefix: KEYWORD_PREFIX, schemaName: 'keywords', timeoutMs: KEYWORD_TIMEOUT_MS, content: `Text:\n${text}` })]);
    }
    expect(KEYWORD_PREFIX).toContain('any language');
    expect(KEYWORD_PREFIX).toContain('(translator, dancer), give the verb as well');
  });

  it('lowercases, trims and dedupes, leaves out what the rules block covers, and offers lighter forms', async () => {
    const { generate } = model(['Bow', 'give', ' mothers ', 'give', 'I', 'beyond', '']);
    expect(await keywords('x', { generate, model: 'test-model' })).toEqual([
      { word: 'bow', forms: ['bow'] },
      { word: 'give', forms: ['give'] },
      { word: 'mothers', forms: ['mothers', 'mother'] },
    ]);
  });

  it('looks a gap up as it stands, then under the words the model gives for it', async () => {
    const { generate, requests } = model(['Certainly', 'of course']);
    expect((await gapKeywords('Of course.', ['Of course'], { generate, model: 'test-model' })).map((k) => k.word)).toEqual(['of course', 'certainly']);
    expect(requests).toEqual([expect.objectContaining({ prefix: GAP_PREFIX, timeoutMs: GAP_TIMEOUT_MS, content: 'Text:\nOf course.\n\nParts:\n- Of course' })]);
  });

  it('raises a failed call as the typed provider error', async () => {
    const generate: Generate = () => Promise.reject(new LlmError('timeout', 'no response within 25000 ms'));
    const error = await keywords('안녕하세요', { generate, model: 'test-model' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LlmError);
    expect(error).toMatchObject({ kind: 'timeout' });
  });
});

describe('english forms', () => {
  it('maps English locally: lowercased, punctuation gone, plural and -ing forms offered', async () => {
    const { englishKeywords } = await import('./en.ts');
    expect(englishKeywords('The hunters were hunting birds, quietly!')).toEqual([
      { word: 'hunters', forms: ['hunters', 'hunter'] },
      { word: 'hunting', forms: ['hunting', 'hunt', 'hunte'] },
      { word: 'birds', forms: ['birds', 'bird'] },
      { word: 'quietly', forms: ['quietly'] },
    ]);
  });

  it('does not read inherited object properties as contractions', () => {
    expect(englishWords("constructorn't")).toEqual(['constructor']);
    expect(englishWords("don't")).toEqual(['do']);
  });

  it('does not read inherited object properties as irregular forms', () => {
    expect(englishForms('constructor')).toEqual(['constructor']);
    expect(englishForms('paid')).toContain('pay');
  });
});
