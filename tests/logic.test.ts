import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analyze, route, recommend } from '../src/engine.ts'
import { blank, applyImport, previewText, previewJson, record } from '../src/collection.ts'
import type { Entry } from '../src/model.ts'
import { exportExcel, readExcel } from '../src/excel.ts'
import { catalogItems, catalogProgress } from '../src/catalog.ts'

const base = { en: '', source: ['https://example.com/'], reviewed: '2026-12-04' }
const letter: Entry = { ...base, id: 'letter:test', kind: 'letter', zh: '甲信', conditions: [] }
const recipe: Entry = { ...base, id: 'recipe:test', kind: 'recipe', zh: '乙菜', conditions: [{ type: 'entry', id: letter.id }] }
const guest: Entry = { ...base, id: 'guest:test', kind: 'guest', zh: '甲客', aliases: ['灰狐狸'], conditions: [{ type: 'entry', id: recipe.id }, { type: 'stars', min: 20 }] }
const index = new Map([letter, recipe, guest].map(item => [item.id, item]))

test('unreviewed conditions remain unknown and unmet conditions remain visible', () => {
  assert.equal(analyze({ ...guest, conditions: undefined }, blank()).level, 'unknown')
  assert.equal(analyze(guest, blank()).level, 'unknown')
  const player = blank()
  player.resources.stars = 15
  assert.equal(analyze(guest, player).level, 'multiple')
  record(player, [recipe.id], 'unlocked')
  assert.equal(analyze(guest, player).level, 'multiple')
  record(player, [recipe.id], 'owned')
  assert.equal(analyze(guest, player).level, 'one')
})

test('route lists transitive prerequisites in acquisition order', () => {
  assert.deepEqual(route(guest, index).map(x => x.id), [letter.id, recipe.id, guest.id])
  const player = blank()
  player.resources.stars = 20
  record(player, [letter.id], 'owned')
  assert.equal(recommend([...index.values()], player, 'recipe')[0].direct, 1)
})

test('text import resolves aliases, reports duplicates and keeps unmatched names', () => {
  const preview = previewText('客人新增：灰狐狸、甲客、无名\n菜谱新增：乙菜', [...index.values()])
  assert.deepEqual(Object.keys(preview.records), [guest.id, recipe.id])
  assert.deepEqual(preview.unmatched, ['无名'])
  assert.equal(preview.duplicates, 1)
})

test('an incomplete list cannot erase existing records through replacement', () => {
  const player = blank()
  record(player, [letter.id], 'owned')
  const preview = previewText('甲客、未知', [...index.values()])
  assert.throws(() => applyImport(player, preview, 'replace'))
  assert.equal(applyImport(player, preview, 'merge').records[letter.id].status, 'owned')
})

test('full backup preserves records absent from a new catalog and rejects invalid data', () => {
  const player = blank()
  record(player, ['guest:retired'], 'owned')
  const preview = previewJson(JSON.stringify(player), index)
  assert.deepEqual(preview.unknownIds, ['guest:retired'])
  assert.deepEqual(applyImport(blank(), preview, 'replace'), player)
  assert.throws(() => previewJson('{"schema":1,"records":{"guest:retired":{"status":"invalid"}}}', index))
})

test('spreadsheet roundtrip preserves resources, timestamps and unknown IDs', async () => {
  const player = blank()
  player.resources.stars = 15000
  record(player, [letter.id, 'letter:retired'], 'owned', true)
  const workBook = await exportExcel(player, index)
  const imported = await readExcel(workBook, index)
  assert.deepEqual(imported.unknownIds, ['letter:retired'])
  assert.deepEqual(applyImport(blank(), imported, 'replace'), player)
})

test('known materials determine whether a fly-in recipe can be attempted', () => {
  const player = blank()
  const hedwig: Entry = { ...letter, recipes: [[{ material: 'daisy' }, null, { material: 'seed' }], [{ material: 'rose' }, null, null]] }
  assert.equal(analyze(hedwig, player).level, 'unknown')
  player.resources.flowers = ['daisy']
  assert.equal(analyze(hedwig, player).level, 'one')
  player.resources.flowers.push('rose')
  assert.equal(analyze(hedwig, player).level, 'ready')
  assert.equal(analyze({ ...hedwig, recipes: [[{ material: 'rose', level: 4 }, null, null]] }, player).level, 'unknown')
})

test('insufficient cod appears in the recommendation conditions', () => {
  const player = blank()
  player.resources.cod = 500
  record(player, [letter.id], 'owned')
  assert.equal(analyze({ ...recipe, price: { currency: '鱼干', amount: 600 } }, player).level, 'one')
})

test('excluded ingredients cannot make a filtered flight recommendation ready', () => {
  const player = blank()
  const hedwig: Entry = { ...letter, recipes: [[{ material: 'goldCan' }, null, null], [{ material: 'daisy' }, null, null]] }
  player.resources.flowers = ['goldCan']
  const [item] = recommend([hedwig], player, 'letter', combo => !combo.some(x => x?.material === 'goldCan'))
  assert.equal(item.level, 'one')
  assert.deepEqual(item.entry.recipes, [[{ material: 'daisy' }, null, null]])
})

test('Chinese collection progress excludes the English-only reference index', () => {
  const reference: Entry = { ...guest, id: 'guest:english', zh: undefined, en: 'English-only Guest' }
  const player = blank()
  record(player, [letter.id, reference.id], 'owned')
  const source = [reference, letter, recipe]
  assert.deepEqual(catalogItems(source, 'localized').map(item => item.id), [letter.id, recipe.id])
  assert.deepEqual(catalogItems(source, 'english').map(item => item.id), [reference.id])
  assert.deepEqual(catalogItems(source, 'all').map(item => item.id), [letter.id, recipe.id, reference.id])
  assert.deepEqual(catalogProgress(catalogItems(source, 'localized'), player), {
    owned: 1, total: 2, remaining: 1, percent: 50,
  })
  assert.equal(player.records[reference.id].status, 'owned')
})
