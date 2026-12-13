// The Vercel entry (Web-standard `fetch` export). Everything built here lives for the instance.
import { MODEL } from '../src/config.ts';
import { examplePool } from '../src/core/examples.ts';
import { generate } from '../src/core/llm.ts';
import { translate } from '../src/core/pipeline.ts';
import { retrieve } from '../src/lexicon/retrieve.ts';
import { LruMorphology } from '../src/morphology/cache.ts';
import { ReykunyuMorphology } from '../src/morphology/reykunyu.ts';
import { createHandler } from '../src/server/handler.ts';

// Read the lexicon and the train examples at cold start, not inside the first request.
retrieve([], '');
examplePool();

const morphology = new LruMorphology(new ReykunyuMorphology(), 500);

const handler = createHandler({
  // The seam reads OPENAI_API_KEY and builds its client with the config timeout and no retries.
  translate: (input) => translate(input, { generate, morphology, model: MODEL, onRepair: ({ outcome }) => console.log(JSON.stringify({ repair: outcome })) }),
  keyConfigured: () => Boolean(process.env.OPENAI_API_KEY),
  log: (entry) => console.log(JSON.stringify(entry)),
});

export default { fetch: handler };
