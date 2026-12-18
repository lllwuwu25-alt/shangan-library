import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'
import { PDFDocument } from 'pdf-lib'

const base = process.env.PREVIEW_URL || 'http://127.0.0.1:5180'
const output = '.codex-tmp/workspace'
await mkdir(output, { recursive: true })
const pdf = await PDFDocument.create()
for (const text of ['Intro', 'Second: Newton', 'Third: energy']) pdf.addPage().drawText(text, { x: 40, y: 740 })
const dataUrl = await pdf.saveAsBase64({ dataUri: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  for (const width of [1440, 360]) {
    const page = await browser.newPage({ viewport: { width, height: 850 }, reducedMotion: 'reduce', timezoneId: 'Asia/Shanghai' })
    const errors = []
    const sent = []
    await page.route('https://workspace.example.test/**', async route => {
      const body = route.request().postDataJSON()
      const input = JSON.parse(body.messages.at(-1).content)
      sent.push(input)
      const content = input.snippets ? '{"answer":"在第二页。","sources":[1]}' : '作答与单位相符。'
      await route.fulfill({ json: { choices: [{ message: { content } }] } })
    })
    page.setDefaultTimeout(30000)
    page.on('pageerror', e => { errors.push(e.message); console.error(e.message) })
    await page.clock.install({ time: new Date('2026-12-17T10:00:00+08:00') })
    await page.addInitScript(({ dataUrl, width }) => {
      if (localStorage.getItem('shangan-library-data-v1')) return
      localStorage.setItem('shangan-library-ai-settings', JSON.stringify({ enabled: true, model: 'test', baseUrl: 'https://workspace.example.test/v1' }))
      localStorage.setItem('shangan-library-data-v1', JSON.stringify({
        tasks: [{ id: 'work', title: '复习力学', status: 'todo', date: '2026-12-17', day: '周四', slot: '上午', minutes: 1, subject: '物理' }],
        resources: [{ id: 'book', title: '物理课本', category: '物理', description: '', addedAt: '2026-12-16',
          attachments: [{ id: 'pdf', type: 'application/pdf', size: 1500, name: 'physics.pdf', dataUrl }] }],
        settings: { theme: width < 500 ? 'dark' : 'light', subjects: ['物理'] },
        mistakes: [], pomodoroSessions: [], weeklyPlan: [],
      }))
    }, { dataUrl, width })
    const btn = name => page.getByRole('button', { name, exact: typeof name === 'string' })
    const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('shangan-library-data-v1')))
    const shot = async name => {
      await page.screenshot({ path: output + '/' + name + '-' + width + '.png' })
      assert.ok(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('dialog[open] .app-modal__body')].every(n => n.scrollWidth <= n.clientWidth + 1)), name + ' overflow')
    }
    await page.goto(base + '/dashboard')
    await btn('任务详情').click()
    await page.getByLabel('学习笔记').fill('复习第二章')
    await btn('关联资料').click()
    const select = page.getByLabel('选择资料')
    const value = await select.locator('option').filter({ hasText: '物理课本' }).getAttribute('value')
    await select.selectOption(value)
    await page.getByLabel('PDF 页码').fill('2')
    await btn('确认关联').click()
    await btn('记错题').click()
    assert.equal(await page.getByLabel('科目（必填）').inputValue(), '物理')
    await page.getByLabel('题目（必填）').fill('力的单位？')
    await page.getByLabel('正确答案 / 思路').fill('牛顿')
    await btn('保存错题').click()
    await page.getByText('相关错题 · 1').waitFor()
    await shot('task')
    await btn(/物理课本 · 第 2 页/).click()
    const canvas = page.locator('canvas[aria-label="PDF 第 2 页"][aria-busy=false]')
    await canvas.waitFor().catch(async error => {
      await shot('reader-failed')
      console.log(await page.locator('dialog[open]').last().innerText())
      throw error
    })
    assert.ok(await canvas.evaluate(c => {
      const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
      return data.some((value, i) => i % 4 === 0 && value < 150)
    }), 'Second page should have text on its canvas')
    const number = page.getByLabel('页码', { exact: true })
    assert.equal(await number.inputValue(), '2')
    await btn('添加书签').click()
    await shot('reader')
    await btn('下一页').click()
    await page.waitForFunction(() => document.querySelector('[aria-label="页码"]')?.value === '3')
    await btn('关闭预览').click()
    const progress = Object.values((await stored()).reading)[0]
    assert.equal(progress.page, 3)
    assert.deepEqual(progress.bookmarks, [2])
    await btn('开始专注').click()
    await btn('暂停').waitFor()
    await btn(width > 1000 ? '首页总览' : '首页').click()
    await btn('到期复习 1 题').click()
    assert.equal(await page.getByText('牛顿').count(), 0)
    await page.getByLabel('我的作答').fill('N')
    await btn('显示答案').click()
    await page.getByText('牛顿').waitFor()
    await btn('AI 错因分析').click()
    assert.equal(sent.length, 0)
    await btn('确认发送并分析').click()
    await page.getByText('作答与单位相符。').waitFor()
    assert.deepEqual(sent[0], { question: '力的单位？', answer: '牛顿', attempt: 'N' })
    await shot('review')
    await btn(/模糊/).click()
    await page.clock.fastForward(65000)
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('shangan-library-data-v1')).pomodoroSessions.length === 1)
    await page.reload()
    await btn('到期复习 0 题').waitFor()
    await btn('任务详情').click()
    assert.equal(await page.getByLabel('学习笔记').inputValue(), '复习第二章')
    await page.getByText(/已专注 1 分钟/).waitFor()
    const data = await stored()
    assert.equal(data.mistakes[0].taskId, 'work')
    assert.equal(data.mistakes[0].nextReviewDate, '2026-12-20')
    assert.equal(data.mistakes[0].reviews[0].attempt, 'N')
    assert.equal(data.pomodoroSessions[0].taskId, 'work')
    assert.equal(data.tasks[0].status, 'todo')
    await btn('关联资料').click()
    await select.selectOption(value)
    await btn('确认关联').click()
    await btn('物理课本').click()
    await btn('添加书签').waitFor()
    assert.equal(await number.inputValue(), '3')
    await page.getByLabel('书签列表').click()
    await btn('第 2 页').click()
    await btn('移除书签').waitFor()
    await btn('关闭预览').click()
    await btn('关闭').click()
    if (width === 1440) {
      await page.goto(base + '/settings')
      const download = page.waitForEvent('download')
      await btn('立即备份').click()
      const saved = await (await download).path()
      const restored = await browser.newPage()
      await restored.goto(base + '/settings')
      await restored.locator('input[type=file]').setInputFiles(saved)
      await restored.getByText(/恢复成功，学习数据/).waitFor()
      await restored.reload()
      const copy = await restored.evaluate(() => JSON.parse(localStorage.getItem('shangan-library-data-v1')))
      assert.deepEqual(copy.tasks, (await stored()).tasks)
      assert.deepEqual(copy.reading, (await stored()).reading)
      assert.deepEqual(copy.mistakes, data.mistakes)
      assert.deepEqual(copy.pomodoroSessions, data.pomodoroSessions)
      await restored.close()
    }
    await page.goto(base + '/resources')
    await btn('全文搜索').click()
    await page.getByLabel('正文关键词').fill('Newton')
    await btn('搜索').click()
    await page.getByText('基于结果提问 · AI').click()
    await page.getByLabel('问题', { exact: true }).fill('Newton 在哪一页？')
    assert.equal(await btn('发送并提问').isDisabled(), true)
    assert.equal(sent.length, 1)
    await page.getByLabel(/同意本次/).check()
    await btn('发送并提问').click()
    await page.getByText('在第二页。').waitFor()
    assert.deepEqual(sent[1].snippets, [{ id: 1, text: 'Second: Newton' }])
    await shot('sources')
    await page.locator('details').getByRole('button', { name: /physics.pdf · 第 2 页/ }).click()
    await btn('移除书签').waitFor()
    assert.equal(await number.inputValue(), '2')
    await page.getByRole('dialog', { name: 'physics.pdf' }).getByRole('button', { name: '关联任务' }).click()
    await btn(/复习力学/).click()
    await page.getByLabel('学习笔记').waitFor()
    assert.deepEqual(errors, [])
    await page.close()
    console.log('workspace ok:', width)
  }
} finally { await browser.close() }
