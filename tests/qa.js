const { chromium, devices } = require('playwright-core');
const BASE = process.env.BASE || 'http://localhost:8787/';
const results = [];
const check = (name, ok, extra = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const fresh = async (init) => {
    const ctx = await browser.newContext({ ...devices['iPhone 15 Pro'], viewport: { width: 393, height: 852 } });
    if (init) await ctx.addInitScript(init);
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(e.message));
    page.on('dialog', d => d.accept());
    const cdp = await ctx.newCDPSession(page);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const wait = ms => page.waitForTimeout(ms);
    const swipe = async (x1, y, x2, steps = 12, mid) => {
      await touch('touchStart', x1, y);
      for (let i = 1; i <= steps; i++) { await touch('touchMove', x1 + (x2 - x1) * i / steps, y); if (mid && i === steps / 2) await mid(); if (steps > 3) await wait(16); }
      await touch('touchEnd');
      await wait(450);
    };
    const box = sel => page.locator(sel).first().boundingBox();
    await page.goto(BASE);
    await page.waitForSelector('.row');
    return { ctx, page, touch, wait, swipe, box, calls: () => page.evaluate(() => window.__calls) };
  };
  const doneCount = page => page.$eval('.tab[data-id="o5"] .n', e => +e.textContent);

  {
    const { ctx, page, swipe, box } = await fresh();
    const before = await doneCount(page);
    const b = await box('.row:has-text("Продлить страховку")');
    await swipe(b.x + b.width - 40, b.y + b.height / 2, b.x + 40, 12, () => page.evaluate(() => persistRender()));
    check('swipe survives a re-render in the middle of the gesture', (await doneCount(page)) === before + 1);
    const b2 = await box('.row:has-text("Помыть окна")');
    await swipe(b2.x + b2.width - 60, b2.y + b2.height / 2, b2.x + b2.width - 135, 2);
    check('short fast flick marks done', (await doneCount(page)) === before + 2);
    const first = await box('#list .row');
    await swipe(first.x + 60, first.y + first.height / 2, first.x + 260);
    const t = await page.textContent('#toast');
    check('swipe right on first row says it is already on top, keeps undo toast intact', /Отменить/.test(t) || /уже наверху/.test(t), t);
    await ctx.close();
  }

  {
    const { ctx, page, touch, wait, box, calls } = await fresh();
    const b = await box('.row:has-text("Длинное название")');
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    await touch('touchStart', x, y); await wait(480);
    for (let i = 1; i <= 14; i++) { await touch('touchMove', x, y - 40 * i); await wait(20); }
    await touch('touchEnd'); await wait(500);
    const order = await page.$$eval('.group:first-of-type .rtt', r => r.map(e => e.textContent));
    check('tall row can be dragged to the very top', order[0].startsWith('Длинное название'), order.slice(0, 2).join(' | '));
    await ctx.close();
  }

  {
    const { ctx, page, wait, calls } = await fresh();
    await page.tap('.tab.no-status'); await wait(300);
    await page.tap('.row:has-text("Задача из удалённого статуса")'); await wait(400);
    await page.tap('#sheet .qa.primary'); await wait(400);
    await page.tap('#toast button'); await wait(900);
    const last = (await calls()).filter(c => c.q.includes('ProjectV2ItemFieldValue')).at(-1);
    check('undo to "no status" clears the field instead of sending null', last && last.q.includes('clearProjectV2ItemFieldValue') && last.variables.f === 'F', last?.q.slice(0, 50));
    await ctx.close();
  }

  for (const [name, respond] of [
    ['403 rate limit', () => new Response(JSON.stringify({ message: 'You have exceeded a secondary rate limit' }), { status: 403 })],
    ['RATE_LIMITED', () => new Response(JSON.stringify({ errors: [{ type: 'RATE_LIMITED', message: 'API rate limit exceeded' }] }), { status: 200 })],
    ['HTML page', () => new Response('<html>captive portal</html>', { status: 200 })],
  ]) {
    const { ctx, page, wait } = await fresh();
    await page.evaluate(src => {
      const real = window.fetch; let left = 2;
      window.fetch = async (u, o) => (String(u).includes('graphql') && o.body.includes('mutation') && left-- > 0) ? (new Function('return ' + src))()() : real(u, o);
    }, respond.toString());
    await page.tap('.row:has-text("Собрать отчёт")'); await wait(400);
    await page.tap('#sheet .qa:has-text("Pause")'); await wait(1200);
    const q = await page.evaluate(() => queue.length);
    check(`${name}: change stays queued instead of being thrown away`, q === 1, `queue=${q}`);
    await ctx.close();
  }

  {
    const { ctx, page, wait } = await fresh();
    await page.evaluate(() => {
      const real = window.fetch;
      window.fetch = async (u, o) => (String(u).includes('graphql') && o.body.includes('mutation')) ? new Response(JSON.stringify({ message: 'Resource not accessible by personal access token' }), { status: 403, headers: { 'X-OAuth-Scopes': 'repo' } }) : real(u, o);
    });
    await page.tap('.row:has-text("Собрать отчёт")'); await wait(400);
    await page.tap('#sheet .qa:has-text("Pause")'); await wait(1200);
    const st = await page.evaluate(() => ({ q: queue.length, net: netState, badge: document.getElementById('netBadge').textContent }));
    check('403 with missing project scope keeps the change and asks for a new token', st.q === 1 && st.net === 'auth' && /Токен/.test(st.badge), JSON.stringify(st));
    await ctx.close();
  }

  {
    const { ctx, page, wait } = await fresh();
    await page.evaluate(() => {
      const real = window.fetch;
      window.fetch = async (u, o) => (String(u).includes('graphql') && o.body.includes('mutation')) ? new Response(JSON.stringify({ message: 'Resource not accessible by personal access token' }), { status: 403 }) : real(u, o);
    });
    await page.tap('.row:has-text("Собрать отчёт")'); await wait(400);
    await page.tap('#sheet .qa:has-text("Pause")'); await wait(1000);
    await page.evaluate(() => flush()); await wait(1000);
    const st2 = await page.evaluate(() => ({ q: queue.length, net: netState }));
    check('repeated 403 with unknown scopes asks for a new token and keeps the change', st2.q === 1 && st2.net === 'auth', JSON.stringify(st2));
    await ctx.close();
  }

  {
    const { ctx, page, wait, calls } = await fresh();
    await page.evaluate(() => {
      const real = window.fetch; let lose = true;
      window.fetch = async (u, o) => { const r = await real(u, o); if (lose && o.body.includes('createIssue')) { lose = false; throw new TypeError('Load failed'); } return r; };
    });
    await page.tap('#fab'); await wait(300);
    await page.keyboard.type('Без дублей');
    await page.tap('#sheet .add-btn'); await wait(600);
    await page.evaluate(() => closeSheet());
    await page.evaluate(() => window.dispatchEvent(new Event('online'))); await wait(2500);
    const creates = (await calls()).filter(c => c.q.includes('createIssue(') && c.variables.t === 'Без дублей').length;
    const q = await page.evaluate(() => queue.length);
    check('lost create response does not create a duplicate on retry', creates === 1 && q === 0, `creates=${creates} queue=${q}`);
    await ctx.close();
  }

  {
    const { ctx, page } = await fresh(() => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('pb.cache', '{}'); localStorage.setItem('pb.collapsed', '5'); localStorage.setItem('pb.queue', 'null'); } });
    check('corrupted saved state does not brick the app', (await page.$$('.row')).length > 5);
    await page.tap('#settingsBtn'); await page.waitForTimeout(300);
    check('settings open after corrupted state', !!(await page.$('#sheetWrap.open')));
    await ctx.close();
  }

  {
    const { ctx, page, wait, calls } = await fresh();
    await page.tap('.row:has-text("Помыть окна")'); await wait(400);
    await page.fill('#sheet textarea.t-title', '   ');
    await page.fill('#sheet textarea[aria-label="Заметки"]', 'важная заметка');
    await page.evaluate(() => closeSheet()); await wait(800);
    const save = (await calls()).find(c => c.q.includes('updateIssue') && c.variables.b === 'важная заметка');
    check('empty title keeps old title and still saves notes', save && save.variables.t === 'Помыть окна', JSON.stringify(save?.variables));

    await page.tap('.row:has-text("Сравнить тарифы")'); await wait(400);
    await page.fill('#sheet textarea[aria-label="Заметки"]', 'Список:\n- [ ] Купить молоко\n- [x] Уже сделано\n```\n- в коде\n```\n* * *\n2025. Год');
    await page.tap('#sheet .split-btn'); await wait(1200);
    const subs = (await calls()).filter(c => c.q.includes('createIssue(') && !c.q.includes('projectV2Ids')).map(c => c.variables.t);
    check('split takes only real open bullets', subs.join('|') === 'Купить молоко', subs.join('|'));
    const left = await page.inputValue('#sheet textarea[aria-label="Заметки"]');
    check('split leaves done items, code and other text in notes', left.includes('- [x] Уже сделано') && left.includes('- в коде') && left.includes('* * *') && left.includes('2025. Год'), JSON.stringify(left));
    await page.evaluate(() => closeSheet()); await wait(400);
    await ctx.close();
  }

  {
    const { ctx, page, wait } = await fresh();
    await page.evaluate(() => localStorage.setItem('mock.offline', '1'));
    await page.tap('#fab'); await wait(300);
    await page.keyboard.type('Новая родительская');
    await page.tap('#sheet .add-btn'); await wait(300);
    await page.evaluate(() => closeSheet()); await wait(500);
    await page.tap('.row:has-text("Новая родительская")'); await wait(400);
    await page.tap('#sheet .sub-open'); await wait(200);
    await page.keyboard.type('Подзадача офлайн');
    await page.keyboard.press('Enter'); await wait(300);
    check('subtask of a not-yet-saved task shows in its card', (await page.$$eval('#sheet .sub-row', r => r.map(x => x.textContent))).includes('Подзадача офлайн'));
    await page.evaluate(() => closeSheet()); await wait(400);
    await page.tap('#settingsBtn'); await wait(300);
    await page.tap('#sheet .list-row:has-text("Проекты")'); await wait(300);
    check('settings → projects has a back button', !!(await page.$('#sheet .back-btn')));
    await page.tap('#sheet .back-btn'); await wait(300);
    check('back returns to settings', (await page.textContent('#sheet h2')) === 'Настройки');
    await page.tap('#sheet .list-row:has-text("Проекты")'); await wait(300);
    await page.tap('#sheet .list-row:has-text("Дом")'); await wait(300);
    const toasts = [];
    await page.exposeFunction('__toast', t => toasts.push(t));
    await page.evaluate(() => new MutationObserver(() => window.__toast(document.getElementById('toast').textContent)).observe(document.getElementById('toast'), { childList: true, subtree: true }));
    await page.tap('#sheet .delete'); await wait(1500);
    check('failed project delete never claims success', !toasts.some(t => /удалён/.test(t)), toasts.join(' / '));
    await ctx.close();
  }

  {
    const { ctx, page, wait } = await fresh();
    await page.tap('#settingsBtn'); await wait(300);
    await page.tap('#sheet .list-row:has-text("Статусы")'); await wait(300);
    const names = await page.$$('#sheet .st-name');
    await names[1].fill('');
    await page.tap('#sheet .btn.primary.wide'); await wait(400);
    check('statuses: empty name is rejected and editor stays open', (await page.textContent('#sheet h2')) === 'Статусы' && /название/.test(await page.textContent('#toast')));
    await names[1].fill('ToDo');
    await page.tap('#sheet .btn.primary.wide'); await wait(400);
    check('statuses: duplicate names are rejected', /повторяться/.test(await page.textContent('#toast')));
    await page.evaluate(() => { window.confirm = () => false; closeSheet(); }); await wait(400);

    await page.tap('#fab'); await wait(300);
    await page.tap('#sheet label.toggle:has-text("Закрыть после")');
    await page.keyboard.type('Двойной тап');
    const add = await page.locator('#sheet .add-btn').boundingBox();
    await page.touchscreen.tap(add.x + add.width / 2, add.y + add.height / 2);
    await wait(80);
    await page.touchscreen.tap(add.x + add.width / 2, add.y + add.height / 2);
    await wait(500);
    check('double tap on «Добавить» does not open a task card underneath', !(await page.$('#sheetWrap.open')));
    await wait(400);

    await page.tap('#fab'); await wait(300);
    await page.keyboard.type('Черновик');
    await page.evaluate(() => closeSheet()); await wait(400);
    await page.tap('#fab'); await wait(300);
    check('new task draft survives closing the sheet', (await page.inputValue('#sheet .new-title')) === 'Черновик');
    await page.evaluate(() => closeSheet()); await wait(400);

    await page.tap('.tab[data-id="o5"]'); await wait(300);
    await page.tap('#fab'); await wait(300);
    await page.fill('#sheet .new-title', 'Сразу готово');
    await page.tap('#sheet .add-btn'); await wait(1500);
    check('task created in Done gets its issue closed', (await page.evaluate(() => window.__calls)).some(c => c.q.includes('closeIssue') && c.variables.r === 'COMPLETED'));
    await page.evaluate(() => closeSheet()); await wait(400);
    await ctx.close();
  }

  {
    const { ctx, page, wait, calls } = await fresh();
    await page.evaluate(() => localStorage.setItem('mock.lateItem', '1'));
    const toasts = [];
    await page.exposeFunction('__toast', t => toasts.push(t));
    await page.evaluate(() => new MutationObserver(() => window.__toast(document.getElementById('toast').textContent)).observe(document.getElementById('toast'), { childList: true, subtree: true }));
    await page.tap('#fab'); await wait(300);
    await page.fill('#sheet .new-title', 'Поздно на доске');
    await page.tap('#sheet .add-btn'); await wait(4000);
    const place = (await calls()).find(c => !c.q.startsWith('FAILED') && c.q.includes('s:updateProjectV2ItemFieldValue'));
    check('create survives GitHub adding the issue to the board late', !!place && !!place.variables.i && place.variables.setStatus, toasts.join(' / '));
    check('no "not created" toast when the issue exists', !toasts.some(t => /не создалась/.test(t)), toasts.join(' / '));
    check('late-board task stays in the list', await page.locator('.row:has-text("Поздно на доске")').count() === 1);
    await page.evaluate(() => { localStorage.removeItem('mock.lateItem'); closeSheet(); }); await wait(400);
    await ctx.close();
  }

  check('no page errors', errors.length === 0, errors.join('; '));
  console.log(results.join('\n'));
  await browser.close();
  process.exit(results.some(r => r.startsWith('FAIL')) ? 1 : 0);
})().catch(e => { console.log(results.join('\n')); console.error(e); process.exit(1); });
