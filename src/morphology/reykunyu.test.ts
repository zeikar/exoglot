import { describe, expect, it } from 'vitest';
import { diskCache, readResponses } from './cache.ts';
import { fetchFwew, guardResponse, mapResponse, ReykunyuMorphology } from './reykunyu.ts';
import type { Parse, Unit } from './types.ts';

const casesFile = new URL('../../test/fixtures/reykunyu/cases.json', import.meta.url);
const replay = new ReykunyuMorphology(diskCache(casesFile, null).source);

async function units(sentence: string): Promise<Unit[]> {
  const analysis = await replay.analyze(sentence);
  if (!analysis.ok) throw new Error(`${sentence}: ${analysis.failure.detail}`);
  return analysis.units;
}

function only(unit: Unit | undefined, lemma: string): Parse {
  const parse = unit?.parses.find((p) => p.lemma === lemma);
  if (!parse) throw new Error(`no ${lemma} parse in ${JSON.stringify(unit?.tokens)}`);
  return parse;
}

const morphemes = (p: Parse) => p.morphemes.map((m) => [m.kind, m.form, m.slot]);

describe('Reykunyu adapter, replayed from cases.json', () => {
  it('reads the agentive, the patientive and the ei infix in oel ngati kameie', async () => {
    const [oel, ngati, kameie] = await units('oel ngati kameie');
    expect(only(oel, 'oe')).toMatchObject({ case: 'agentive', number: 'singular', exact: true });
    expect(morphemes(only(oel, 'oe'))).toEqual([['suffix', 'l', 5]]);
    expect(only(ngati, 'nga')).toMatchObject({ case: 'patientive', exact: true });
    expect(morphemes(only(ngati, 'nga'))).toEqual([['suffix', 't', 5]]);
    const verb = only(kameie, 'kame');
    expect(verb).toMatchObject({ pos: 'v:tr', exact: true, case: null });
    expect(verb.morphemes).toEqual([
      { kind: 'infix', form: 'ei', slot: 2, en: '(positive affect)', parts: [] },
    ]);
  });

  it('parses every unit of a sentence with capitals, a comma, a full stop and a bare match exactly', async () => {
    const us = await units('Oel ngati kameie, ma tsmukan.');
    expect(us.map((u) => u.tokens.join(' '))).toEqual(['Oel', 'ngati', 'kameie,', 'ma', 'tsmukan.']);
    for (const u of us) {
      expect(u.kind).toBe('word');
      expect(u.respelled).toBeNull();
      expect(u.parses.some((p) => p.exact), u.tokens.join(' ')).toBe(true);
    }
    const ma = only(us[3], 'ma');
    expect(ma).toMatchObject({ steps: [], licenses: ['ma'], exact: true });
  });

  it('takes kaltxì soli as one exact si-verb unit', async () => {
    const us = await units('kaltxì soli');
    expect(us).toHaveLength(1);
    expect(us[0]!.tokens).toEqual(['kaltxì', 'soli']);
    expect(only(us[0], 'kaltxì')).toMatchObject({ pos: 'nv:si', licenses: ['kaltxì soli'], exact: true });
  });

  it('licenses hilvan after mì as the lenited kilvan', async () => {
    const [, hilvan] = await units('mì hilvan');
    expect(only(hilvan, 'kilvan')).toMatchObject({ pos: 'n', licenses: ['hilvan'], exact: true });
  });

  it('licenses the last step of tìtusaron and lists the gerund morphemes', async () => {
    const [unit] = await units('tìtusaron');
    const p = only(unit, 'taron');
    expect(p.steps.map((s) => s.type)).toEqual(['v', 'gerund', 'n']);
    expect(p.licenses).toEqual(p.steps.at(-1)!.result);
    expect(p.exact).toBe(true);
    expect(p.morphemes.map((m) => [m.kind, m.form])).toEqual(
      expect.arrayContaining([
        ['prefix', 'tì'],
        ['infix', 'us'],
      ]),
    );
  });

  it('licenses both forms of the short plural sute', async () => {
    const [unit] = await units('sute');
    expect(only(unit, 'tute')).toMatchObject({ licenses: ['aysute', 'sute'], number: 'plural', exact: true });
  });

  it('reads the attributive side from the adjective step', async () => {
    const [lora] = await units('lora utral');
    expect(only(lora, 'lor').attributive).toBe('prenoun');
    const [, alor] = await units('utral alor');
    expect(only(alor, 'lor').attributive).toBe('postnoun');
    expect(morphemes(only(alor, 'lor'))).toEqual([['prefix', 'a', null]]);
  });

  it('lists the morphemes of a participle, an agent noun, tsuk-, nì-, a causative and a reflexive', async () => {
    const forms = async (sentence: string, at: number, lemma: string) =>
      morphemes(only((await units(sentence))[at], lemma));
    expect(await forms('tusìran', 0, 'tìran')).toEqual([['infix', 'us', null]]);
    expect(await forms('tìranyu', 0, 'tìran')).toEqual([['suffix', 'yu', null]]);
    expect(await forms('tsukkame', 0, 'kame')).toEqual([['prefix', 'tsuk', null]]);
    expect(await forms('nìlor', 0, 'lor')).toEqual([['prefix', 'nì', null]]);
    expect(await forms('Oel ngati teykìran.', 2, 'tìran')).toEqual([['infix', 'eyk', 0]]);
    expect(await forms('Oe käpame.', 1, 'kame')).toEqual([['infix', 'äp', 0]]);
  });

  it('gives a combined infix both parts with their meanings', async () => {
    const [unit] = await units('kalmame');
    const [alm] = only(unit, 'kame').morphemes;
    expect(alm).toMatchObject({ kind: 'infix', form: 'alm', slot: 1 });
    expect(alm!.parts.map((p) => [p.form, p.en])).toEqual([
      ['am', '(past tense)'],
      ['ol', '(perfective aspect)'],
    ]);
  });

  it('keeps a step of an unknown type and marks its parse unmapped', () => {
    const response = structuredClone(readResponses(casesFile).get('kalmame')!);
    response[0]!["sì'eyng"][0]!.conjugated![0]!.type = 'v_to_zzz';
    const guarded = guardResponse(response);
    if (!guarded.ok) throw new Error(guarded.failure.detail);
    const analysis = mapResponse('kalmame', guarded.response);
    if (!analysis.ok) throw new Error(analysis.failure.detail);
    const p = only(analysis.units[0], 'kame');
    expect(p.unmapped).toBe(true);
    expect(p.steps.map((s) => s.type)).toEqual(['v_to_zzz']);
  });

  it('marks a corrected form inexact, with the correction as its corrected form', async () => {
    for (const sentence of ['kaeiyme', 'ka.meie']) {
      const [unit] = await units(sentence);
      expect(only(unit, 'kame'), sentence).toMatchObject({ exact: false, corrected: 'kameie' });
      expect(unit!.parses.some((p) => p.exact), sentence).toBe(false);
    }
  });

  it('leaves an unknown word with no parses', async () => {
    const [unit] = await units('zorkanit');
    expect(unit).toMatchObject({ kind: 'word', parses: [] });
  });

  it('makes a standalone ! a punctuation unit and 42 an unknown word', async () => {
    const bang = (await units('oel ngati kameie !'))[3];
    expect(bang).toMatchObject({ tokens: ['!'], kind: 'punctuation', parses: [] });
    const number = (await units('oel 42 kameie'))[1];
    expect(number).toMatchObject({ tokens: ['42'], kind: 'word', parses: [] });
  });

  it('marks bay respelled as pxay', async () => {
    const [unit] = await units('bay');
    expect(unit).toMatchObject({ tokens: ['bay'], respelled: 'pxay' });
    expect(only(unit, 'pxay')).toMatchObject({ exact: false, corrected: 'pxay' });
  });

  it('normalizes the apostrophe before looking the sentence up', async () => {
    const us = await units(`Oe lu ${String.fromCodePoint(0x2019)}ewan.`);
    expect(us[2]!.tokens).toEqual(["'ewan."]);
    expect(only(us[2], "'ewan").exact).toBe(true);
  });

  it('carries the dictionary status', async () => {
    expect(only((await units('malmok'))[0], 'malmok').status).toBe('unconfirmed');
    expect(only((await units('toktor'))[0], 'toktor').status).toBe('loan');
    expect(only((await units('Tsumongwi'))[0], 'Tsumongwi')).toMatchObject({ status: 'unofficial', exact: true });
  });
});

describe('Reykunyu fetch and guard (stubbed)', () => {
  const stub = (respond: () => Promise<Response>) => {
    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return respond();
    }) as typeof fetch;
    return { calls, fetchImpl };
  };

  it('asks for the Forest dialect with the encoded parameter name and the User-Agent', async () => {
    const { calls, fetchImpl } = stub(async () => new Response('[]'));
    await fetchFwew('oel ngati kameie', fetchImpl);
    expect(calls[0]!.url).toBe('https://reykunyu.lu/api/fwew?t%C3%ACpawm=oel%20ngati%20kameie&dialect=FN');
    expect(calls[0]!.init?.headers).toMatchObject({ 'User-Agent': expect.stringContaining('Exoglot') });
  });

  it('reports a malformed body as an upstream failure, not an unknown word', async () => {
    for (const body of ['{"error":1}', 'not json', '[{"tìpawm":"x","sì\'eyng":[{"type":"n"}],"aysämok":[]}]']) {
      const { fetchImpl } = stub(async () => new Response(body));
      expect(await fetchFwew('x', fetchImpl), body).toMatchObject({ ok: false, failure: { reason: 'shape' } });
    }
  });

  it('reads a response without suggestions, and fails one with an unfamiliar status', () => {
    const response = structuredClone(readResponses(casesFile).get('malmok')!);
    delete response[0]!.aysämok;
    expect(guardResponse(response).ok).toBe(true);
    (response[0]!["sì'eyng"][0]! as { status?: string }).status = 'deprecated';
    expect(guardResponse(response)).toMatchObject({ ok: false, failure: { reason: 'shape' } });
  });

  it("reads the dictionary's pronunciation, and drops one of another shape without failing the response", () => {
    const withPronunciation = (pronunciation: unknown) => {
      const response = structuredClone(readResponses(casesFile).get('oel ngati kameie')!);
      Object.assign(response[0]!["sì'eyng"][0]!, { pronunciation });
      const guarded = guardResponse(response);
      if (!guarded.ok) throw new Error(guarded.failure.detail);
      const analysis = mapResponse('oel ngati kameie', guarded.response);
      if (!analysis.ok) throw new Error(analysis.failure.detail);
      return analysis.units[0]!.parses[0]!.pronunciation;
    };
    expect(withPronunciation([{ syllables: 'o-e', stressed: 1, audio: [] }])).toEqual({ syllables: 'o-e', stressed: 1, infixes: null });
    expect(withPronunciation([])).toBeNull();
    expect(withPronunciation('o-e')).toBeNull();
  });

  it('reports a known step type with the wrong slot data as a changed shape', () => {
    const response = structuredClone(readResponses(casesFile).get('oel ngati kameie')!);
    response[0]!["sì'eyng"][0]!.conjugated![0]!.conjugation.affixes = ['', '', '', '', '', 'l'];
    expect(guardResponse(response)).toMatchObject({ ok: false, failure: { reason: 'shape' } });
  });

  it('reports a rejected fetch, a timeout and a non-200 answer as upstream failures', async () => {
    const rejected = stub(async () => {
      throw new TypeError('fetch failed');
    });
    expect(await fetchFwew('x', rejected.fetchImpl)).toMatchObject({ ok: false, failure: { reason: 'network' } });
    const timedOut = stub(async () => {
      throw new DOMException('timed out', 'TimeoutError');
    });
    expect(await fetchFwew('x', timedOut.fetchImpl)).toMatchObject({ ok: false, failure: { reason: 'timeout' } });
    const refused = stub(async () => new Response('busy', { status: 503 }));
    expect(await fetchFwew('x', refused.fetchImpl)).toMatchObject({ ok: false, failure: { reason: 'status' } });
  });

  it('reports units that do not cover the sentence as a changed shape', () => {
    expect(mapResponse('oel ngati', [{ tìpawm: 'oel', "sì'eyng": [], aysämok: [] }])).toMatchObject({
      ok: false,
      failure: { reason: 'shape' },
    });
  });

  it('asks about a quoted or bracketed word without its marks, and keeps them on the unit', async () => {
    // Reykunyu knows no `"kameie"` and no `(oel`: it drops only .,!?:; before lookup.
    const bare = await units('Ulte oel ngati kameie.');
    for (const [open, close] of [['"', '"'], ['\u201c', '\u201d'], ['\u00ab', '\u00bb'], ['\u201e', '\u201c'], ['(', ')'], ['[', ']'], ['', '\u2026'], ['"(', ')"']]) {
      const quoted = await units(`Ulte ${open}oel ngati kameie.${close}`);
      expect(quoted.map((u) => u.tokens), open).toEqual([['Ulte'], [`${open}oel`], ['ngati'], [`kameie.${close}`]]);
      expect(quoted.map((u) => [u.kind, u.respelled, u.parses]), open).toEqual(bare.map((u) => [u.kind, u.respelled, u.parses]));
    }
  });

  it('reads the case forms of tupe and pesu, which Reykunyu does not know', () => {
    const read = (word: string) => {
      const analysis = mapResponse(word, [{ tìpawm: word, "sì'eyng": [], aysämok: [] }]);
      if (!analysis.ok) throw new Error(analysis.failure.detail);
      return analysis.units[0]!.parses.map((p) => [p.lemma, p.case, p.exact]);
    };
    expect(read('Tupel')).toEqual([['tupe', 'agentive', true]]);
    expect(read('tupeti?')).toEqual([['tupe', 'patientive', true]]);
    expect(read('tupeyä')).toEqual([['tupe', 'genitive', true]]);
    expect(read('pesur')).toEqual([['pesu', 'dative', true]]);
    expect(read('pesuä')).toEqual([['pesu', 'genitive', true]]);
    // The genitive of a pronoun (peyä) is not that of who.
    for (const wrong of ['pesuyä', 'tupeä', 'tupeìl', 'tupu']) expect(read(wrong), wrong).toEqual([]);
  });

  it('reads pesur as who before which flavor, the one reading Reykunyu has', async () => {
    expect((await units("Tolìng nga pesur fì'ut?"))[2]!.parses.map((p) => p.lemma)).toEqual(['pesu', 'sur']);
  });

  it('keeps a mark standing alone, so the units still line up', async () => {
    const asked: string[] = [];
    const morphology = new ReykunyuMorphology(async (s) => {
      asked.push(s);
      return { ok: true, response: s.split(' ').map((w) => ({ tìpawm: w, "sì'eyng": [], aysämok: [] })) };
    });
    const analysis = await morphology.analyze('" oe "');
    expect(asked).toEqual(['" oe "']);
    expect(analysis.ok && analysis.units.map((u) => u.kind)).toEqual(['punctuation', 'word', 'punctuation']);
  });

  it('answers an empty sentence without asking Reykunyu', async () => {
    const { calls, fetchImpl } = stub(async () => new Response('[]'));
    const morphology = new ReykunyuMorphology((s) => fetchFwew(s, fetchImpl));
    expect(await morphology.analyze('  ')).toEqual({ ok: true, units: [] });
    expect(calls).toHaveLength(0);
  });
});
