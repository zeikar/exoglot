import { describe, expect, it } from 'vitest';
import { isPronounceable, toIpa } from './ipa.ts';

const root = (syllables: string, stressed: number, infixes: string | null = null) => ({ syllables, stressed, infixes });
const infix = (form: string, slot: number | null) => ({ kind: 'infix', form, slot }) as const;
const prefix = (form: string) => ({ kind: 'prefix', form, slot: null }) as const;
const suffix = (form: string) => ({ kind: 'suffix', form, slot: null }) as const;

describe('toIpa', () => {
  // Reykunyu's own IPA for these entries (2026-12-13).
  it.each([
    ['kaltxì', root('kal-txì', 2), 'kal.ˈtʼɪ'],
    ["'eylan", root("'ey-lan", 1), 'ˈʔɛj.lan'],
    ['fìtrr', root('fì-trr', 2), 'fɪ.ˈtr̩ː'],
    ['plltxe', root('pll-txe', 2), 'pl̩ː.ˈtʼɛ'],
    ['fngap', root('fngap', 1), 'fŋap̚'],
    ['skxawng', root('skxawng', 1), 'skʼawŋ'],
    ["nìNa'vi", root("nì-Na'-vi", 2), 'nɪ.ˈnaʔ.vi'],
    ['sìltsan', root('sìl-tsan', 2), 'sɪl.ˈt͡san'],
  ])('writes %s as the dictionary does', (word, r, ipa) => {
    expect(toIpa(word, r)).toBe(ipa);
  });

  it("takes the dictionary's syllables where the rule would differ", () => {
    expect(toIpa('tswayon', root('tsway-on', 1))).toBe('ˈt͡swaj.on');
    expect(toIpa('tswayon', null)).toBe('t͡swa.jon');
  });

  it.each([
    ['an infix', 'kameie', root('ka-me', 1, 'k.am.e'), [infix('ei', 2)], 'ˈka.mɛ.i.ɛ'],
    ['an infix before the stressed vowel', 'poleng', root('peng', 1, 'p.eng.'), [infix('ol', 1)], 'po.ˈlɛŋ'],
    // The infix's own vowel is the root's, so only the infix position tells them apart.
    ['am in taron', 'tamaron', root('ta-ron', 1, 't.ar.on'), [infix('am', 1)], 'ta.ˈma.ɾon'],
    ['us in nume', 'nusume', root('nu-me', 1, 'n.um.e'), [infix('us', null)], 'nu.ˈsu.mɛ'],
    ['ay in kame', 'kayame', root('ka-me', 1, 'k.am.e'), [infix('ay', 1)], 'ka.ˈja.mɛ'],
    ['an infix that splits a diphthong', 'tswivayon', root('tsway-on', 1, 'tsw.ay.on'), [infix('iv', 1)], 't͡swi.ˈva.jon'],
    ['two infixes', 'käpolame', root('ka-me', 1, 'k.am.e'), [infix('ol', 1), infix('äp', 0)], 'kæ.po.ˈla.mɛ'],
    ['an infix that drops the ll', 'poltxe', root('pll-txe', 2, 'p.(ll)tx.e'), [infix('ol', 1)], 'pol.ˈtʼɛ'],
    ['a suffix', 'palulukanit', root('pa-lu-lu-kan', 3), [suffix('t')], 'pa.lu.ˈlu.ka.nit̚'],
    ['a prefix with the same vowel', 'pesengne', root('tseng', 1), [prefix('pe'), suffix('ne')], 'pɛ.ˈsɛŋ.nɛ'],
    ['a short plural', 'sute', root('tu-te', 1), [prefix('ay')], 'ˈsu.tɛ'],
    ['a dropped tìftang', 'eylan', root("'ey-lan", 1), [prefix('ay')], 'ˈɛj.lan'],
    ['a changed vowel', 'ngeyä', root('nga', 1), [suffix('ä')], 'ˈŋɛ.jæ'],
  ])('carries the stress over %s', (_, word, r, affixes, ipa) => {
    expect(toIpa(word, r, affixes)).toBe(ipa);
  });

  it('says oe as we before an ending', () => {
    const oe = root('o-e', 1);
    expect(toIpa('oe', oe)).toBe('ˈo.ɛ');
    expect(toIpa('Oel', oe, [suffix('l')])).toBe('wɛl');
    expect(toIpa('oeru', oe, [suffix('r')])).toBe('ˈwɛ.ɾu');
    expect(toIpa('oeyä', oe, [suffix('ä')])).toBe('ˈwɛ.jæ');
  });

  it.each([
    ['ayoe', 'o-e', 1, 'a.ˈjo.ɛ'],
    ['ayoel', 'o-e', 1, 'aj.ˈwɛl'],
    ['ayoeru', 'o-e', 1, 'aj.ˈwɛ.ɾu'],
    ['moeru', 'o-e', 1, 'ˈmo.ɛ.ɾu'],
    ['pxoel', 'o-e', 1, 'ˈpʼo.ɛl'],
    ['oeng', 'o-eng', 2, 'o.ˈɛŋ'],
    ['oengaru', 'o-eng', 2, 'wɛ.ˈŋa.ɾu'],
    ['oengeyä', 'o-eng', 2, 'wɛ.ˈŋɛ.jæ'],
    ['ayoeng', 'o-eng', 2, 'aj.ˈwɛŋ'],
    ['ayoengal', 'o-eng', 2, 'aj.wɛ.ˈŋal'],
    ['pxoeng', 'o-eng', 2, 'ˈpʼo.ɛŋ'],
    ['pxoengaru', 'o-eng', 2, 'pʼo.ɛ.ˈŋa.ɾu'],
    ['oengsì', 'o-eng', 2, 'ˈwɛŋ.sɪ'],
    ['ayoengne', 'o-eng', 2, 'aj.ˈwɛŋ.nɛ'],
    ['pxoengsì', 'o-eng', 2, 'ˈpʼo.ɛŋ.sɪ'],
  ])('says the pronoun %s (%s)', (word, syllables, stressed, ipa) => {
    const number = ([['ay', 'ay'], ['px', 'pxe'], ['m', 'me']] as const).find(([start]) => word.startsWith(start));
    expect(toIpa(word, root(syllables, stressed), number ? [prefix(number[1])] : [])).toBe(ipa);
  });

  it.each([
    ['oetsyìp', 'oetsyìp', root('we-tsyìp', 1), [], 'ˈwɛ.t͡sjɪp̚'],
    ['nìayoeng', 'nìayoeng', root('nay-weng', 2), [], 'naj.ˈwɛŋ'],
    ['zenke', 'zenke', root('zeng-ke', 1, 'z.en.(e)ke'), [], 'ˈzɛŋ.kɛ'],
    ['zivenke', 'zenke', root('zeng-ke', 1, 'z.en.(e)ke'), [infix('iv', 1)], 'zi.ˈvɛŋ.kɛ'],
    // The n is no longer before the k.
    ['zenuyeke', 'zenke', root('zeng-ke', 1, 'z.en.(e)ke'), [infix('uy', 2)], 'ˈzɛ.nu.jɛ.kɛ'],
    ['aystunkem', 'tstunkem', root('tstung-kem', 1), [prefix('ay')], 'aj.ˈstuŋ.kɛm'],
    ['kameie', 'kame', root('ka-me', 1, 'k.am.e'), [infix('ei', 2)], 'ˈka.mɛ.i.ɛ'],
  ])('says %s the way the entry %s is said', (word, lemma, r, affixes, ipa) => {
    expect(toIpa(word, r, affixes, lemma)).toBe(ipa);
  });

  it('opens a syllable with the glide before ll', () => {
    expect(toIpa("'ewllit", root("'e-wll", 1), [suffix('t')])).toBe('ˈʔɛ.wl̩ː.it̚');
  });

  it('leaves the stress out without a root', () => {
    expect(toIpa('kameie', null)).toBe('ka.mɛ.i.ɛ');
  });

  it('has nothing for a word with other letters or no vowel', () => {
    expect(toIpa('42', null)).toBeNull();
    expect(toIpa('table', null)).toBeNull();
    expect(toIpa('ts', null)).toBeNull();
  });
});

describe('isPronounceable', () => {
  it.each(["Minsu", "Se'ul", 'Tsyeyk', 'Kìreysì', 'Pari', 'Kälìfornia', 'Teyvitì', 'Neytiri', 'fpom', "'Ìnglìsì", 'kxll', 'Tsumongwi'])('takes %s', (word) => {
    expect(isPronounceable(word)).toBe(true);
  });

  // A letter Forest Na'vi lacks, consonants it does not put together, an ending it does not allow.
  it.each(['David', 'Seoul1', 'Pransì', 'Frants', 'Paris', 'Kall', 'mst', 'mstll', 'prll', ''])('turns %s down', (word) => {
    expect(isPronounceable(word)).toBe(false);
  });
});
