const assert = require('node:assert/strict')
const fs = require('node:fs')
const reg = fs.readFileSync(__dirname + '/src/common/registry.js', 'utf8')
const tools = JSON.parse('[]')
const categoryMap = {info:'资讯与查询',utility:'实用与系统',schedule:'日程与记录',fun:'趣味与媒体'}
const rows = [...reg.matchAll(/\{id: "?([^",]+)"?, category: "([^"]+)", name: "([^"]+)", desc: "([^"]+)", icon: "([^"]+)", page: "([^"]+)"/g)]
assert.ok(rows.length >= 50, 'registry tool count')
const T = rows.map(m => ({id:m[1],category:m[2],name:m[3],desc:m[4],icon:m[5],page:m[6]}))
const ux = fs.readFileSync(__dirname + '/src/pages/search/search.ux', 'utf8')
const code = ux.match(/<script>([\s\S]*?)<\/script>/)[1].replace(/^import .*$/gm, '').replace('export default', 'return')
const calls=[]
const page = new Function('TOOLS','CATEGORIES','router','vibrateShort','recordRecentCached','getSettingsImmediate',code)(T,Object.entries(categoryMap).map(([id,name])=>({id,name,shortName:name})),{push:x=>calls.push(x)},()=>{},()=>{},()=>({settings:{}}))
Object.assign(page,page.private,{hidden:[]})
page.onInit();assert.equal(page.results.length,T.length)
page.query='咖啡因';page.refresh();assert.ok(page.results.some(x=>x.id==='caffeine'))
page.query='地图';page.categoryId='fun';page.refresh();assert.equal(page.results.length,0)
page.categoryId='';page.hidden=['map'];page.refresh();assert.equal(page.results.some(x=>x.id==='map'),false)
page.query='';page.refresh();page.openTool(T.find(x=>x.id==='notes'));assert.equal(calls[0].uri,'/pages/notes')
console.log(`搜索检查通过：${T.length} 个工具、关键词、分类与隐藏筛选、页面跳转`)
