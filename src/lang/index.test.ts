import { describe, expect, it } from 'vitest';
import { getLanguage, languages } from './index';

describe('language registry', () => {
  it('looks up each registered language by code', () => {
    expect(getLanguage('en')).toMatchObject({ code: 'en', name: 'English', endonym: 'English' });
    expect(getLanguage('ko')).toMatchObject({ code: 'ko', name: 'Korean', endonym: '한국어' });
    expect(languages.map((l) => l.code)).toEqual(['en', 'ko']);
  });

  it('rejects an unknown code', () => {
    expect(getLanguage('fr')).toBeNull();
    expect(getLanguage('')).toBeNull();
  });

  it('does not treat navi as a human language', () => {
    expect(getLanguage('navi')).toBeNull();
  });
});
