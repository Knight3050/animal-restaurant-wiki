import { test } from 'node:test'
import assert from 'node:assert/strict'
import { describe, storeProgress, analyze, route, recommend } from '../src/engine.ts'
import { blank, applyImport, loadLocalCollection, previewText, previewJson, record } from '../src/collection.ts'
import { collectionStatus, collectionStatuses, title } from '../src/model.ts'
import type { Entry } from '../src/model.ts'
import { exportExcel, readExcel } from '../src/excel.ts'
import { catalogItems, catalogProgress, catalogTab, catalogTabs, inCatalogTab, inFacilityLocation, letterFamily, orderByCatalog } from '../src/catalog.ts'
import { reviewOwnedList } from '../src/collection.ts'

const base = { en: '', source: ['https://example.com/'], reviewed: '2026-12-04' }
const letter: Entry = { ...base, id: 'letter:test', kind: 'letter', zh: '甲信', conditions: [] }
const recipe: Entry = { ...base, id: 'recipe:test', kind: 'recipe', zh: '乙菜', conditions: [{ type: 'entry', id: letter.id }] }
const guest: Entry = { ...base, id: 'guest:test', kind: 'guest', zh: '甲客', aliases: ['灰狐狸'], conditions: [{ type: 'entry', id: recipe.id }, { type: 'stars', min: 20 }] }
const index = new Map([letter, recipe, guest].map(item => [item.id, item]))

test('catalog defaults to the first game subcategory and uses English only as a fallback', () => {
  assert.deepEqual(catalogTabs.customers?.map(item => item.name), ['顾客', '特殊', '摊主', '嘉宾'])
  assert.deepEqual(catalogTabs.mementos?.map(item => item.name), ['纪念', '装扮', '海报'])
  assert.deepEqual(catalogTabs.letters?.map(item => item.name), ['独立信件', '系列信件', '分类待核对'])
  const defaultTab = catalogTab('customers', '')!
  assert.equal(defaultTab.name, '顾客')
  assert.equal(inCatalogTab(guest, defaultTab), true)
  assert.equal(inCatalogTab({ ...guest, kind: 'special' }, defaultTab), false)
  assert.equal(inCatalogTab({ ...letter, letterType: '系列信件' }, catalogTab('letters', 'series')!), true)
  assert.equal(inCatalogTab({ ...letter, letterType: '涨价许可' }, catalogTab('letters', 'series')!), true)
  assert.deepEqual(letterFamily({ ...letter, series: "Eggy the Handyman's Letter" }), { section: 'staff', name: '打杂的鸡蛋的信件' })
  assert.equal(inFacilityLocation({ ...guest, kind: 'facility', area: '花园' }, '花园'), true)
  assert.equal(title({ ...guest, zh: undefined, en: 'English entry' }), 'English entry')
})

test('catalog follows reviewed game order and keeps unreviewed entries in source order', () => {
  const ids = ['guest:blueberry-hedgehog', 'guest:unreviewed-z', 'guest:scarred-bear', 'guest:unreviewed-a', 'guest:badger', 'guest:hedgehog']
  const entries = ids.map(id => ({ ...guest, id }))
  const ordered = orderByCatalog(entries, 'customers')
  assert.deepEqual(ordered.map(x => x.id), [
    'guest:badger', 'guest:scarred-bear', 'guest:hedgehog', 'guest:blueberry-hedgehog', 'guest:unreviewed-z', 'guest:unreviewed-a',
  ])
  assert.deepEqual(entries.map(x => x.id), ids)
  assert.deepEqual(orderByCatalog(entries, 'recipes'), entries)
})

test('collection controls treat legacy statuses as not owned', () => {
  assert.deepEqual(Object.values(collectionStatuses), ['已获得', '未获得'])
  assert.equal(collectionStatus('owned'), 'owned')
  for (const legacy of ['missing', 'unlocked', 'checking', undefined] as const) {
    assert.equal(collectionStatus(legacy), 'missing')
  }
})

test('public defaults seed the browser once and respect earlier collection choices', () => {
  const defaults = { revision: 1, ownedIds: [guest.id, recipe.id, 'guest:retired'] }
  const fresh = loadLocalCollection(null, index, defaults)
  assert.equal(fresh.initializedDefaults, true)
  assert.equal(fresh.player.records[guest.id].status, 'owned')
  assert.equal(fresh.player.records[guest.id].obtainedAt, undefined)
  assert.equal(fresh.player.records['guest:retired'], undefined)

  const existing = blank()
  record(existing, [guest.id], 'missing', true)
  record(existing, [letter.id], 'owned')
  existing.resources.stars = 800
  const migrated = loadLocalCollection(JSON.stringify(existing), index, defaults)
  assert.equal(migrated.initializedDefaults, true)
  assert.deepEqual(migrated.player.records[guest.id], existing.records[guest.id])
  assert.deepEqual(migrated.player.records[letter.id], existing.records[letter.id])
  assert.equal(migrated.player.records[recipe.id].status, 'owned')
  assert.equal(migrated.player.resources.stars, 800)

  const cleared = loadLocalCollection(JSON.stringify({ ...blank(), defaultCollectionRevision: 1 }), index, defaults)
  assert.equal(cleared.initializedDefaults, false)
  assert.deepEqual(cleared.player.records, {})
})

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
  player.resources.bells = 4200
  player.resources.likes = 80
  player.resources.diamonds = 5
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

test('a personal name list matches within its group and leaves collisions for review', () => {
  const traditional: Entry = { ...guest, zhHant: '甲客繁體' }
  const collision: Entry = { ...guest, id: 'guest:other', zh: '甲客' }
  const playerData = { schemaVersion: 1, format: 'animal-restaurant-personal-collection-by-name',
    scope: 'personal-owned-only', collection: { customers: { ordinary: ['甲客繁體', '甲客', '未收录'] }, letters: { uncategorized: ['甲信'] } } }
  const { preview, rows } = reviewOwnedList(playerData, [traditional, collision, letter])
  assert.deepEqual(rows.map(row => row.status), ['matched', 'ambiguous', 'unmatched', 'matched'])
  assert.deepEqual(Object.keys(preview.records), [guest.id, letter.id])
  assert.equal(preview.full, false)
  assert.deepEqual(previewJson(JSON.stringify(playerData), index).unmatched, ['甲客繁體', '未收录'])
})

import { flowerReadiness, flowerPlan, sharedGuestGroups, sharedGuestOptions, guestBudget, guestPlan, preparation, inferredCollection, reviewPriorities, seriesScores } from '../src/smart.ts'
import { guestGrid, guestPosition, recordedSlots } from '../src/catalog.ts'

test('guest positions are stable across collection changes and renames', () => {
  const bunny = { ...guest, id: 'guest:white-bunny' }
  assert.equal(guestPosition(bunny), '补录第 1 页 · 1 行 1 列')
  assert.equal(guestPosition(guest), '格位待核对')
})

test('shared prerequisites count each unowned guest once without assuming complete rules', () => {
  const player = blank()
  const second = { ...guest, id: 'guest:two', partial: true, conditions: [...guest.conditions!, ...guest.conditions!] }
  const entries = [recipe, guest, second]
  assert.equal(guestPlan(entries, player).items[0].guests.length, 2)
  record(player, [guest.id], undefined, true)
  assert.deepEqual(guestPlan(entries, player, true).items[0].guests, [guest])
  record(player, [guest.id], 'owned')
  assert.deepEqual(guestPlan(entries, player).items[0].guests, [second])
  record(player, [recipe.id], 'owned')
  assert.equal(guestPlan(entries, player).items.length, 0)
  player.resources.stars = 30
  assert.equal(analyze(second, player).level, 'unknown')
  assert.equal(analyze({ ...letter, price: { currency: '鱼干', amount: 1 } }, player).level, 'unknown')
})

test('guest grid preserves unknown slots without assigning unplaced English entries', () => {
  const first = { ...guest, id: 'guest:white-bunny', en: 'White Bunny' }
  const grid = guestGrid([guest, first])
  assert.equal(title(first), '甲客')
  assert.equal(grid[0], first)
  assert.equal(grid[1], null)
  assert.equal(grid[recordedSlots], guest)
  assert.equal(grid.length, recordedSlots + 1)
  assert.equal(inCatalogTab(letter, catalogTab('letters', 'unclassified')!), true)
})

test('inference only proposes reviewed direct prerequisites without personal records', () => {
  const player = blank()
  const first = { ...guest, inferenceIds: [recipe.id, recipe.id, letter.id] }
  const second = { ...first, id: 'guest:second' }
  const entries = [first, second, recipe, letter]
  assert.deepEqual(inferredCollection(entries, player), [])
  record(player, [first.id, second.id], 'owned')
  assert.deepEqual(inferredCollection(entries, player), [{ entry: recipe, guests: [first, second] }])
  assert.equal(player.records[recipe.id], undefined)
  record(player, [recipe.id], 'missing')
  assert.deepEqual(inferredCollection(entries, player), [])
  record(player, [recipe.id], 'owned')
  assert.deepEqual(inferredCollection(entries, player), [])
})

test('legacy facility records merge by timestamp and count once for series priority', () => {
  const old = 'facility:cn-sweet-love'
  const id = 'facility:sweet-love'
  const facility: Entry = { ...base, kind: 'facility', id, series: '测试系列' }
  const catalog = new Map([[id, facility]])
  const player = blank()
  record(player, [id], 'missing')
  record(player, [old], 'owned', true)
  player.records[id].changedAt = '2020-01-01T00:00:00.000Z'
  const preview = previewJson(JSON.stringify(player), catalog)
  assert.deepEqual(preview.unknownIds, [])
  assert.equal(preview.duplicates, 1)
  assert.deepEqual(preview.records, { [id]: player.records[old] })
  const entries = [facility, { ...facility, id: 'facility:second' }]
  assert.equal(seriesScores(entries, { ...player, records: preview.records }).get('测试系列'), 1)
  player.records[old].changedAt = player.records[id].changedAt
  assert.deepEqual(previewJson(JSON.stringify(player), catalog).records, { [id]: player.records[id] })
})

test('store shortfalls use the correct currency without blocking alternate routes', () => {
  const item: Entry = { ...base, id: 'costume:test', kind: 'costume', channels: ['招牌商店', '扭蛋机'],
    price: { amount: 70, currency: '钻石' }, details: { 好评要求: 200 }, partial: true }
  const player = blank()
  assert.equal(storeProgress(item, player)?.rank, 1)
  Object.assign(player.resources, { likes: 180, bells: 1000, diamonds: 0 })
  assert.equal(storeProgress(item, player)?.text, '好评还差 20 · 钻石还差 70')
  assert.equal(analyze(item, player).missing, 0)
  Object.assign(player.resources, { likes: 200, diamonds: 70 })
  assert.equal(storeProgress(item, player)?.rank, 0)
  assert.equal(storeProgress({ ...item, channels: ['扭蛋机'] }, player), undefined)
})

test('guest plans count only guests in the selected channel without imposing a season lock', () => {
  const spring = { ...guest, season: '春' as const, channels: ['季节花朵', '春季花朵'] }
  const terrace = { ...guest, id: 'guest:party', channels: ['露台聚会'] }
  const player = blank()
  player.resources.season = '冬'
  const entries = [spring, terrace, recipe]
  const plan = guestPlan(entries, player, false, '春季花朵')
  assert.equal(plan.total, 1)
  assert.deepEqual(plan.items[0].guests, [spring])
  assert.equal(guestPlan(entries, player).total, 2)
  record(player, [spring.id], 'owned')
  assert.equal(guestPlan(entries, player, false, '季节花朵').total, 0)
})

test('last known prerequisite excludes pending, unavailable and already owned requirements', () => {
  const player = blank()
  const partial = { ...guest, partial: true }
  const items = () => guestPlan([partial, recipe], player).items
  assert.equal(items()[0].last.length, 0)
  player.resources.stars = 20
  assert.deepEqual(items()[0].last, [partial])
  assert.equal(analyze(partial, player).level, 'unknown')
  record(player, [recipe.id], 'checking')
  assert.equal(items().length, 0)
  record(player, [recipe.id], 'owned')
  assert.equal(items().length, 0)
})

test('old screenshot sheep moves once, without merging two distinct records or changing new backups', async () => {
  const regular = 'guest:sheep'
  const seasonal = 'guest:sheepie'
  const sheepIndex = new Map([[regular, { ...guest, id: regular, zhHans: '绵羊' }],
    [seasonal, { ...guest, id: seasonal, zhHans: '咩咩' }]])
  const player = blank()
  record(player, [seasonal], 'owned', true)
  const legacy = { ...player, guestMappingRevision: undefined, defaultCollectionRevision: 1 }
  const defaults = { revision: 1, ownedIds: [regular] }
  const migrated = loadLocalCollection(JSON.stringify(legacy), sheepIndex, defaults).player
  assert.deepEqual(migrated.records, { [regular]: player.records[seasonal] })
  assert.deepEqual(previewJson(JSON.stringify(player), sheepIndex).records, player.records)
  const excel = await readExcel(await exportExcel(player, sheepIndex), sheepIndex)
  assert.deepEqual(excel.records, player.records)
  record(player, [regular], 'missing')
  assert.deepEqual(previewJson(JSON.stringify(legacy), sheepIndex).records, player.records)
})

test('review prioritizes shared requirements and respects both player decisions', () => {
  const owned = { ...guest, id: 'guest:owned', inferenceIds: [letter.id, recipe.id],
    conditions: [...guest.conditions!, { type: 'entry' as const, id: letter.id }] }
  const player = blank()
  const entries = [owned, guest, recipe, letter]
  record(player, [owned.id], 'owned')
  record(player, [guest.id], 'missing', true)
  const rows = reviewPriorities(entries, player)
  assert.deepEqual(rows.map(x => [x.entry.id, x.goals, x.neededBy.length]), [[recipe.id, 1, 1], [letter.id, 0, 0]])
  record(player, [recipe.id], 'missing')
  assert.equal(reviewPriorities(entries, player).length, 1)
  assert.equal(guestPlan(entries, player).items[0].entry.id, recipe.id)
  record(player, [recipe.id], 'owned')
  assert.equal(guestPlan(entries, player).items.length, 0)
})

test('remaining prerequisites stop at owned items and deduplicate shared steps', () => {
  const player = blank()
  const target = { ...guest, conditions: [...guest.conditions!, ...guest.conditions!] }
  assert.deepEqual(preparation(target, index, player).steps, [letter, recipe])
  record(player, [recipe.id], 'owned')
  assert.deepEqual(preparation(target, index, player).steps, [])
  assert.deepEqual(route(target, index, player), [target])
  assert.deepEqual(route(target, index), [letter, recipe, target])
  const cycle: Entry = { ...letter, conditions: [{ type: 'entry', id: guest.id }] }
  assert.deepEqual(preparation(target, new Map(index).set(letter.id, cycle), blank()).steps, [cycle, recipe])
})

test('takeout likes and stars distinguish unknown totals, shortfalls and met requirements', () => {
  const player = blank()
  const item: Entry = { ...recipe, partial: true, conditions: [{ type: 'likes', min: 80 }, { type: 'stars', min: 20 }] }
  assert.deepEqual(analyze(item, player).checks.map(x => x.result), ['unknown', 'unknown'])
  player.resources.likes = 75
  player.resources.stars = 20
  const missing = preparation(item, index, player).requirements
  assert.equal(missing.length, 1)
  assert.match(describe(missing[0].condition, undefined, player), /还差 5/)
  player.resources.likes = 80
  assert.equal(preparation(item, index, player).requirements.length, 0)
  assert.equal(analyze(item, player).level, 'unknown')
})

test('guest budget deduplicates shared direct and indirect purchases and stops at owned prerequisites', () => {
  const player = blank()
  const dish = { ...recipe, price: { currency: '鱼干', amount: 80 } }
  const common = { ...letter, price: { currency: '鱼干', amount: 30 } }
  const other: Entry = { ...guest, id: 'guest:other', partial: true, conditions: [
    { type: 'entry', id: recipe.id }, { type: 'entry', id: letter.id },
  ] }
  const entries = new Map([dish, common, guest, other].map(x => [x.id, x]))
  const budget = () => guestBudget([guest, guest, other], entries, player)
  assert.equal(budget().cod, 110)
  assert.equal(budget().sharedCod, 110)
  assert.equal(budget().incomplete, 1)
  assert.equal(budget().gap, null)
  assert.deepEqual(budget().items[0].guests, [guest, other])
  player.resources.cod = 60
  assert.equal(budget().gap, 50)
  record(player, [recipe.id], 'owned')
  assert.equal(budget().cod, 30)
  assert.equal(budget().gap, 0)
  assert.deepEqual(budget().items[0].guests, [other])
  record(player, [other.id], 'owned')
  assert.equal(budget().items.length, 0)
})

test('guest budget separates unpriced steps and other currencies from fish costs', () => {
  const player = blank()
  const shop = { ...recipe, price: { currency: '铃铛', amount: 25 } }
  const budget = guestBudget([guest], new Map(index).set(recipe.id, shop), player)
  assert.equal(budget.items.length, 2)
  assert.equal(budget.purchases, 0)
  assert.equal(budget.gap, null)
})

test('shared guest options charge only extra steps but check the full budget', () => {
  const player = blank()
  player.resources.cod = 85
  const baseDish = { ...recipe, price: { currency: '鱼干', amount: 80 } }
  const extra: Entry = { ...recipe, id: 'recipe:extra', price: { currency: '鱼干', amount: 15 } }
  const second: Entry = { ...guest, id: 'guest:second', conditions: [...guest.conditions!,
    { type: 'entry', id: extra.id }, { type: 'entry', id: extra.id }] }
  const partial = { ...guest, id: 'guest:partial', partial: true }
  const blocked = { ...second, id: 'guest:retired', retired: true }
  const more: Entry = { ...second, id: 'guest:more', conditions: [{ type: 'entry', id: letter.id }] }
  const candidates = [guest, partial, second, blocked, more]
  const db = new Map([...candidates, baseDish, letter, extra].map(x => [x.id, x]))
  const options = () => sharedGuestOptions(candidates, [guest], db, player)
  assert.deepEqual(options().map(x => x.guest.id), [more.id, second.id, partial.id])
  const row = options()[1]
  assert.deepEqual(row.shared, [letter, baseDish])
  assert.deepEqual(row.extra, [extra])
  assert.equal(row.cod, 15)
  assert.equal(row.gap, 10)
  assert.equal(options()[2].gap, null)
  assert.equal(options()[2].uncertain, true)
  assert.equal(guestBudget([guest, second], db, player).gap, row.gap)
  player.resources.cod = 95
  assert.equal(options()[1].gap, 0)
  record(player, [second.id], 'owned')
  assert.equal(options().some(x => x.guest.id === second.id), false)
  record(player, [baseDish.id], 'owned')
  assert.deepEqual(options(), [])
})

test('shared purchases match by exact IDs regardless of order and cost only once', () => {
  const player = blank()
  const dishes = ['a', 'b', 'c'].map(id => ({ ...recipe, id, conditions: [], price: { currency: '鱼干', amount: 10 } }))
  const candidates: Entry[] = [['a','b'], ['b','a'], ['a','c'], ['a','b'], [], []].map((ids, i) => ({
    ...guest, id: 'guest:' + i, partial: i === 3,
    conditions: [...guest.conditions!, ...ids.map(id => ({ type: 'entry' as const, id }))]
  }))
  const db = new Map([guest, recipe, letter, ...dishes, ...candidates].map(x => [x.id, x]))
  const groups = sharedGuestGroups(sharedGuestOptions(candidates, [guest], db, player))
  assert.equal(groups.length, 1)
  const members = groups[0].map(x => x.guest)
  assert.deepEqual(members, [candidates[0], candidates[1], candidates[3]])
  assert.equal(guestBudget([guest, ...members], db, player).cod - guestBudget([guest], db, player).cod, 20)
})

test('vase plans prioritize stocked types, group reordered flowers and preserve level and quantity', () => {
  const pair = [{ material: 'rose' }, { material: 'sakura' }] as const
  const guests: Entry[] = [[...pair], [...pair].reverse(), [pair[0]], [{ ...pair[0], level: 2 }], [pair[0], pair[0]]]
    .map((items, i) => ({ ...guest, id: 'guest:' + i, conditions: [{ type: 'flowers', items }] }))
  const unknown = flowerPlan([...guests, guest], null)
  assert.equal(unknown.length, 4)
  assert.deepEqual(unknown[0].entries, guests.slice(0, 2))
  assert.equal(unknown[0].status, '库存未核对')
  const plan = flowerPlan(guests, ['rose'])
  assert.deepEqual(plan.map(x => x.status), ['花种齐全', '需核对数量或等级', '需核对数量或等级', '缺少樱花'])
  assert.equal(flowerPlan(guests, [])[0].rank, 2)
})

test('flower readiness distinguishes missing, pending and incomplete guest conditions', () => {
  const player = blank()
  const target: Entry = { ...guest, conditions: [...guest.conditions!, { type: 'flowers', items: [{ material: 'rose' }] }] }
  const state = () => flowerReadiness(target, index, player)
  player.resources.stars = 17
  assert.deepEqual(state().notes, ['还需乙菜', '20 星（还差 3）'])
  record(player, [recipe.id], 'checking')
  assert.equal(state().notes[0], '待核对乙菜')
  record(player, [recipe.id], 'owned')
  player.resources.stars = 20
  assert.equal(state().ready, false)
  player.resources.flowers = ['rose']
  assert.equal(state().ready, true)
  target.partial = true
  assert.deepEqual(state(), { ready: false, notes: ['条件待补'] })
  target.retired = true
  assert.ok(state().notes.includes('当前不可招揽'))
})

test('guest star target takes the highest outstanding gate, including indirect prerequisites', () => {
  const player = blank()
  const gate: Entry = { ...letter, conditions: [{ type: 'stars', min: 10000 }] }
  const db = new Map(index).set(gate.id, gate)
  const budget = () => guestBudget([guest], db, player)
  assert.equal(budget().starGap, null)
  player.resources.stars = 8000
  assert.equal(budget().stars, 10000)
  assert.equal(budget().starGap, 2000)
  assert.deepEqual(budget().starSources, [gate])
  record(player, [recipe.id], 'owned')
  assert.equal(budget().stars, 20)
  assert.equal(budget().starGap, 0)
  assert.deepEqual(budget().starSources, [guest])
})
