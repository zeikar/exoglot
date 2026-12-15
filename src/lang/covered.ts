// The words the rules block in src/core/prompt.ts carries, kept apart from its text so the
// language adapters can read them without importing the prompt. src/core/prompt.test.ts checks
// that the block names every word listed here.

// The Na'vi headwords the block names. Retrieval leaves them out, since the block carries them.
export const RULE_NAVI: readonly string[] = [
  'oe', 'nga', 'po', 'poan', 'poe', 'oeng', 'sno', 'fko', "tsa'u", "fì'u",
  "'upe", 'tupe', 'tsengpe', 'krrpe', 'lumpe', 'fyape',
  'ke', 'kea', "rä'ä", 'srake', 'srak', 'ma', 'srane', 'kehe', 'ko', 'nang',
  'ulte', 'sì', 'fu', 'slä', 'fte', 'txo', 'taluna', 'krra', 'ha', 'tsnì',
  'a', 'fwa', 'fmawnta', 'teynga', 'to', 'frato',
  'lu', 'new', 'tsun', 'zene', 'fmi', 'ftang', "sngä'i", 'kem', 'si', 'fìtseng', 'tsatseng',
  'mì', 'ta', 'ftu', 'ne', 'hu', 'fa', 'teri', 'na', 'luke', 'ro', 'sìn', 'äo', 'io', 'uo', 'eo',
  'kip', 'mìkam', 'pxaw', 'nemfa', 'maw', 'sre', 'ìlä', 'fpi', 'wä', 'lok', 'nuä', 'sko',
];

// The English words whose meaning the block carries; keywords (keywords.ts, en.ts) leave them out.
export const RULE_ENGLISH: readonly string[] = [
  'i', 'me', 'my', 'mine', 'you', 'your', 'yours', 'he', 'him', 'his', 'himself', 'she', 'her', 'herself',
  'we', 'us', 'they', 'them', 'their', 'themselves', 'it', 'our', 'this', 'that', 'these', 'those', 'here', 'there',
  'what', 'who', 'where', 'when', 'why', 'how', 'which',
  'not', 'no', 'yes', 'and', 'or', 'but', 'if', 'because', 'so', 'than', 'a', 'an', 'the', 'of',
  'am', 'is', 'are', 'was', 'were', 'be', 'been', 'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would',
  'can', 'could', 'must', 'want', 'every', 'all',
  'in', 'on', 'from', 'to', 'towards', 'with', 'about', 'as', 'without', 'at', 'onto', 'under', 'above',
  'over', 'behind', 'among', 'between', 'around', 'into', 'after', 'before', 'via', 'against', 'beyond',
];
