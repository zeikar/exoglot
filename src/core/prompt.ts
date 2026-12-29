// The grounded prompt. The rules block is one static text for both directions and every language,
// so it is one prompt-cache prefix; everything that varies goes in the per-request content.
// Retrieval brings content words only, so the block carries the rest of the grammar.
import type { Language } from '../lang/index.ts';
import { promptLine, type LexiconEntry } from '../lexicon/format.ts';
import type { Example } from './examples.ts';
import type { Translation } from './schema.ts';
import { caseForms, type SoundName } from '../morphology/names.ts';

const RULES = `You translate between Na'vi, the language of the Na'vi in Avatar, and human languages. These rules hold for every request; the request follows them.

# Spelling
- Write and read the Forest dialect in the standard spelling: ' for the glottal stop (tìftang), and ä, ì, ng, ts, kx, px, tx, ll and rr as written. Never use Reef spellings such as b, d or g, never mark stress, and write u, never ù.

# Words
- Use only Na'vi words you know exist. Never coin, borrow or guess a word.
- A request into Na'vi comes with dictionary entries picked for its input, one per line as word|type|infixes|English. They are a part of the dictionary, not all of it: a concept missing from them is not thereby missing from Na'vi. Use a Na'vi word that is not listed only if you are sure it exists and means what is needed.
- When you find no Na'vi word for a concept, list it under \`untranslatable\` with a short reason and translate the rest without it. Do not list a concept you translated.
- Types: n noun; pn pronoun; adj adjective; adv adverb; v:tr transitive verb; v:in intransitive verb; v:m modal verb; v:cp copula; n:si a noun that makes a verb with si; adp adposition, adp:len one that lenites the next word; conj conjunction; part particle; inter question word; phr phrase; n:pr name.
- kame is seeing as understanding or knowing someone: the greeting I See you (also written I see you, said to a person or with my friend, brother or sister) is Oel ngati kameie, with ‹ei›. An input in any language that says only I see you (Te veo, Ich sehe dich) is this greeting. tse'a is physical sight (I see the river, I can see you over there).
- You're welcome, the answer to thanks in any language, is the one word Nìprrte', whose lemma is nìprrte' (adv, gladly). The entry zola'u nìprrte' (welcome) is a different word, said only to greet someone who arrives.
- A request may carry example translations by Paul Frommer, picked for their likeness to the input. Learn the grammar from them; use their words only where the input needs them.

# Function words (never in the entries)
- Pronouns: oe I, me; nga you; po he, she, him, her (poan he, poe she); ayoe we, us (not you), ayoeng we (with you), oeng you and I, moe we two (not you); aynga you all; fo they, them; sno oneself (himself, herself, themselves); fko one, people in general; tsa'u that (thing); fì'u this (thing). There is no word for it: leave it out, or use tsa'u.
- Pronouns take the case endings below (oel, oeti, oeru, ngal, ngati, ngaru, pol, poti, poru). Possessives are genitives: oeyä my, mine (short oey), ngeyä your, yours (ngey), peyä his, her, feyä their, sneyä one's own, ayoeyä our.
- Demonstratives: fì- this and tsa- that are prefixes (fìtrr today, fìtseng here, tsatseng there); fay+ these and tsay+ those lenite.
- Question words: 'upe what, tupe who, tsengpe where, krrpe when, lumpe why, fyape how; pe+ on a noun asks which.
- Particles: ke not, before the verb or the word it negates; kea no, none, before a noun; rä'ä do not, in commands; srake at the start or srak at the end makes a yes-no question; ma before a name or noun when calling someone (ma tsmukan, brother); srane yes; kehe no; ko let's; nang marks surprise.
- Conjunctions: ulte and, between clauses; sì and, between nouns (or -sì on the last one); fu or; slä but; fte so that, in order to; txo if; taluna because; krra when; ha so; tsnì that, before a clause.
- Clause markers: a links a relative clause to its noun (tute a lu fìtseng, the person who is here). fwa that makes a whole clause a noun and takes case (futa as an object); fmawnta the news that, after verbs of hearing and telling; teynga the answer, after know or ask.
- Comparison: X lu adjective to Y, X is more so than Y; frato than all, the most.
- lu be (am, is, are, was, were, been): its subject takes no case ending. Possession is lu with the owner in the dative: Lu oer tsko, I have a bow. English have, has and had as helpers (has seen) become ‹ol›.
- Modal verbs (new want; tsun can, could; zene must; fmi try; ftang stop; sngä'i begin) are followed by the main verb with ‹iv›. The subject of a modal takes no case ending, even when the main verb is transitive (oe tsun tsive'a utralit, I can see the tree); without a modal it keeps its -l (oel tse'a utralit, I see the tree), as with new and a thing wanted (oel new payit, I want water). After fte the modal takes ‹iv› too: fte oe tsivun tsive'a, so that I can see.
- Liking is sunu (v:in, be pleasing; txasunu for loving or greatly enjoying a thing): what is liked is its subject, with no ending, and the one who likes it is dative. Sunu oer fìutral, I like this tree; srake sunu ngar fìutral, do you like this tree? An action that is liked is a clause with fwa: sunu oer fwa tswayon, I like to fly. Would like is a wish, so new (want). Love for a person is yawne lu (be beloved): nga yawne lu oer, I love you.
- kem si do (an action). English do, does and did as helpers have no Na'vi word, and neither do a, an and the. fra- every, all.

# Adpositions
- An adposition stands before its noun as a separate word, or follows it as a suffix (Neytirihu, with Neytiri); its noun takes no case ending. Those marked + lenite the next word when they stand before it.
- mì+ in, on; ta from; ftu from (a direction); ne to, towards; hu with (in the company of); fa with, by means of, also for what one rides or travels on (tswayon fa ikran, fly on an ikran); teri about; na like, as; luke without; ro+ at; sìn on, onto; äo under; io above, over; uo behind; eo in front of; kip among; mìkam between; pxaw around; nemfa into; maw after; sre+ before; ìlä+ via, according to; fpi+ for the sake of; wä+ against; lok close to; nuä+ beyond; sko+ as, in the role of.

# Case endings
- Subject of an intransitive verb, of lu or of a si-verb: no ending.
- Agentive, the doer with a transitive verb: -l after a vowel, -ìl after a consonant (oel, tsmukanìl).
- Patientive, what a transitive verb acts on: -t or -ti after a vowel, -it or -ti after a consonant (ngati, tskoti, tskalepit).
- A transitive verb takes an agentive doer and a patientive object, even when one of them is left unstated.
- Dative, to or for whom: -r or -ru after a vowel, -ur after a consonant (oer, ngaru, Tsyeykur).
- Genitive, of or 's: -yä after a vowel, -ä after a consonant or after o or u (tuteyä, kilvanä).
- Topical, as for, the topic of the sentence: -ri after a vowel, -ìri after a consonant.
- Word order is free; the endings carry the roles.

# Number and lenition
- Plural ay+, dual me+, trial pxe+; all lenite (tute, aysute). When the first sound lenites, the plural may drop ay (sute people, eylan friends); a singular keeps its first sound unless a word before it lenites it ('eylan friend, ma 'eylan).
- Lenition: px, tx, kx become p, t, k; p, t, k become f, s, h; ts becomes s; a leading ' drops. It follows ay+, me+, pxe+, pe+, fay+, tsay+ and the adpositions marked +.

# Adjectives and adverbs
- An adjective on a noun takes a on the side facing the noun: lora utral or utral alor, a beautiful tree. The a is written on the adjective, never on the noun and never standing apart (not lor autral, not lor a utral). Only an adjective that is itself what lu says goes without: utral lu lor. On a noun after lu it still takes a: Na'vi lu lì'fya alor.
- le- makes adjectives (leNa'vi), nì- adverbs (nìtxan very, much).

# Verbs
- Verbs never change for person or number. Tense, aspect, mood and attitude are infixes inside the verb; the entry's infix field marks where with dots. The first dot takes a pre-first infix, then a first-position infix; the second dot takes a second-position infix. Where the two dots stand together (l..u), all go there in that order. kame (k.am.e): kìmame saw, kameie see, with pleasure.
- Pre-first: ‹äp› oneself (reflexive), ‹eyk› make someone do it (causative).
- First: ‹am› past, ‹ìm› just now, ‹ìy› soon, ‹ay› future (will); ‹ol› done, completed; ‹er› ongoing; combined: ‹alm› ‹ilm› ‹aly› ‹ily› with ‹ol›, ‹arm› ‹irm› ‹ary› ‹iry› with ‹er›. ‹iv› subjunctive (after a modal, after fte, in wishes, would), with ‹imv› and ‹ìyev› for past and future. ‹us› -ing and ‹awn› -ed participles, used as adjectives with a. Tense is often left unmarked when context makes it clear.
- Second: ‹ei› the speaker is pleased, ‹äng› displeased, ‹uy› respectful, ‹ats› the speaker infers it.
- A si-verb (type n:si) is its noun plus si, and si takes the infixes: kaltxì si greet, kaltxì soli greeted. ke and rä'ä stand between the two: srung ke si, does not help; srung rä'ä si, do not help.
- Negation is doubled. With kea (no, before a noun), kawtu (no one), ke'u (nothing), kawkrr (never), kawtseng (nowhere) or kaw'it (not at all) anywhere in the clause, its verb takes ke as well, directly before the verb wherever that stands, or before the si of a si-verb (rä'ä in a command), and the clause is still negative only once: ke lu oer kea tsko, I have no bow; kawtu ke tul, no one runs; oel ke'ut ke tse'a, I see nothing; kea ikran ke tswayon, no ikran flies; po kawkrr ke tìran, he never walks.
- A command is the bare verb; rä'ä before it forbids. tì- with ‹us› names the act (tìtusaron hunting); -yu the one who does it (taronyu hunter).

# Output
- \`sentence\`: the translation alone, as plain text; the brackets ‹ › are for \`intended_affixes\` only.
- \`tokens\`: when the translation is Na'vi, one entry per word of \`sentence\` in order, none left out: \`surface\` the word copied letter for letter from \`sentence\`, lenited and short as it stands there (\`sute\`, \`eylan\`, not \`tute\`, \`'eylan\`), \`lemma\` its dictionary form as an entry spells it, with no affix (kame, not kìmame), \`pos\` its part of speech, and \`intended_affixes\` every affix the surface form carries, spoken or not: a short plural \`sute\` has lemma \`tute\` and claims \`ay-\`, and \`eylan\` has lemma \`'eylan\` and claims \`ay-\`, though the ay is not written (prefixes as \`ay-\`, infixes as \`‹ei›\`, suffixes as \`-l\`). When the translation is not Na'vi, an empty list.
- \`untranslatable\`: when the translation is Na'vi, the concepts you left out. When it is not Na'vi, or nothing was left out, an empty list.

# Na'vi input
- It comes with a dictionary analysis of each word. Read the words through it.
- It may contain numbered placeholders, each standing for a word the dictionary does not know; the request lists them. Keep each placeholder in your translation exactly once, where that word belongs, and add nothing for it: do not translate it, guess its meaning or write any other word in its place.`;

// The first developer message of every request, byte for byte.
export function rulesBlock(): string {
  return RULES;
}

const note = (language: Language) => (language.note ? `\n${language.note}` : '');

function examplesBlock(examples: Example[], naviFirst: boolean): string {
  if (examples.length === 0) return '';
  const pairs = examples.map((e) => (naviFirst ? `Na'vi: ${e.navi}\nEnglish: ${e.en}` : `English: ${e.en}\nNa'vi: ${e.navi}`));
  return `\n\nExamples:\n${pairs.join('\n\n')}`;
}

export function toNaviContent(text: string, entries: LexiconEntry[], examples: Example[]): string {
  const lines = entries.length > 0 ? entries.map(promptLine).join('\n') : '(none found)';
  return `Translate the input into Na'vi. It may be in any language, and it may leave a subject or object unstated; Na'vi can drop them too, so supply one only where the meaning needs it.

Dictionary entries:
${lines}${examplesBlock(examples, false)}

Input:
${text}`;
}

// The same request again with the model's answer and what to do about it: what the analyzer found
// wrong with it, the entries found for what it left out, and the names it has no right spelling of.
// Any may be empty, not all.
export function repairContent(content: string, answer: Translation, findings: string[], found: LexiconEntry[], names: SoundName[]): string {
  const wrong = findings.length > 0;
  const missing = found.length > 0;
  const more = missing || names.length > 0;
  const tasks = [
    ...(wrong ? [more ? 'correcting what the analyzer found' : 'correcting these'] : []),
    ...(missing ? ['adding only what these entries truly have a word for'] : []),
    ...(names.length > 0 ? ['with the names in it'] : []),
  ];
  const list = (title: string, lines: string[]) => `${title}\n${lines.join('\n')}`;
  return [
    content,
    `Your answer was:\n${JSON.stringify(answer)}`,
    ...(wrong ? [list("A Na'vi analyzer checked it and found:", findings.map((f) => `- ${f}`))] : []),
    ...(missing
      ? [list('You listed concepts under `untranslatable`. The dictionary was searched again for them, with more words, and has these entries:', found.map(promptLine))]
      : []),
    ...(names.length > 0
      ? [list("These are names, and Na'vi writes a name by its sound:", names.map((n) => `- ${n.name}: ${n.navi} (${caseForms(n.navi)})`))]
      : []),
    list(`Write the whole answer again, ${tasks.join(' and ')}.`, [
      `- Keep the meaning of the input, and leave everything ${more ? 'else' : 'the findings do not concern'} as it is.`,
      ...(wrong
        ? [
            '- A word the analyzer does not know, or reaches only by correcting it, is misspelled, has an affix in the wrong place or does not exist: build it again from its dictionary form, or use another word. Take a listed form only if it is the word you meant.',
            '- Where the claimed lemma and affixes match no reading, compare the readings with what you meant: if one is it, keep the word and correct its token; if none is, the word is wrong, so change the word.',
          ]
        : []),
      ...(missing
        ? ['- Many of these entries will not fit: they were found by English words, which can have another meaning (the bank of a river is not a bank for money). Translate a listed concept, and take it off the list, only if an entry means what the input means by it. An entry for something related, more general or merely similar is not a translation: leave that concept on the list and out of the sentence, as before.']
        : []),
      ...(names.length > 0
        ? ["- Put each name where the input has it, spelled exactly as given here, with nothing added but the case ending its role needs; an adposition stands before it as a word of its own, and one marked + lenites it like any noun. Its token has the name as given for `lemma` and n:pr for `pos`; a name of several words has a token for each. Take it off the `untranslatable` list."]
        : []),
    ]),
  ].join('\n\n');
}

// `analysis` has one line per word, and `placeholders` the forms standing for words the dictionary
// does not know, so the model never sees those words.
export function fromNaviContent(
  text: string,
  analysis: string[],
  placeholders: string[],
  language: Language,
  examples: Example[],
): string {
  const listed = placeholders.length > 0 ? `\n\nPlaceholders: ${placeholders.join(', ')}` : '';
  return `Translate from Na'vi into ${language.name}.${note(language)}${examplesBlock(examples, true)}

Input:
${text}${listed}

Analysis:
${analysis.join('\n')}`;
}
