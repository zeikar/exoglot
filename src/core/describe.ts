// A thing Na'vi has no word for, said with the words it has, as the dictionary does for an airplane
// (a machine that flies). Each is written as a phrase on its own and shown beside the answer, which
// stays as it was: a phrase put into a sentence passes the word check even where it breaks the
// sentence. It is shown only if a reader could tell what is meant: another call, which sees only the
// dictionary's meanings of the phrase's words, has to name the thing.
import { z } from 'zod';
import { DESCRIBE_BUDGET_MS, PIPELINE_DEADLINE_MS, REYKUNYU_TIMEOUT_MS } from '../config.ts';
import type { Keyword } from '../lang/index.ts';
import { englishForms } from '../lang/en.ts';
import { promptLine } from '../lexicon/format.ts';
import { retrieve } from '../lexicon/retrieve.ts';
import { affixLabel } from '../validate/tokens.ts';
import type { Parse } from '../morphology/types.ts';
import type { Validation } from '../validate/types.ts';
import { LlmError, type Generate } from './llm.ts';
import { bareWord, normalize, withoutMarks } from './normalize.ts';
import { rulesBlock } from './prompt.ts';
import { translationSchema, type Translation } from './schema.ts';
import type { ToNaviResult, Untranslatable } from './types.ts';

export const PLAN_PREFIX = `You help translate into Na'vi, a language with a small dictionary (about 3,000 entries glossed in English) and few words for modern things. The parts listed below were looked up and have no Na'vi word. Na'vi describes such things with the words it has: a computer is a metal brain, an airplane is a machine that flies.

For each part, give
- \`part\`: the part's number in the list;
- \`thing\`: whether it is a thing that is made or found (an object, a tool, a machine, a vehicle, a building, a food or drink, a material, a message or a document), a kind of person by the work or role they have (a doctor, a pilot, a linguist), or a kind of place by what is done there (a school, a hospital, a bank), as opposed to an action, a state, an event, a clause, a name, a number, or a rule or practice of a society (a tax, a law, an election);
- \`english\`: the usual English names of the very thing, the most usual first: no broader word (not message for an email, nor vehicle for a car);
- \`description\`: the shortest English description that would let a reader who does not see the text recognise the very thing: a general noun (machine, box, tool, vehicle, drink, house, message, person, place) with what sets it apart from others of its kind, in about two to six plain words; a person by what they do (person who heals teeth), a place by what is done there (house of healing). Use words for things in nature, the body, the home, making, moving, heat, cold, water, light and metal; not electricity, engines, pedals or other modern ones;
- \`words\`: the English dictionary words the description needs, with one or two plain synonyms of each, one single word per item.

Leave the description and the words empty where no short description would identify the thing, and for anything that is not a thing.`;

const planSchema = z.object({
  parts: z.array(z.object({ part: z.number().int(), thing: z.boolean(), english: z.array(z.string()), description: z.string(), words: z.array(z.string()) })),
});
// Each with the gap it is for.
type Plan = (z.infer<typeof planSchema>['parts'][number] & { gap: Untranslatable })[];

// Each description as a phrase on its own.
const phrasesSchema = z.object({
  phrases: z.array(z.object({ part: z.number().int(), navi: z.string(), tokens: translationSchema.shape.tokens })),
});

// The reader is not told what the description is meant to say, which the writer, who saw the text,
// could fill in: it reads the words itself.
export const GUESS_PREFIX = `Someone whose language has no modern words describes a thing, a kind of person or a place from modern everyday life with the words it has. You get, word by word in order, what the dictionary gives for each word of the description and for its endings, and not the words themselves.
- \`reading\`: what the words name, as a short English noun phrase in those very meanings and no others; leave out what an ending says only of the noun's place in a sentence (subject, object, to, for). A number counts the noun beside it. A word in the genitive is the possessor, what the other word belongs to or is of: tsmukanä tsko is the brother's bow, never the bow's brother.
- \`thing\`: the one thing, kind of person or place it most likely is, in one or two English words. Leave it empty if it could as well be many other things.`;

const guessSchema = z.object({ reading: z.string(), thing: z.string() });

export interface DescribeInput {
  input: string;
  // A validated answer, or one with no words in it.
  result: ToNaviResult;
  started: number;
  generate: Generate;
  model: string;
  // The dictionary's analysis of a phrase, or null if it could not be had.
  check: (output: Translation) => Promise<Validation | null>;
}

// A call is not begun with less than this left.
const MIN_CALL_MS = 1_000;
// A few at most, as each costs a reader.
const MAX_DESCRIBED = 3;

// The answer with the descriptions that were understood on their gaps, or null where none was. A
// failed call is thrown: the answer stands as it is.
export async function describeGaps(d: DescribeInput): Promise<ToNaviResult | null> {
  const gaps = d.result.untranslatable;
  const begun = Date.now();
  // It is begun only if it can have all of its time.
  if (gaps.length === 0 || PIPELINE_DEADLINE_MS - (begun - d.started) < DESCRIBE_BUDGET_MS) return null;
  // Every call is bound by what is left of the step's own time, so a slow one costs the description
  // and not the answer.
  const until = begun + DESCRIBE_BUDGET_MS;
  const left = () => until - Date.now();
  const { output } = await d.generate({
    model: d.model,
    prefix: PLAN_PREFIX,
    content: `Text:\n${d.input}\n\nParts:\n${gaps.map((g, i) => `${i + 1}. ${g.concept}`).join('\n')}`,
    schema: planSchema,
    schemaName: 'plan',
    timeoutMs: left(),
  });
  const plan: Plan = output.parts
    .flatMap((p) => (p.thing && p.description.trim() !== '' && gaps[p.part - 1] ? [{ ...p, gap: gaps[p.part - 1]! }] : []))
    .filter((p, i, all) => all.findIndex((q) => q.part === p.part) === i)
    .slice(0, MAX_DESCRIBED);
  if (plan.length === 0 || left() < REYKUNYU_TIMEOUT_MS + 3 * MIN_CALL_MS) return null;

  const { output: written } = await d.generate({
    model: d.model,
    prefix: rulesBlock(),
    content: phrasesContent(d.input, plan),
    schema: phrasesSchema,
    schemaName: 'phrases',
    timeoutMs: left(),
  });
  const phrases = plan.flatMap((thing, i) => {
    const phrase = written.phrases.find((p) => p.part === i + 1);
    return phrase && phrase.navi.trim() !== '' ? [{ thing, phrase }] : [];
  });
  if (phrases.length === 0 || left() < REYKUNYU_TIMEOUT_MS + MIN_CALL_MS) return null;

  // Each phrase is checked on its own, for the reader.
  const alone = await Promise.all(phrases.map(({ phrase }) => d.check({ sentence: phrase.navi, tokens: phrase.tokens, untranslatable: [] })));
  const readable = phrases.flatMap(({ thing, phrase }, i) => {
    const lines = glosses(alone[i]!);
    return lines ? [{ thing, phrase, lines }] : [];
  });
  if (readable.length === 0 || left() < MIN_CALL_MS) return null;

  // Every call is let finish before a failure is thrown, so none is still running after.
  const settled = await Promise.allSettled(
    readable.map(async ({ lines }) => {
      const { output: read } = await d.generate({ model: d.model, prefix: GUESS_PREFIX, content: `Words:\n${lines.text.map((l, k) => `${k + 1}. ${l}`).join('\n')}`, schema: guessSchema, schemaName: 'guess', timeoutMs: left() });
      return { read, at: Date.now() };
    }),
  );
  // A reader that failed in a way the answer can stand through only loses its own description.
  const fatal = settled.find((s) => s.status === 'rejected' && (!(s.reason instanceof LlmError) || s.reason.kind === 'auth'));
  if (fatal) throw (fatal as PromiseRejectedResult).reason;
  const understood = readable.flatMap(({ thing, lines }, i) => {
    const s = settled[i]!;
    // One that answered after the time was up does not count, as it would not in production.
    if (s.status === 'rejected' || s.value.at >= until) return [];
    const { reading, thing: named } = s.value.read;
    return reading.trim() !== '' && thing.english.some((e) => sameName(e, named)) ? [{ gap: thing.gap, shown: lines.shown, literal: lines.literal }] : [];
  });
  if (understood.length === 0) return null;

  const said = (g: Untranslatable): Untranslatable => {
    const u = understood.find((x) => x.gap === g);
    return u ? { ...g, described: { navi: u.shown, literal: u.literal } } : g;
  };
  // The gaps stay listed, since no equivalent was found for them.
  return { ...d.result, untranslatable: gaps.map(said) };
}

// What the dictionary gives for each word of a phrase checked on its own, every exact reading of it
// and not only the one the writer claimed, with the phrase as shown; null if the phrase did not pass
// the check, or has a proper noun in it.
function glosses(validation: Validation | null): { text: string[]; shown: string; literal: string } | null {
  // The case rule is not asked of a phrase that stands outside a sentence; an adjective on a noun
  // needs its a there as anywhere.
  if (!validation || validation.errors.some((e) => e.code !== 'case_agreement')) return null;
  const units = validation.units.flatMap((u, i) => (u.kind === 'word' ? [{ u, exact: u.parses.filter((p) => p.exact), claimed: validation.admissible[i]![0]! }] : []));
  // A proper noun says nothing of what the thing is.
  if (units.length === 0 || units.some(({ exact }) => exact.some((p) => p.pos === 'n:pr'))) return null;
  return {
    // Meanings only: how the writer spelled the words is not the reader's to go on.
    text: units.map(({ exact }) => exact.map(meaning).join(' / ')),
    shown: bareWord(withoutMarks(normalize(units.map(({ u }) => u.tokens.join(' ')).join(' ')))),
    // What is shown as its meaning is the dictionary's, word by word, and not the reader's account,
    // which can turn a genitive round (a house of books as "house's many books").
    literal: units.map(({ claimed }) => word(claimed)).join(' · '),
  };
}

// A word's first sense, with what its number and a genitive make of it.
// The first sense, without what parentheses add: a comma inside them (thing (object, fact)) does not
// end the sense.
export const firstSense = (gloss: string) => gloss.replace(/\s*\([^)]*\)/g, '').split(/[,;]/)[0]!.trim();

function word(p: Parse): string {
  const sense = firstSense(p.gloss);
  const counted = p.number === 'dual' ? `two ${sense}` : p.number === 'trial' ? `three ${sense}` : p.number === 'plural' ? `${sense} (plural)` : sense;
  return p.case === 'genitive' ? `of ${counted}` : counted;
}

// A reading with what its endings make of it: a genitive is told as the possessor.
const meaning = (p: Parse) =>
  [p.gloss, ...(p.case === 'genitive' ? ['genitive, the possessor'] : []), ...(p.number && p.number !== 'singular' ? [p.number] : []), ...p.morphemes.map((m) => `${affixLabel(m)} ${m.en}`)].join('; ');

// The very name, or its plural; not a word that only shares a stem with it (paint for a painting).
const plain = (name: string) => name.trim().toLowerCase().replace(/^(an?|the) /, '').replace(/[-\s]+/g, ' ');
const sameName = (given: string, named: string) => plain(named) !== '' && (plain(named) === plain(given) || plain(named) === `${plain(given)}s`);

function phrasesContent(input: string, plan: Plan): string {
  const wanted = [...new Set(plan.flatMap((p) => p.words).map((w) => w.trim().toLowerCase()).filter((w) => w !== ''))];
  const { entries } = retrieve(wanted.map((word): Keyword => ({ word, forms: englishForms(word) })), '');
  return [
    `Text:\n${input}`,
    `Its translation into Na'vi leaves out things the dictionary has no word for. Na'vi describes such things with the words it has: eltu lefngap (metal brain) is a computer, txawnulsrung a tswayon (machine that flies) an airplane. Describe these the same way:\n${plan.map((p, i) => `${i + 1}. ${p.gap.concept}: ${p.description}`).join('\n')}`,
    ...(entries.length > 0 ? [`These entries were found for the descriptions:\n${entries.map(promptLine).join('\n')}`] : []),
    `For each, give a phrase that names the thing on its own, as a dictionary would list it.
- A description is a noun with an adjective, a genitive or a short \`a\` clause, four words at most, so that a reader could tell what is meant. Its noun is the kind of thing it is: a machine is not an animal. Use only words from the entries above or the rules, in the meaning listed; make it simpler than suggested if a word for it is missing, but not so general that it could be anything. A number counts the noun beside it (mune säkahena is two vehicles), so a part the thing has two of goes in the genitive.
- The noun takes no case ending and no adposition.
- \`part\` the description's number; \`navi\` the phrase; \`tokens\` one per word of the phrase, as the rules give them for \`tokens\`.`,
  ].join('\n\n');
}
