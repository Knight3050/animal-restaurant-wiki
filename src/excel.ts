import type { Entry, Player } from './model.ts'
import { kinds, statuses, title } from './model.ts'
import { previewJson } from './collection.ts'

export async function exportExcel(player: Player, index: ReadonlyMap<string, Entry>) {
  const { default: Excel } = await import('exceljs')
  const book = new Excel.Workbook()
  const sheet = book.addWorksheet('收集记录')
  sheet.columns = [
    { header: '稳定 ID', width: 36 }, { header: '名称', width: 30 }, { header: '分类', width: 18 },
    { header: '状态', width: 14 }, { header: '目标', width: 10 }, { header: '修改时间 (ISO)', width: 30 },
    { header: '获得时间 (ISO)', width: 30 },
  ]
  sheet.views = [{ state: 'frozen', ySplit: 1 }]
  for (const [id, item] of Object.entries(player.records)) {
    const entry = index.get(id)
    sheet.addRow([id, entry ? title(entry) : '', entry ? kinds[entry.kind] : '', statuses[item.status], item.goal ? '是' : '否', item.changedAt, item.obtainedAt ?? ''])
  }
  book.addWorksheet('备份设置').addRow([1, JSON.stringify(player.resources), player.guestMappingRevision])
  return await book.xlsx.writeBuffer() as ArrayBuffer
}

export async function readExcel(file: ArrayBuffer, index: ReadonlyMap<string, Entry>) {
  const { default: Excel } = await import('exceljs')
  const book = new Excel.Workbook()
  await book.xlsx.load(file)
  const sheet = book.getWorksheet('收集记录')
  const settings = book.getWorksheet('备份设置')?.getRow(1)
  if (!sheet || !settings || settings.getCell(1).value !== 1) throw new Error('请选择本站导出的 .xlsx 工作簿。')
  const statusByLabel = new Map(Object.entries(statuses).map(([status, label]) => [label as string, status]))
  const records = Object.create(null)
  let duplicates = 0
  sheet.eachRow((row, i) => {
    if (i === 1) return
    const cells = [1, 4, 5, 6, 7].map(column => row.getCell(column).value ?? '')
    if (!cells.every(value => typeof value === 'string')) throw new Error(`第 ${i} 行请使用文本格式。`)
    const [id, label, goal, changedAt, obtainedAt] = cells as string[]
    if (!['是', '否'].includes(goal)) throw new Error(`第 ${i} 行目标必须为“是”或“否”。`)
    if (records[id]) duplicates++
    const status = statusByLabel.get(label)
    if (!status) throw new Error(`第 ${i} 行状态无法识别。`)
    if (!records[id] || Date.parse(changedAt) >= Date.parse(records[id].changedAt)) {
      records[id] = { status, goal: goal === '是', changedAt, ...(obtainedAt && { obtainedAt }) }
    }
  })
  const preview = previewJson(JSON.stringify({ schema: 1, guestMappingRevision: settings.getCell(3).value ?? undefined, records, resources: JSON.parse(settings.getCell(2).text) }), index)
  preview.duplicates += duplicates
  return preview
}
