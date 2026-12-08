# WikDict English–Russian data notice

The dictionary data in `shared/aisy-wikdict-en-ru-v1.json.gz` is derived from the [WikDict English–Russian SQLite database](https://download.wikdict.com/dictionaries/sqlite/2/en-ru.sqlite3), snapshot dated 23 June 2026. WikDict is by Karl Bartel and uses Wiktionary data via DBnary. The dictionary data is licensed under [Creative Commons Attribution-ShareAlike 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

Aisy's changes (format 2): preserve case-sensitive headwords, parts of speech and all cleaned translations from good sense rows; use the simple table only for missing headwords above the documented importance threshold; remove wiki link markup and stress marks; collapse duplicate translations; package as deterministic gzip JSON. The UI offers a short preview and an expandable sense list. These changes are dictionary data under the same CC BY-SA 4.0 license. The Aisy application code and private learner data are separate.

Source SHA-256: `3f65395883b996131c9b7a7b7b7c14c1b4458c892fae0050decd71dc0a3b4b0a`.

Rebuild: `python scripts/import-wikdict-en-ru.py --input <downloaded-en-ru.sqlite3>`. The raw SQLite file is not part of this repository. The derived gzip is publicly downloadable from `/api/v1/dictionary/export`, and the in-app attribution points to `/dictionary-sources.html`.
