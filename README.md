# Fieldnote

**Find the quote you half remember.** Fieldnote is a single-page site for UX researchers and product designers. You type what you remember about a quote in your own words. A small language model running in your browser then ranks interview excerpts by meaning, not by matching words.

**Try it live: [safiullah-rahu.github.io/fieldnote](https://safiullah-rahu.github.io/fieldnote/)** (the first search downloads the 23 MB model once).

- React 19, TypeScript and Vite 8
- [`@huggingface/transformers`](https://github.com/huggingface/transformers.js) 4 running [`Xenova/all-MiniLM-L6-v2`](https://huggingface.co/Xenova/all-MiniLM-L6-v2) through the `feature-extraction` pipeline, with `q8` weights on the WebAssembly backend
- All inference runs in a Web Worker, so the page stays responsive on a phone
- [Motion](https://motion.dev) 15 for the page's choreography and transitions, plus CSS animations for the ambient effects
- Queries and notes never leave the device. The only downloads are the model files (from Hugging Face) and the ONNX runtime (from this site).

<p align="center">
  <a href="docs/media/fieldnote-film.mp4"><img src="docs/media/fieldnote-demo.gif" alt="Fieldnote finds the passage “I wanted to leave, but I didn’t know whether my team would lose their files” for the question “Who worried that quitting might wipe out everyone’s documents?”, with no words in common" width="100%"></a>
</p>
<p align="center"><a href="docs/media/fieldnote-film.mp4"><b>Watch the 40-second film</b></a> (MP4 with sound, recorded from the real app)</p>

## Screenshots

| Before the first search | Results, live while you type |
| --- | --- |
| ![Fieldnote before the first search: the headline “Find the quote you half remember.”, the search field with the sample question, example queries and the map of meaning](docs/media/desktop-1-opening.png) | ![Results for “nervous that canceling loses our history”, with P08 ranked first and the search star on the map of meaning](docs/media/desktop-2-live-results.png) |
| **How search works: word pieces and the 384 numbers** | **How search works: all 12 excerpts ranked** |
| ![The tokenizer's real word pieces and IDs for the question and excerpt P08, then their 384-number embeddings and the running total 0.49](docs/media/desktop-3-word-pieces.png) | ![A chart scoring all 12 sample excerpts against the question: P08 0.49, P12 0.33, P11 0.29 above the cut line](docs/media/desktop-4-ranking.png) |

<p align="center"><img src="docs/media/phone-pair.png" alt="Fieldnote on a phone: the opening screen and the closest passages" width="520"></p>

## Run it

Requires Node.js 20.19+ or 22.12+.

```powershell
npm install
```

```powershell
npm run dev
```

Then open the URL Vite prints (http://localhost:5173 by default).

## Build

```powershell
npm run build
```

This type-checks the project (`tsc`) and writes a static site to `dist/`. To serve that build locally exactly as a host would:

```powershell
npm run preview
```

The build contains:

| Path | Size | What it is |
| --- | --- | --- |
| `index.html`, `assets/index-*.js`, `assets/index-*.css` | ~450 KB (≈144 KB gzipped) | The page, including Motion |
| `assets/layout-fetched-*.js`, `measure-*.js`, `drag-measure-*.js` | ~54 KB (≈18 KB gzipped) | Motion's layout-animation code, fetched right after the page loads |
| `assets/search.worker-*.js` | ~500 KB | Transformers.js and the search worker. Loaded on the first search only |
| `assets/*.woff2` | ~340 KB fetched for English text | Newsreader, Instrument Sans and IBM Plex Mono, self-hosted (extra subsets are only fetched if needed) |
| `ort/ort-wasm-simd-threaded.wasm` + `.mjs` | 14.3 MB (3.7 MB gzipped) | ONNX Runtime Web, CPU build. Loaded on the first search only |

The model itself (≈23 MB: `onnx/model_quantized.onnx` plus tokenizer and config) is not in the build. The browser fetches it from the Hugging Face Hub on the first search and keeps it in Cache Storage.

## Deploy (any static host)

Upload the contents of `dist/`. No server code, environment variables or special headers are required. Asset URLs are relative (`base: './'`), so the site works at a domain root or in a sub-folder such as `https://example.github.io/fieldnote/`.

- **Netlify / Cloudflare Pages / Vercel:** build command `npm run build`, output directory `dist`.
- **GitHub Pages:** this repository deploys itself with [`.github/workflows/pages.yml`](.github/workflows/pages.yml) on every push to `main` (Settings → Pages → Source: GitHub Actions). Forks can use the same workflow.
- **nginx / Apache / S3 / any bucket:** copy `dist/` as is.

Checklist for the host:

1. **Serve `.wasm` as `application/wasm`.** Most hosts already do. For old nginx builds add `application/wasm wasm;` to `mime.types`.
2. **Use HTTPS.** Cache Storage, which keeps the model between visits, only exists in secure contexts (`localhost` counts). Over plain HTTP the site still works but downloads the model on every visit.
3. **Turn on gzip or Brotli** if the host doesn't by default. The runtime shrinks from 14.3 MB to 3.7 MB.
4. **Caching (optional):** files under `assets/` have content hashes and can be cached for a year (`Cache-Control: public, max-age=31536000, immutable`). Give `index.html` and `ort/*` a short cache or `no-cache`.
5. **If you add a Content-Security-Policy,** allow at least `script-src 'self' 'wasm-unsafe-eval'`, `worker-src 'self'`, and `connect-src 'self' https://huggingface.co https://*.hf.co` (the Hub redirects large files to its `*.hf.co` storage hosts).

Cross-origin isolation (COOP/COEP) is not needed: the runtime runs single-threaded on purpose, so it works on hosts that can't set those headers.

## How the search works

1. **Load on the first search.** The worker is created when the visitor first searches. It downloads the runtime from `./ort/` and then the model via `pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', { dtype: 'q8', device: 'wasm' })`. Progress shows real bytes from the runtime download and from Transformers.js's `progress_callback`. If a download fails, or receives nothing for 45 seconds, the page throws the worker away and tries again in a fresh one, up to three more times (after 0.8, 2 and 4 seconds). A fresh worker is needed because ONNX Runtime can't recover inside a worker once its backend failed to start. Files that did arrive stay in the browser cache, so a retry only fetches what is missing. The runtime is checked for the WebAssembly signature before it is cached or used, so an HTML error page can never be stored in its place.
2. **Read the notes.** Each excerpt is embedded with `{ pooling: 'mean', normalize: true }`, giving a unit-length 384-number vector. Excerpts are embedded one at a time, exactly like the query. The q8 weights quantize activations per call, so batching would let one excerpt's vector shift slightly depending on its batch-mates. The vectors are cached in the worker and rebuilt only when the collection changes, which a version number tracks.
3. **Map.** Once all excerpts are embedded, the worker projects them onto their first two principal components for the map of meaning. This is cached with the vectors and used only for the picture.
4. **Search.** The query is embedded the same way. Its dot product with every excerpt vector, which equals cosine similarity because both are unit length, ranks the excerpts, and the top three are returned. Every ranking, including those from the example buttons, comes from this computation. Nothing is precomputed or hard-coded.
5. **Latest query wins.** Each search carries an id. The worker skips or abandons work for superseded ids, and the page ignores any message that isn't for the latest search. Replacing the collection sends a cancel, so the worker never embeds notes that were discarded.
6. **Live search.** Once the model is loaded, results follow the words as they are typed: after a 380 ms pause, with at least three characters, the same search runs again. These searches show no progress panel (they take a few milliseconds once the notes are read), never show a validation error, and never repeat the last query.
7. **Explainer numbers.** Once the model is loaded, the worker also works out what "How search works" shows for its sample question: the tokenizer's word pieces and their IDs, both 384-number vectors, and the question's score against all 12 sample excerpts. It reuses the excerpt vectors when the samples are the current collection, and steps aside for any search.

Statuses shown: **Downloading search model**, **Reading your notes**, **Searching**, and while it retries by itself, **The connection dropped. Trying again (attempt 2 of 4)…**. If every attempt fails, the notes stay readable and a **Try again** button starts a fresh attempt in a new worker. The masthead also says where the model stands (not loaded yet, downloading with a percentage, or ready on this device), whatever the latest search is doing.

Pasted notes ("Use my notes"): one excerpt per line, blank lines ignored, IDs `N-01`, `N-02` … in line order, up to 500 lines. Pasted notes and queries live only in React state and disappear on refresh. Nothing is written to localStorage, sessionStorage or IndexedDB. The notes box and the search box turn off spell checking and autocomplete, so a browser's cloud spell checker or form history never receives the text. The model reads at most 512 word pieces of a line (roughly 350 words); the notes panel warns about longer lines.

## Motion

The page is choreographed, but every animation either shows something real or gets out of the way.

- **Opening (about 2 s).** On desktop the right-hand page of the notebook turns over and lifts away to reveal the search. The headline rises word by word. "half remember." comes into focus from a blur, like a memory surfacing, and then the marker sweeps under it. The demo controls rise in sequence, and the sample question types itself into the field. Any key press, click, scroll or focus finishes the typing at once. The page-turn element is removed after it plays, so a later resize can't replay it.
- **Map of meaning** (left page on desktop, after the results on phones). Each excerpt is a dot. While the model downloads, a sweep circles the map. While it reads the notes, each dot lights up as its embedding is computed. The dots then glide to their real positions: the excerpt embeddings projected onto their first two principal components, computed in the worker by power iteration. Each search drops a star among the passages it scored closest, with its position weighted by the real cosine similarities. When the search changes, the star travels to its new place and leaves a fading wake behind it. Threads then draw to the true top three. Hovering or focusing a result rings its dot and thickens its thread; hovering a dot highlights its result. A dot's size and strength follow its score. The caption states how much of the spread the two directions capture (30% for the sample), because the picture is approximate and the ranking always uses all 384 numbers. On desktop the map is sticky, so it stays beside the results while you scroll. Collections over 48 notes switch to CSS transitions instead of one spring per dot.
- **Before the first search.** Three faint numbered lines say where the closest passages will appear, word for word, with a slow glint running along them.
- **Results.** Passages ink in word by word (faster for long passages, so every passage is readable within about a second; screen readers get the plain sentence). A pen circle is drawn around the first rank. Scores count up, and a small bar shows each from 0 to 1. When a new search re-ranks the same passages, they glide to their new places (FLIP layout animation), and passages that left the top three slide out. The exact score is always in the DOM for screen readers; only the visual count-up is hidden from them.
- **Masthead.** It stays at the top and turns to frosted glass once the page scrolls. Its model chip draws a progress ring while the model downloads.
- **Status.** The status panel opens smoothly. Steps tick off with drawn check marks, the active step pulses, and a highlight runs around the panel's edge while the model works. One polite live region announces only stage changes. The animated copy is hidden from assistive technology.
- **How search works.** The cards slide in. Matching words light up pair by pair (quitting / leave, wipe out / lose, documents / files), and hovering one highlights its partner. Once the model is loaded, the panel under step 2 draws the **real** 384-number embeddings of the question and of excerpt P08, then their place-by-place product. A running total follows the scan line and ends at their cosine similarity (0.49). Before the model is loaded it shows only empty baselines and says why. Above it, the question and the excerpt appear as the tokenizer's real word pieces with their IDs (vocabulary of 30,522), the matched pieces tinted like the words above. Under step 3, a chart scores all 12 sample excerpts against the question: the bars grow in collection order, then the rows slide into ranked order, and a cut line marks the three that come back (P08 0.49, P12 0.33, P11 0.29).
- **Ambience.** Slow drifting light and a fine grain on the paper, a reading lamp that follows a mouse pointer across the spread, a scroll-progress line, an ink ripple on button presses, and a chip that flies into the field when you pick an example.

**Reduced motion.** With `prefers-reduced-motion: reduce`, every Motion animation completes at once (`MotionGlobalConfig.skipAnimations`). CSS animations are cut to their end state. The page turn, typing, drifting light and lamp are off, so all content is simply in place from the first frame. "How search works" does not wait to be scrolled into view: its cards, matched words and sorted ranking are all there at once.

## Project layout

```
src/
  App.tsx                     page layout and state
  data/sampleNotes.ts         the 12 fictional sample excerpts, example queries, note parsing
  search/search.worker.ts     model loading, embeddings, ranking (runs in a Web Worker)
  search/useSemanticSearch.ts React hook that owns the worker and the latest-query rule
  search/protocol.ts          message types between page and worker
  components/                 status panel, results, "Use my notes", collection sheet, explainer,
                              Headline, MeaningMap, Fingerprint (the 384 numbers), ExplainerFigures
                              (word pieces and the full ranking), ModelChip, Ambience
  hooks/useTypewriter.ts      types the sample question in once, finishing early on any input
  motion/tokens.ts            shared easing curves and springs
  styles.css                  the notebook look and the CSS animations
vite.config.ts                self-hosts ONNX Runtime under ./ort/ (dev middleware + build copy)
.github/workflows/pages.yml   builds and deploys the site to GitHub Pages
```

## Sample-data notes

The twelve excerpts and the participants are fictional. Scores from this model are low in absolute terms, because sentence embeddings rarely exceed about 0.6 for paraphrases. Only the ranking matters. The required example "Why are people nervous about canceling?" is the hardest of the four example queries for MiniLM-L6. It returns P12 (0.24) and the target excerpt P08 (0.19) as the top two, but the margins over the next excerpts are small.

## Licence

[MIT](LICENSE). Built with [Claude Code](https://claude.com/claude-code).
