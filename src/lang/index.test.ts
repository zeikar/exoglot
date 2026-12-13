import { describe, expect, it } from 'vitest';
import { KEYWORD_TIMEOUT_MS } from '../config.ts';
import { LlmError, type Generate, type GenerateRequest } from '../core/llm.ts';
import { getLanguage, languages, type KeywordModel } from './index.ts';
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
});

describe('keyword mapping', () => {
  const noCall: KeywordModel = {
    generate: () => Promise.reject(new Error('English keywords make no model call')),
    model: 'test-model',
  };

  it('maps English locally: lowercased, punctuation gone, plural and -ing forms offered', async () => {
    const keywords = await getLanguage('en')!.keywords('The hunters were hunting birds, quietly!', noCall);
    expect(keywords).toEqual([
      { word: 'hunters', forms: ['hunters', 'hunter'] },
      { word: 'hunting', forms: ['hunting', 'hunt', 'hunte'] },
      { word: 'birds', forms: ['birds', 'bird'] },
      { word: 'quietly', forms: ['quietly'] },
    ]);
  });

  it('drops only the words the rules block covers, and undoes contractions', async () => {
    const keywords = await getLanguage('en')!.keywords("I don't know where they're going; the woman’s bow broke.", noCall);
    expect(keywords.map((k) => k.word)).toEqual(['know', 'going', 'woman', 'bow', 'broke']);
    expect(keywords.find((k) => k.word === 'broke')!.forms).toContain('break');
  });

  it('asks the model for Korean keywords through the seam it is given', async () => {
    const requests: GenerateRequest<unknown>[] = [];
    const generate: Generate = async <T,>(request: GenerateRequest<T>) => {
      requests.push(request);
      return {
        output: request.schema.parse({ keywords: ['Bow', 'give', ' mother ', 'give'] }),
        model: request.model,
        usage: { uncachedInput: 0, cachedRead: 0, cacheWrite: 0, output: 0 },
      };
    };
    const keywords = await getLanguage('ko')!.keywords('어머니가 나에게 새 활을 주었어.', { generate, model: 'test-model' });
    expect(keywords).toEqual([
      { word: 'bow', forms: ['bow'] },
      { word: 'give', forms: ['give'] },
      { word: 'mother', forms: ['mother'] },
    ]);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ model: 'test-model', schemaName: 'keywords', timeoutMs: KEYWORD_TIMEOUT_MS });
    expect(requests[0]!.content).toContain('어머니가 나에게 새 활을 주었어.');
  });

  it('names the text\'s own language in every other keyword call', async () => {
    for (const language of languages.filter((l) => l.code !== 'en')) {
      const prefixes: string[] = [];
      const generate: Generate = async <T,>(request: GenerateRequest<T>) => {
        prefixes.push(request.prefix);
        return {
          output: request.schema.parse({ keywords: ['bow'] }),
          model: request.model,
          usage: { uncachedInput: 0, cachedRead: 0, cacheWrite: 0, output: 0 },
        };
      };
      expect(await language.keywords('x', { generate, model: 'test-model' })).toEqual([{ word: 'bow', forms: ['bow'] }]);
      expect(prefixes).toHaveLength(1);
      expect(prefixes[0]).toContain(`looking up a ${language.name} text`);
    }
  });

  it('raises a failed Korean keyword call as the typed provider error', async () => {
    const generate: Generate = () => Promise.reject(new LlmError('timeout', 'no response within 15000 ms'));
    const error = await getLanguage('ko')!.keywords('안녕하세요', { generate, model: 'test-model' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LlmError);
    expect(error).toMatchObject({ kind: 'timeout' });
  });
});

describe('english forms', () => {
  it("does not read inherited object properties as contractions", async () => {
    const { englishWords } = await import('./en.ts');
    expect(englishWords("constructorn't")).toEqual(['constructor']);
    expect(englishWords("don't")).toEqual(['do']);
  });

  it('does not read inherited object properties as irregular forms', async () => {
    const { englishForms } = await import('./en.ts');
    expect(englishForms('constructor')).toEqual(['constructor']);
    expect(englishForms('paid')).toContain('pay');
  });
});
