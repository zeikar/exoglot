import { describe, expect, it } from 'vitest';
import { glossProviderFor } from './index.ts';
import type { Parse } from '../morphology/types.ts';

describe('the gloss provider registry', () => {
  it('gives English glosses, labelled en, for en', () => {
    expect(glossProviderFor('en').code).toBe('en');
  });

  it('gives Korean English glosses labelled en, never ko', () => {
    expect(glossProviderFor('ko').code).toBe('en');
  });

  it('reads the parse\'s English gloss, or nothing when it is blank', () => {
    const en = glossProviderFor('en');
    expect(en.gloss({ gloss: 'tree' } as Parse)).toBe('tree');
    expect(en.gloss({ gloss: '' } as Parse)).toBeNull();
  });
});
