import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import {candidateLemmas} from './basic-dictionary-forms.js';

const path = new URL('../shared/aisy-wikdict-en-ru-v1.json.gz', import.meta.url);
const source = JSON.parse(gunzipSync(readFileSync(path)).toString('utf8'));
if (source.source !== 'WikDict English-Russian' || source.license !== 'CC-BY-SA-4.0'
  || !/^[a-f0-9]{64}$/u.test(source.sourceSha256)
  || Object.keys(source.words || {}).length < 50_000) {
  throw new Error('WIKDICT_DATA_INVALID');
}
const words = new Map(Object.entries(source.words));
const senses = new Map(Object.entries(source.senses||{}));
const SCHOOL_MEANINGS = Object.freeze({box:['коробка','ящик'],mean:['значить','означать','иметь в виду','злой'],
  kind:['добрый','вид','тип'],watch:['смотреть','наблюдать','часы'],die:['умирать','умереть','кубик'],
  hope:['надеяться','надежда'],bank:['банк','берег'],book:['книга','бронировать'],
  'take off':['снимать','взлетать'],go:['идти','ходить','ехать'],student:['ученик','студент']});

export function lookupWikdict(word) {
  const raw = String(word || '').trim(),lower=raw.toLocaleLowerCase('en');
  const key=words.has(lower)?lower:raw;
  const values = words.get(key);
  if (!Array.isArray(values) || !values.length) return null;
  const entries=senses.get(key)||[];
  const groups=new Map();
  for(const entry of entries){if(!groups.has(entry.pos))groups.set(entry.pos,[]);groups.get(entry.pos).push(...entry.values)}
  const priorities=Object.hasOwn(SCHOOL_MEANINGS,key)?SCHOOL_MEANINGS[key]:[];
  const candidates=[...priorities.filter(value=>values.includes(value)),...[...groups.values()].map(group=>group[0]),...values];
  const translations = [];
  for (const value of candidates) {
    if (typeof value !== 'string' || !value || value.length > 70) continue;
    if(translations.includes(value))continue;
    if ([...translations, value].join('; ').length > 155) break;
    translations.push(value);
    if (translations.length >= 4) break;
  }
  const proper=raw!==key&&words.has(raw)?senses.get(raw)||[]:[];
  const meanings=[...entries,...proper].map(entry=>({partOfSpeech:entry.pos,
    sense:entry.sense,translations:entry.values}));
  if(!meanings.length)meanings.push({partOfSpeech:'',sense:'',translations:values});
  return translations.length ? { tr: translations.join('; '), source: 'wikdict',meanings,
    caseSensitive:raw!==lower&&words.has(raw),version: source.sourceVersion+'-senses-v2' } : null;
}

export function lookupWikdictForm(word) {
  const term=String(word||'').trim().toLocaleLowerCase('en');
  if(!/^[a-z][a-z'-]{2,79}$/u.test(term))return null;
  for(const lemma of candidateLemmas(term)){
    const base=lookupWikdict(lemma);
    if(base)return{...base,tr:`Возможная форма слова ${lemma}: ${base.tr}`.slice(0,160)};
  }
  return null;
}

export const wikdictMetadata = Object.freeze({ source: source.source, version: source.sourceVersion,
  license: source.license, sourceUrl: source.sourceUrl, sourceSha256: source.sourceSha256,
  entries: words.size });
