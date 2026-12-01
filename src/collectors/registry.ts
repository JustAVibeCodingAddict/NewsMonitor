/** Os quatro coletores, pelo id usado na linha de comando e nos dados. */

import type { CollectorId } from "../core/collector-ids.js";
import { createFeedCollector } from "./feed.collector.js";
import { gdeltCollector } from "./gdelt.collector.js";
import { googleNewsCollector } from "./google-news.collector.js";
import type { Collector } from "./types.js";

export const COLLECTORS: Readonly<Record<CollectorId, Collector>> = {
  gdelt: gdeltCollector,
  googleNews: googleNewsCollector,
  rss: createFeedCollector("rss"),
  officialSources: createFeedCollector("officialSources"),
};
