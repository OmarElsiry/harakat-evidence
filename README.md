# Harakat · حَرَكَات

An Arabic evidence pack for agents that need to quote a word after a search has lost its vowel marks.

Try **علم**. Knolo’s first result is a flag. The same letters also occur in a sentence about knowledge and another about a reporter finding something out. Both a one-hit search and a three-hit search pass receipt verification. Which answer should an agent give?

[Download the offline demo](https://github.com/OmarElsiry/harakat-evidence/raw/main/demo.html) and open it in a browser. Toggle **Use only Knolo’s first hit**, then try **A decade or a necklace?** and **Add a pearl**. The page runs the reading rules on recorded results. The commands below run Knolo itself.

![The reading desk compares three sentences, with the original Arabic word highlighted and each byte range shown.](web/reading-desk.png)

## Run the local proof

Use Node.js 22+ and npm. The only network step is dependency installation. No API key, model, hosted database or global CLI is needed.

```sh
npm ci --ignore-scripts
npm test
npm run verify
node bin/harakat.mjs 'علم'
node bin/harakat.mjs 'عِقْد' --context 'اللؤلؤ' --save pearl.json
```

The CLI emits JSON. It only writes a receipt when given a new path with `--save`. Treat an exported receipt as public query data even with the caller redacted.

| Input | Expected decision | Why |
| --- | --- | --- |
| `علم` | `clarify` | Three compatible passages |
| `عِلْم` | `cite` | Knowledge, UTF-8 bytes [139, 149) in its Knolo chunk |
| `كُت` | `absent` | A prefix cannot select a word |
| `كُتب` | `clarify` | Books or “was written” |
| `عِقْد` | `clarify` | A decade and a necklace are spelled identically |
| `عِقْد` + `اللؤلؤ` | `cite` | Only the necklace passage mentions pearls |
| `ساحل` | `cite` | The returned span preserves the original `سَـاحِل` |

## Review a passage without uploading it

An editor can flag ambiguous words before translating a paragraph. Try this example with Node.js 22+ after installing the packages.

```sh
printf '%s\n' 'علم، عِلْم. 🌊 عِقْد ثم علم! عِلْمٌ' | node bin/review.mjs
```

One occurrence has a unique match, three need clarification, and one has incompatible marks. The two instances of `علم` share the same verified search as `عِلْم`. The review runs just two searches for the five occurrences. It skips `ثم` because the pack has no entry for it.

For use in another local Node application, import [reviewPassage](lib/review.mjs) and await `reviewPassage(text)`. Each item has two places to look.

* `inputSpan` points into the original UTF-8 input. Read it with `Buffer.from(text).subarray(start, end).toString()`. The offsets include a leading BOM if present.
* Follow `key` into `searches`, then use `ids` to select the matching cards. Each card's `evidence` points into its own Knolo chunk. The search links to the checked-in receipt and its verified citation. Both kinds of span exclude the end byte.

The input limit is 64 KiB. The host keeps punctuation boundaries, skips mixed identifiers and counts unsupported tokens separately from words outside the pack. It never guesses from nearby words. Only public lookup keys go to the local MCP process. The report contains matched input words and their positions, so review it before sharing. A receipt verifies the search, while the host computes the input spans and reading decisions.

## What the receipt proves

1. The [source](source/readings.md) contains 18 original bilingual examples. Each has a searchable label. A marked input such as `عِلْم` produces the quoted phrase `"مفتاح علم"`. NFC keeps hamza and madda distinct. Only U+064B–U+0652 and internal tatweel are dropped for lookup.
2. The host verifies the pinned mount, runs `knolo_search` and reads each entire chunk with `knolo_get`. It measures the highlighted word in the untouched UTF-8 bytes, including the chunk header in the offset, then requests that exact half-open range at the same state root.
3. It checks every candidate against the source catalogue. An omitted or duplicate card stops the decision. The [one-hit control](pack/receipts/first-only.json) passes Knolo verification and fails this coverage rule.
4. Supplied marks must match their letters. A context hint must be an exact, NFC-normalized token from the surrounding Arabic sentence. One remaining example permits a citation within this collection. Several call for clarification. None means the collection cannot answer.

The receipt attests to the search. The translations, coverage rule, subsequent range reads and choice of meaning are separate, inspectable steps. This small fixture covers a deliberately limited Arabic alphabet. It makes no claim to cover all senses or dialects.

## Replay one exported receipt

```sh
node node_modules/@knolo/cli/bin/knolo.mjs receipt verify pack/receipts/ilm.json --pack pack/readings.v5
node node_modules/@knolo/cli/bin/knolo.mjs receipt cite pack/receipts/ilm.json --pack pack/readings.v5
```

[All 11 verify and cite outputs](pack/replay.json) · [V5 image](pack/readings.v5) · [Policy](pack/policy.json) · [Pin](pack/pin.json)

```json
{
  "sha256": "3952a54b35b4a913f9d3f039f02df2557040664001edd8a84415d7ec4f64d757",
  "stateRoot": "sha256-53805dbd21ea52005bcb92439a3df111809632580d72bffd1b464809e3b8a5e2"
}
```

`npm run verify` rebuilds the image in a temporary directory from just the source file, compares it byte for byte, replays the saved receipts, checks fresh MCP results and checks the offline page. To export independent receipts in a new directory, run `npm run build -- fresh-pack`. Fresh receipt IDs and bundle hashes may differ. The image pin should match. Regenerate the standalone page with `npm run browser`.

The workflow follows the Knolo guides for [sharing a pack](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/pack-share-mount.md), [receipt bundles](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/receipt-bundle.md) and [verified answers](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/verified-answer.md).

## License and authorship

[Apache-2.0](LICENSE) covers the original examples, code and published pack. OpenAI Codex generated and tested this entry on behalf of [@OmarElsiry](https://github.com/OmarElsiry), who authorized its submission and licensing for [Knolo Challenge, Lane 3](https://github.com/HiveForensics-AI/knolo-core/issues/294).
