const API = 'https://api.github.com/graphql';
const TOKEN_URL = 'https://github.com/settings/tokens/new?scopes=repo,project&description=Board%20PWA';
const LS = { token: 'pb.token', project: 'pb.project', cache: 'pb.cache', tab: 'pb.tab', collapsed: 'pb.collapsed', lastAdd: 'pb.lastAdd', coachSeen: 'pb.coachSeen', queue: 'pb.queue', grouped: 'pb.grouped', closeAfterAdd: 'pb.closeAfterAdd', view: 'pb.view', epicTab: 'pb.epicTab', epicViewSeen: 'pb.epicViewSeen' };
const OPTION_COLORS = { GRAY: '#8b949e', BLUE: '#2f81f7', GREEN: '#2ea043', YELLOW: '#d29922', ORANGE: '#db6d28', RED: '#f85149', PINK: '#db61a2', PURPLE: '#a371f7' };
const NO_EPIC = 'none';
const NO_STATUS = '__none';
const COLOR_ORDER = Object.keys(OPTION_COLORS);
const SWIPE_TRIGGER = 88;
const PULL_TRIGGER = 70;
const LONG_PRESS_MS = 380;
const EDGE = 10;
const FLICK_MIN_PX = 40;
const FLICK_SPEED = 0.5;
const AUTOSCROLL_SPEED = 0.6;
const TAB_SWIPE = 60;
const RETRY_MS = 15000;
const REQUEST_TIMEOUT_MS = 20000;
const MAX_TRANSIENT_MS = 60 * 60e3;
const FORBIDDEN_LIMIT = 2;
const ALLOWED_SCOPES = ['repo', 'project'];

const store = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const validData = d => isObj(d) && Array.isArray(d.items) && Array.isArray(d.statuses) && Array.isArray(d.epics) && d.items.every(isObj);
const validQueue = q => Array.isArray(q) && q.every(op => isObj(op) && typeof op.type === 'string');
const asString = v => (typeof v === 'string' ? v : null);

let token = asString(store.get(LS.token));
let project = isObj(store.get(LS.project)) && typeof store.get(LS.project).id === 'string' ? store.get(LS.project) : null;
let data = validData(store.get(LS.cache)) ? store.get(LS.cache) : null;
let tab = asString(store.get(LS.tab));
let collapsed = new Set(Array.isArray(store.get(LS.collapsed)) ? store.get(LS.collapsed) : []);
let grouped = store.get(LS.grouped, true) !== false;
let view = store.get(LS.view) === 'epic' ? 'epic' : 'status';
let epicTab = asString(store.get(LS.epicTab));
let drag = null;
let queue = validQueue(store.get(LS.queue)) ? store.get(LS.queue) : [];
let generation = 0;
let loadRetryTimer = null;
let flushing = null;
let doneWhileLoading = [];
let netState = 'ok';
let retryTimer = null;
let tokenScopes = null;
let tabSwipeAt = 0;
let loading = false;
let lastLoad = 0;
let renderedTab = null;
let sheetOnClose = null;
let newTaskDraft = null;
let sheetClosedAt = 0;
const TAP_THROUGH_MS = 350;
let touchingRow = false;
let renderPending = false;

const $ = (s, r = document) => r.querySelector(s);

const ICONS = {
  search: ['<circle cx="11" cy="11" r="7"/>', '<path d="m20 20-3.5-3.5"/>'],
  view: ['<path d="M3 6h18M7 12h10M10 18h4"/>'],
  settings: ['<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/>', '<circle cx="12" cy="12" r="3"/>'],
  plus: ['<path d="M12 5v14M5 12h14"/>'],
  chevron: ['<path d="m9 18 6-6-6-6"/>'],
  more: ['<circle cx="5" cy="12" r="1.2"/>', '<circle cx="12" cy="12" r="1.2"/>', '<circle cx="19" cy="12" r="1.2"/>'],
  top: ['<path d="M5 4h14M18 14l-6-6-6 6M12 8v12"/>'],
  up: ['<path d="m5 12 7-7 7 7M12 19V5"/>'],
  down: ['<path d="M12 5v14M19 12l-7 7-7-7"/>'],
  external: ['<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>'],
  check: ['<path d="M20 6 9 17l-5-5"/>'],
  undo: ['<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/>', '<path d="M3 3v5h5"/>'],
  x: ['<path d="M18 6 6 18M6 6l12 12"/>'],
  pause: ['<path d="M9 5v14M15 5v14"/>'],
  inbox: ['<path d="M22 12h-6l-2 3h-4l-2-3H2"/>', '<path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>'],
  trash: ['<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>'],
  sub: ['<path d="m15 10 5 5-5 5"/>', '<path d="M4 4v7a4 4 0 0 0 4 4h12"/>'],
  split: ['<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>'],
  link: ['<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>', '<path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>'],
};

function icon(name, size = 20) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [k, v] of Object.entries({ width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'ico' })) svg.setAttribute(k, v);
  svg.innerHTML = ICONS[name].join('');
  return svg;
}

const epicColor = id => {
  const e = data.epics.find(x => x.id === id);
  return e ? OPTION_COLORS[e.color] || OPTION_COLORS.GRAY : 'var(--muted)';
};
const swatch = id => h('span', { class: 'swatch', style: `--c:${epicColor(id)}`, 'aria-hidden': 'true' });
const root = document.documentElement;

function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
}

const fail = (message, kind) => Object.assign(new Error(message), { kind });
const retryable = e => e.kind === 'network' || e.kind === 'transient';

async function gql(query, variables = {}, { optionalFields = [] } = {}) {
  let r;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), REQUEST_TIMEOUT_MS);
  try {
    r = await fetch(API, {
      method: 'POST',
      headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }),
      signal: abort.signal,
    });
  } catch { clearTimeout(timer); throw fail('Нет связи с GitHub', 'network'); }
  const scopes = r.headers.get('X-OAuth-Scopes');
  if (scopes != null) tokenScopes = scopes.split(',').map(x => x.trim()).filter(Boolean);
  if (r.status === 401) throw fail('GitHub не принял токен — возможно, он истёк', 'auth');
  if (r.status >= 500 || r.status === 429 || r.status === 408) throw fail(`GitHub временно недоступен (${r.status})`, 'transient');
  let j;
  try { j = await r.json(); } catch { j = null; } finally { clearTimeout(timer); }
  const secondaryLimit = typeof j?.message === 'string' && /rate limit|abuse detection/i.test(j.message);
  const missingScopes = !!tokenScopes && !ALLOWED_SCOPES.every(x => tokenScopes.includes(x));
  if (r.status === 403 && (r.headers.get('X-RateLimit-Remaining') === '0' || r.headers.get('Retry-After') || secondaryLimit)) throw fail('GitHub временно ограничил запросы — изменения отправятся позже', 'transient');
  if (r.status === 403 && missingScopes) throw fail('У токена не хватает прав repo и project — замени его, изменения дождутся', 'perm');
  if (r.status === 403) throw fail('GitHub отказал в доступе (403) — возможно, у токена не хватает прав', 'forbidden');
  if (!r.ok) throw fail(`GitHub не принял запрос (код ${r.status})`, j ? 'http' : 'transient');
  if (!j) throw fail('GitHub ответил непонятно — изменения отправятся позже', 'transient');
  const errors = (j.errors || []).filter(e => !(e.type === 'NOT_FOUND' && optionalFields.includes(e.path?.at(-1))));
  if (errors.length) {
    const raw = errors.map(e => `${e.type || ''} ${e.message}`).join('; ');
    if (errors.some(e => e.type === 'RATE_LIMITED')) throw Object.assign(fail('GitHub временно ограничил запросы — изменения отправятся позже', 'transient'), { detail: raw });
    const notFound = errors.length === 1 && errors[0].type === 'NOT_FOUND';
    const text = notFound ? 'Не найдено на GitHub — возможно, удалено. Обнови список'
      : /FORBIDDEN|permission|scope/i.test(raw) ? 'Не хватает прав токена — замени его в настройках'
      : 'GitHub отклонил изменение — обнови список и попробуй снова';
    throw Object.assign(fail(text, 'gql'), { detail: raw, notFound, path: errors[0]?.path });
  }
  return j.data;
}

const extraScopes = () => (tokenScopes || []).filter(x => !ALLOWED_SCOPES.includes(x));

const PROJECT_FIELD = 'Проект';

const ITEMS_Q = `query($id:ID!,$after:String){node(id:$id){... on ProjectV2{title
  field(name:"Status"){... on ProjectV2SingleSelectField{id options{id name color description}}}
  pf:field(name:"${PROJECT_FIELD}"){... on ProjectV2SingleSelectField{id options{id name color description}}}
  repositories(first:1){nodes{id}}
  items(first:100,after:$after){pageInfo{hasNextPage endCursor}
    nodes{id isArchived
      fieldValueByName(name:"Status"){... on ProjectV2ItemFieldSingleSelectValue{optionId}}
      proj:fieldValueByName(name:"${PROJECT_FIELD}"){... on ProjectV2ItemFieldSingleSelectValue{optionId}}
      cs:fieldValueByName(name:"Session id"){... on ProjectV2ItemFieldTextValue{text}}
      content{__typename ... on Issue{id number title body state url createdAt parent{id number title} subIssuesSummary{total completed}}}}}}}}`;

const M = {
  status: `mutation($p:ID!,$i:ID!,$f:ID!,$o:String!){updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$f,value:{singleSelectOptionId:$o}}){clientMutationId}}`,
  close: `mutation($i:ID!,$r:IssueClosedStateReason){closeIssue(input:{issueId:$i,stateReason:$r}){clientMutationId}}`,
  reopen: `mutation($i:ID!){reopenIssue(input:{issueId:$i}){clientMutationId}}`,
  text: `mutation($i:ID!,$t:String!,$b:String!){updateIssue(input:{id:$i,title:$t,body:$b}){clientMutationId}}`,
  createSub: `mutation($r:ID!,$t:String!,$par:ID!){createIssue(input:{repositoryId:$r,title:$t,parentIssueId:$par}){issue{id number title url state}}}`,
  subs: `query($i:ID!){node(id:$i){... on Issue{subIssues(first:100){nodes{id number title url state}}}}}`,
  clearField: `mutation($p:ID!,$i:ID!,$f:ID!){clearProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$f}){clientMutationId}}`,
  position: `mutation($p:ID!,$i:ID!,$a:ID){updateProjectV2ItemPosition(input:{projectId:$p,itemId:$i,afterId:$a}){clientMutationId}}`,
  create: `mutation($r:ID!,$t:String!,$b:String,$par:ID,$p:ID!){createIssue(input:{repositoryId:$r,title:$t,body:$b,parentIssueId:$par,projectV2Ids:[$p]}){issue{id number url projectItems(first:10){nodes{id project{id}}}}}}`,
  createField: `mutation($p:ID!,$n:String!,$o:[ProjectV2SingleSelectFieldOptionInput!]){createProjectV2Field(input:{projectId:$p,dataType:SINGLE_SELECT,name:$n,singleSelectOptions:$o}){projectV2Field{... on ProjectV2SingleSelectField{id options{id name color description}}}}}`,
  statuses: `mutation($f:ID!,$o:[ProjectV2SingleSelectFieldOptionInput!]){updateProjectV2Field(input:{fieldId:$f,singleSelectOptions:$o}){projectV2Field{... on ProjectV2SingleSelectField{options{id name color description}}}}}`,
  addItem: `mutation($p:ID!,$c:ID!){addProjectV2ItemById(input:{projectId:$p,contentId:$c}){item{id}}}`,
  placeNew: `mutation($p:ID!,$i:ID!,$f:ID!,$o:String!,$setStatus:Boolean!,$pf:ID!,$po:String!,$setProj:Boolean!,$top:Boolean!){
    s:updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$f,value:{singleSelectOptionId:$o}}) @include(if:$setStatus){clientMutationId}
    j:updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$pf,value:{singleSelectOptionId:$po}}) @include(if:$setProj){clientMutationId}
    t:updateProjectV2ItemPosition(input:{projectId:$p,itemId:$i}) @include(if:$top){clientMutationId}}`,
  remove: `mutation($p:ID!,$i:ID!,$c:ID!){deleteProjectV2Item(input:{projectId:$p,itemId:$i}){deletedItemId}
    closeIssue(input:{issueId:$c,stateReason:NOT_PLANNED}){clientMutationId}}`,
};

const projectsFrom = options => options.map(o => ({ id: o.id, title: o.name, color: o.color || 'GRAY', description: o.description || '' }));

function scheduleLoadRetry() {
  clearTimeout(loadRetryTimer);
  if (loadRetryAttempts >= MAX_AUTO_RETRIES) return;
  loadRetryTimer = setTimeout(() => { loadRetryTimer = null; load(); }, backoff(loadRetryAttempts++));
}

function showBoardProblem(message) {
  $('#fab').hidden = true;
  $('#tabs').replaceChildren();
  $('#list').replaceChildren(h('div', { class: 'setup' },
    h('h2', { text: 'Доска недоступна' }),
    h('p', { text: message }),
    h('button', { class: 'btn primary wide', onclick: async () => { try { await pickProject(); } catch (e) { toast(e.message); } } }, 'Выбрать доску')));
  syncHeaderHeight();
}

async function load() {
  if (loading || !token || !project || netState === 'auth') return;
  loading = true;
  const gen = generation;
  root.classList.add('loading');
  try {
    if (queue.length) await flush();
    if (queue.length && netState !== 'ok') return;
    doneWhileLoading = [];
    let after = null, meta = null;
    const items = [];
    do {
      const p = (await gql(ITEMS_Q, { id: project.id, after }, { optionalFields: ['pf', 'cs'] })).node;
      if (gen !== generation) return;
      if (!p) throw Object.assign(fail('Доска не найдена или к ней нет доступа. Выбери другую доску.', 'board'), {});
      if (!p.field) throw Object.assign(fail('На доске нет поля Status — добавь его в настройках доски на GitHub.', 'board'), {});
      meta ||= p;
      for (const n of p.items.nodes) {
        const c = n.content;
        if (n.isArchived || c?.__typename !== 'Issue') continue;
        items.push({
          itemId: n.id, id: c.id, number: c.number, title: c.title, body: c.body || '', state: c.state, url: c.url, createdAt: c.createdAt,
          status: n.fieldValueByName?.optionId ?? null,
          project: n.proj?.optionId ?? null,
          session: n.cs?.text || null,
          parent: c.parent ? { id: c.parent.id, number: c.parent.number, title: c.parent.title } : null,
          subs: c.subIssuesSummary?.total ? { total: c.subIssuesSummary.total, completed: c.subIssuesSummary.completed } : null,
        });
      }
      after = p.items.pageInfo.hasNextPage ? p.items.pageInfo.endCursor : null;
    } while (after);
    if (gen !== generation) return;
    const repoId = meta.repositories.nodes[0]?.id ?? null;
    data = { title: meta.title, fieldId: meta.field.id, statuses: meta.field.options, repoId, projectFieldId: meta.pf?.id ?? null, epics: projectsFrom(meta.pf?.options || []), items };
    for (const op of [...doneWhileLoading, ...queue]) applyOp(op);
    doneWhileLoading = [];
    lastLoad = Date.now();
    setNet('ok');
    persistRender();
  } catch (e) {
    if (gen !== generation) return;
    if (retryable(e)) { setNet('offline'); scheduleLoadRetry(); }
    else if (e.kind === 'auth' || e.kind === 'perm' || e.kind === 'forbidden') setNet('auth', e.message);
    else if (e.kind === 'board' || (e.notFound && e.path?.[0] === 'node')) { data = null; store.del(LS.cache); showBoardProblem(e.kind === 'board' ? e.message : 'Доска не найдена или к ней нет доступа. Выбери другую доску.'); }
    else toast(e.message || 'Не удалось загрузить доску');
  } finally {
    loading = false;
    root.classList.remove('loading');
    if (updateReady) setTimeout(applyUpdateWhenSafe, 0);
  }
}

function persist() { if (data) store.set(LS.cache, data); }
function persistRender() { persist(); render(); }
const optionColor = c => OPTION_COLORS[c] || OPTION_COLORS.GRAY;
const doneStatus = () => data.statuses.find(s => /^done$/i.test(s.name)) || data.statuses.at(-1);
const statusName = id => data.statuses.find(s => s.id === id)?.name ?? '';
const statusKey = it => (it.status && data.statuses.some(s => s.id === it.status)) ? it.status : NO_STATUS;
const defaultStatusId = () => (data.statuses.find(s => /^to\s*do$/i.test(s.name)) || data.statuses[0])?.id ?? NO_STATUS;
const epicKey = it => (it.project && data.epics.some(e => e.id === it.project)) ? it.project : NO_EPIC;
const epicTitle = id => data.epics.find(e => e.id === id)?.title ?? 'Без проекта';
const keyOf = it => it.id ?? it.itemId;
const subsProgress = it => it.subs?.total ? { done: it.subs.completed, total: it.subs.total } : null;

function recountSubs(it) {
  if (!it.subLoaded) return;
  it.subs = { total: it.subList.length, completed: it.subList.filter(x => x.state === 'CLOSED').length };
}

function syncHeaderHeight() { root.style.setProperty('--hdr', $('#top').offsetHeight + 'px'); }

function flushPendingRender() {
  if (!renderPending || touchingRow || drag) return;
  renderPending = false;
  render();
}

function render() {
  if (!token || !project) return renderConnect();
  if ((touchingRow || drag) && data) { renderPending = true; return; }
  renderPending = false;
  $('#fab').hidden = false;
  if (!data) { $('#tabs').replaceChildren(); $('#list').replaceChildren(h('div', { class: 'empty', text: 'Загрузка…' })); syncHeaderHeight(); return; }
  $('#title').textContent = data.title;
  document.title = data.title;
  const byEpic = view === 'epic';
  const tabList = byEpic ? epicTabs() : statusTabs();
  const current = byEpic ? epicTab : tab;
  const tabsEl = $('#tabs');
  const scrollLeft = tabsEl.scrollLeft;
  tabsEl.replaceChildren(...tabList.map(s => h('button', {
    class: 'tab' + (s.id === current ? ' active' : '') + (s.id === NO_STATUS ? ' no-status' : ''), 'data-id': s.id, role: 'tab', 'aria-selected': String(s.id === current), style: `--c:${s.color ? optionColor(s.color) : 'transparent'}`,
    onclick: () => selectTab(s.id),
  }, byEpic ? swatch(s.id) : h('span', { class: 'dot' }), s.name, h('span', { class: 'n', text: s.n }))));
  tabsEl.scrollLeft = scrollLeft;
  const tabMark = view + ':' + current;
  if (renderedTab !== tabMark) {
    const active = $('.tab.active');
    if (active) tabsEl.scrollTo({ left: active.offsetLeft - (tabsEl.clientWidth - active.offsetWidth) / 2, behavior: renderedTab?.startsWith(view) ? 'smooth' : 'auto' });
    renderedTab = tabMark;
  }

  const viewBtn = $('#groupBtn');
  viewBtn.hidden = false;
  $('#searchBtn').hidden = false;
  viewBtn.setAttribute('aria-label', 'Вид списка');

  const sections = byEpic ? epicSections() : statusSections();
  $('#list').replaceChildren(...(sections.length ? sections : [emptyState()]));
  if (!byEpic && tab !== doneStatus()?.id) $('#list .row')?.classList.add('first');
  maybeCoach();
  syncHeaderHeight();
}

function emptyState() {
  const isDone = tab === doneStatus()?.id;
  const name = tab === NO_STATUS ? 'Без статуса' : statusName(tab);
  return h('div', { class: 'empty' },
    h('p', { class: 'empty-title', text: isDone ? 'Выполненных пока нет' : `В «${name}» пусто` }),
    h('p', { class: 'muted', text: isDone ? 'Смахни задачу влево — она окажется здесь.' : 'Нажми «+», чтобы добавить задачу.' }));
}

function statusTabs() {
  const counts = {};
  for (const it of data.items) { const k = statusKey(it); counts[k] = (counts[k] || 0) + 1; }
  const list = [...(counts[NO_STATUS] ? [{ id: NO_STATUS, name: 'Без статуса', color: null }] : []), ...data.statuses];
  if (!list.some(s => s.id === tab)) tab = defaultStatusId();
  return list.map(s => ({ id: s.id, name: s.name, color: s.color, n: counts[s.id] || 0 }));
}

function epicTabs() {
  const list = data.epics.map(e => ({ id: e.id, name: e.title, n: childrenOf(e.id).length }));
  const loose = childrenOf(NO_EPIC).length;
  if (loose) list.push({ id: NO_EPIC, name: 'Без проекта', n: loose });
  if (!list.some(e => e.id === epicTab)) epicTab = (list.find(e => e.n) || list[0])?.id ?? NO_EPIC;
  return list;
}

function groupSection(key, head, its, showEpic, more) {
  const isCollapsed = collapsed.has(key);
  return h('section', { class: 'group' + (isCollapsed ? ' collapsed' : ''), 'data-key': key },
    h('div', { class: 'group-head' },
      h('button', { class: 'gh-toggle', 'aria-expanded': String(!isCollapsed), onclick: e => toggleGroup(key, e.currentTarget) },
        h('span', { class: 'chev' }, icon('chevron', 16)), ...head, h('span', { class: 'n', text: its.length })),
      more),
    isCollapsed ? null : h('div', { class: 'rows' }, its.map(it => rowEl(it, showEpic))));
}

function statusSections() {
  const inTab = data.items.filter(i => statusKey(i) === tab);
  if (!grouped) return inTab.length ? [h('section', { class: 'group flat' }, h('div', { class: 'rows' }, inTab.map(it => rowEl(it, true))))] : [];
  return epicGroups().map(g => {
    const its = inTab.filter(i => epicKey(i) === g.key);
    if (!its.length) return null;
    const epic = data.epics.find(e => e.id === g.key);
    return groupSection(g.key, epicGroupHead(g), its, false,
      epic ? h('button', { class: 'gh-more', 'aria-label': `Проект «${epic.title}»: редактировать`, onclick: () => openEpic(epic) }, icon('more')) : null);
  }).filter(Boolean);
}

const epicGroups = () => [...data.epics.map(e => ({ key: e.id, title: e.title })), { key: NO_EPIC, title: 'Без проекта' }];
const epicGroupHead = g => [swatch(g.key), h('span', { class: 'gt', text: g.title })];
const statusGroupHead = s => [h('span', { class: 'dot', style: `--c:${s.color ? optionColor(s.color) : 'var(--muted)'}` }), h('span', { class: 'gt', text: s.name })];

function dropGroups() {
  if (view === 'epic') return data.statuses.map(s => ({ key: 'st:' + s.id, head: statusGroupHead(s), name: s.name }));
  return grouped ? epicGroups().map(g => ({ key: g.key, head: epicGroupHead(g), name: g.title })) : [];
}

function addDropPlaceholders() {
  const list = $('#list');
  const shown = new Map([...list.querySelectorAll('.group[data-key]')].map(g => [g.dataset.key, g]));
  let next = null;
  for (const g of dropGroups().reverse()) {
    if (shown.has(g.key)) { next = shown.get(g.key); continue; }
    const el = h('section', { class: 'group collapsed drop-only', 'data-key': g.key },
      h('div', { class: 'group-head' }, h('span', { class: 'gh-toggle' }, h('span', { class: 'chev' }, icon('chevron', 16)), ...g.head, h('span', { class: 'n', text: 0 }))));
    next ? list.insertBefore(el, next) : list.append(el);
    next = el;
  }
}

function epicSections() {
  const kids = childrenOf(epicTab);
  const epic = data.epics.find(e => e.id === epicTab) || { id: NO_EPIC, title: 'Без проекта' };
  const open = kids.filter(k => statusKey(k) !== doneStatus()?.id).length;
  const bar = h('div', { class: 'epic-bar' },
    h('span', { class: 'muted', text: kids.length ? `${open} открыто · ${kids.length - open} готово` : '' }),
    h('button', { class: 'gh-more', 'aria-label': 'Проект: редактировать', onclick: () => openEpic(epic) }, icon('more')));
  const statuses = [...(kids.some(k => statusKey(k) === NO_STATUS) ? [{ id: NO_STATUS, name: 'Без статуса', color: null }] : []), ...data.statuses];
  const sections = statuses.map(s => {
    const its = kids.filter(k => statusKey(k) === s.id);
    if (!its.length) return null;
    return groupSection('st:' + s.id, statusGroupHead(s), its, false, null);
  }).filter(Boolean);
  if (!kids.length) return [bar, h('div', { class: 'empty' },
    h('p', { class: 'empty-title', text: `В «${epic.title}» пока нет задач` }),
    h('p', { class: 'muted', text: 'Нажми «+», чтобы добавить задачу в этот проект.' }))];
  return [bar, ...sections];
}

function setView(next, epicId) {
  view = next;
  store.set(LS.view, view);
  if (epicId) { epicTab = epicId; store.set(LS.epicTab, epicTab); }
  if (view === 'epic' && !store.get(LS.epicViewSeen)) {
    const done = doneStatus();
    if (done) collapsed.add('st:' + done.id);
    store.set(LS.collapsed, [...collapsed]);
    store.set(LS.epicViewSeen, true);
  }
  render();
  window.scrollTo({ top: 0 });
}

function openView({ back = null } = {}) {
  const opt = (label, hint, active, run) => h('button', { class: 'list-row' + (active ? ' on' : ''), role: 'menuitemradio', 'aria-checked': String(active), onclick: () => { closeSheet(); run(); } },
    h('span', { class: 'lr-title' }, label, h('span', { class: 'lr-hint', text: hint })),
    h('span', { class: 'check' }, active ? icon('check', 18) : null));
  openSheet(h('div', {},
    h('h2', { text: 'Вид списка' }),
    h('div', { class: 'list', role: 'menu' },
      opt('По статусам, с проектами', 'Вкладки — статусы, внутри группы по проектам', view === 'status' && grouped, () => { if (!grouped) toggleGrouping(); setView('status'); }),
      opt('По статусам, общим списком', 'Сквозной приоритет без деления на проекты', view === 'status' && !grouped, () => { if (grouped) toggleGrouping(); setView('status'); }),
      opt('По проектам', 'Вкладки — проекты, внутри все задачи по статусам', view === 'epic', () => setView('epic')))), null, { back });
}

function toggleGrouping() {
  grouped = !grouped;
  store.set(LS.grouped, grouped);
  render();
  toast(grouped ? 'Группировка по проектам включена' : 'Общий список без проектов');
}

function selectTab(id) {
  if (id === (view === 'epic' ? epicTab : tab)) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  if (view === 'epic') { epicTab = id; store.set(LS.epicTab, epicTab); } else { tab = id; store.set(LS.tab, tab); }
  render();
  window.scrollTo({ top: 0 });
}

function bodyPreview(body) {
  const line = body.split('\n').map(x => x.replace(/^[-*#>\s\[\]x]+/i, '').trim()).find(Boolean);
  return line || '';
}

function rowEl(it, showEpic) {
  const isDone = doneStatus()?.id === it.status;
  const preview = bodyPreview(it.body);
  const proj = epicKey(it) !== NO_EPIC ? epicKey(it) : null;
  const progress = subsProgress(it);
  const row = h('button', { class: 'row' + (it.pending ? ' pending' : '') },
    h('span', { class: 'rt' },
      h('span', { class: 'rtt', text: it.title }),
      preview ? h('span', { class: 'rb', text: preview }) : null,
      it.parent ? h('span', { class: 'rp' }, icon('sub', 14), it.parent.title) : null,
      showEpic && proj ? h('span', { class: 're' }, swatch(proj), epicTitle(proj)) : null),
    progress ? h('span', { class: 'prog' + (progress.done === progress.total ? ' full' : ''), 'aria-label': `Подзадачи: ${progress.done} из ${progress.total}` }, `${progress.done}/${progress.total}`) : null,
    it.pending ? h('span', { class: 'spinner', role: 'img', 'aria-label': 'Сохраняется' }) : null);
  const wrap = h('div', { class: 'swipe' },
    h('div', { class: 'swipe-act left' }, icon('top', 18), 'Наверх'),
    h('div', { class: 'swipe-act right' }, isDone ? 'Вернуть' : 'Выполнено', icon(isDone ? 'undo' : 'check', 18)),
    row);
  bindRowSwipe(wrap, row, it, isDone);
  return wrap;
}

function bindRowSwipe(wrap, row, it, isDone) {
  let x0 = 0, y0 = 0, dx = 0, axis = null, swiped = false, pressTimer = null, dragged = false, t0 = 0;
  const cancelPress = () => { clearTimeout(pressTimer); pressTimer = null; };
  const left = wrap.querySelector('.swipe-act.left'), right = wrap.querySelector('.swipe-act.right');
  const setX = x => {
    row.style.transform = x ? `translateX(${x}px)` : '';
    left.style.visibility = x > 0 ? 'visible' : 'hidden';
    right.style.visibility = x < 0 ? 'visible' : 'hidden';
    left.classList.toggle('armed', x > SWIPE_TRIGGER);
    right.classList.toggle('armed', x < -SWIPE_TRIGGER);
  };
  setX(0);
  row.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) return;
    x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; axis = null; swiped = false; dragged = false; t0 = performance.now();
    touchingRow = true;
    row.classList.remove('snap');
    cancelPress();
    if (x0 < EDGE || x0 > window.innerWidth - EDGE) { axis = 'edge'; return; }
    pressTimer = setTimeout(() => { pressTimer = null; if (!axis) { dragged = true; startDrag(wrap, it, y0); } }, LONG_PRESS_MS);
  }, { passive: true });
  row.addEventListener('touchmove', e => {
    const t = e.touches[0];
    if (drag?.wrap === wrap) { e.preventDefault(); drag.lastY = t.clientY; drag.lastX = t.clientX; updateDrag(); return; }
    if (axis === 'edge') return;
    const mx = t.clientX - x0, my = t.clientY - y0;
    if (!axis) {
      if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
      cancelPress();
      axis = Math.abs(mx) > Math.abs(my) ? 'x' : 'y';
      t0 = performance.now();
    }
    if (axis !== 'x') return;
    e.preventDefault();
    swiped = true;
    dx = mx > 0 ? Math.min(mx, wrap.clientWidth * 0.7) : Math.max(mx, -wrap.clientWidth * 0.7);
    setX(dx);
  }, { passive: false });
  const finish = () => {
    cancelPress();
    touchingRow = false;
    if (drag?.wrap === wrap) { endDrag(); return; }
    if (axis !== 'x') { axis = null; flushPendingRender(); return; }
    row.classList.add('snap');
    const speed = Math.abs(dx) / Math.max(1, performance.now() - t0);
    const fired = Math.abs(dx) > SWIPE_TRIGGER || (Math.abs(dx) > FLICK_MIN_PX && speed > FLICK_SPEED);
    if (fired && dx < 0) {
      setX(-wrap.clientWidth);
      setTimeout(() => { isDone ? reopenFromDone(it) : completeWithUndo(it); flushPendingRender(); }, 180);
    } else if (fired && dx > 0) {
      setX(0);
      toast(move(it, 'top') ? 'Поднято наверх' : 'Задача уже наверху');
      flushPendingRender();
    } else { setX(0); flushPendingRender(); }
    axis = null;
  };
  row.addEventListener('touchend', finish);
  row.addEventListener('touchcancel', () => {
    cancelPress();
    touchingRow = false;
    if (drag?.wrap === wrap) { endDrag(true); return; }
    row.classList.add('snap'); setX(0); axis = null;
    flushPendingRender();
  });
  row.addEventListener('contextmenu', e => e.preventDefault());
  row.addEventListener('click', e => {
    if (swiped || dragged) { e.preventDefault(); swiped = dragged = false; return; }
    openTask(it);
  });
}

function startDrag(wrap, it, y) {
  const container = wrap.parentElement;
  const canLeave = view === 'status' || dropGroups().length > 1;
  if (container.children.length < 2 && !canLeave) return;
  const before = wrap.getBoundingClientRect().top;
  addDropPlaceholders();
  const shift = wrap.getBoundingClientRect().top - before;
  if (shift) window.scrollBy(0, shift);
  const wraps = [...container.children];
  const from = wraps.indexOf(wrap);
  const sy = window.scrollY;
  const rects = wraps.map(w => w.getBoundingClientRect());
  const groups = [...$('#list').querySelectorAll('.group[data-key]')].map(section => {
    const r = section.getBoundingClientRect();
    const box = section.querySelector(':scope > .rows');
    const rows = box ? [...box.children].filter(w => w !== wrap).map(w => { const b = w.getBoundingClientRect(); return { top: b.top + sy, bottom: b.bottom + sy, mid: b.top + sy + b.height / 2 }; }) : [];
    return { key: section.dataset.key, section, top: r.top + sy, bottom: r.bottom + sy, rows, box: box?.getBoundingClientRect() };
  });
  drag = {
    wrap, it, container, wraps, from, to: from, y0: y, lastY: y, lastX: null, scroll0: sy, target: null,
    groups, home: groups.find(g => g.section.contains(wrap)) || null,
    height: rects[from].height, mids: rects.map(r => r.top + r.height / 2 + sy),
    minDy: rects[0].top - rects[from].top, maxDy: rects.at(-1).bottom - rects[from].bottom,
    line: h('div', { class: 'drop-line', hidden: true }),
  };
  document.body.append(drag.line);
  container.classList.add('sorting');
  wrap.classList.add('lifted');
  root.classList.add('sorting');
  autoScroll();
}

function tabUnder(d) {
  if (view !== 'status' || d.lastX == null) return null;
  const bar = $('#tabs').getBoundingClientRect();
  if (d.lastY < bar.top || d.lastY > bar.bottom) return null;
  const el = document.elementFromPoint(d.lastX, d.lastY)?.closest('#tabs .tab');
  return el && el.dataset.id !== tab ? el : null;
}

function groupAt(d, y) {
  if (!d.groups.length) return null;
  let found = d.groups[0];
  for (const g of d.groups) if (g.top <= y) found = g;
  return found;
}

function clearDropMarks(d) {
  d.line.hidden = true;
  document.querySelectorAll('.drop-target').forEach(el => el.classList.remove('drop-target'));
}

function updateDrag() {
  const d = drag;
  if (!d) return;
  const raw = d.lastY - d.y0 + window.scrollY - d.scroll0;
  const center = d.mids[d.from] + raw;
  clearDropMarks(d);
  const overTab = tabUnder(d);
  const g = overTab ? null : groupAt(d, center);
  if (overTab || (g && d.home && g !== d.home)) {
    d.wraps.forEach((w, i) => { if (i !== d.from) w.style.transform = ''; });
    d.wrap.style.transform = `translateY(${raw}px) scale(1.02)`;
    d.to = d.from;
    if (overTab) { overTab.classList.add('drop-target'); d.target = { tab: overTab.dataset.id }; return; }
    const index = g.rows.filter(r => r.mid < center).length;
    d.target = { key: g.key, index };
    if (!g.rows.length || !g.box) { g.section.classList.add('drop-target'); return; }
    const y = index === 0 ? g.rows[0].top : g.rows[index - 1].bottom;
    Object.assign(d.line.style, { top: `${y - 1.5}px`, left: `${g.box.left + window.scrollX}px`, width: `${g.box.width}px` });
    d.line.hidden = false;
    return;
  }
  d.target = null;
  const dy = Math.max(d.minDy, Math.min(d.maxDy, raw));
  d.wrap.style.transform = `translateY(${dy}px) scale(1.02)`;
  d.to = raw <= d.minDy ? 0 : raw >= d.maxDy ? d.wraps.length - 1 : d.mids.filter((m, i) => i !== d.from && m < d.mids[d.from] + dy).length;
  d.wraps.forEach((w, i) => {
    if (i === d.from) return;
    const shift = d.from < d.to && i > d.from && i <= d.to ? -d.height : d.from > d.to && i >= d.to && i < d.from ? d.height : 0;
    w.style.transform = shift ? `translateY(${shift}px)` : '';
  });
}

function autoScroll(now = performance.now()) {
  const d = drag;
  if (!d) return;
  const dt = Math.min(50, now - (d.lastFrame ?? now));
  d.lastFrame = now;
  const header = $('#top').offsetHeight;
  const top = header + 40, bottom = window.innerHeight - 70;
  const bar = $('#tabs').getBoundingClientRect();
  const inTabs = view === 'status' && d.lastX != null && d.lastY >= bar.top && d.lastY <= bar.bottom && !!tabUnder(d);
  const dir = inTabs ? 0 : d.lastY < top ? -1 : d.lastY > bottom ? 1 : 0;
  const raw = d.lastY - d.y0 + window.scrollY - d.scroll0;
  const free = !!d.home && d.groups.length > 1;
  const blocked = !free && ((dir < 0 && raw <= d.minDy) || (dir > 0 && raw >= d.maxDy));
  if (dir && !blocked && dt > 0) { window.scrollBy(0, dir * AUTOSCROLL_SPEED * dt); updateDrag(); }
  requestAnimationFrame(autoScroll);
}

function endDrag(cancelled = false) {
  const d = drag;
  drag = null;
  if (!d) return;
  clearDropMarks(d);
  d.line.remove();
  d.wraps.forEach(w => { w.style.transform = ''; });
  d.wrap.classList.remove('lifted');
  d.container.classList.remove('sorting');
  root.classList.remove('sorting');
  $('#list').querySelectorAll('.drop-only').forEach(el => el.remove());
  if (cancelled) return flushPendingRender();
  if (d.target?.tab) moveToStatusTab(d.it, d.target.tab);
  else if (d.target && d.target.key !== d.home?.key) moveToGroup(d.it, d.target.key, d.target.index);
  else if (d.to !== d.from) placeAt(d.it, d.to);
  flushPendingRender();
}

function groupFields(it) {
  return { status: it.status ?? null, project: it.project ?? null };
}

function restoreFields(it, prev) {
  setStatus(it, prev.status);
  setEpic(it, prev.project);
}

function moveToGroup(it, key, index) {
  const prev = groupFields(it);
  const target = dropGroups().find(g => g.key === key);
  if (key.startsWith('st:')) setStatus(it, key.slice(3));
  else setEpic(it, key === NO_EPIC ? null : key);
  placeAt(it, index);
  toast(`Перенесено в «${target?.name ?? ''}»`, { action: 'Отменить', onAction: () => restoreFields(it, prev) });
}

function moveToStatusTab(it, statusId) {
  const prev = groupFields(it);
  setStatus(it, statusId === NO_STATUS ? null : statusId);
  toast(`Перенесено в «${statusId === NO_STATUS ? 'Без статуса' : statusName(statusId)}»`, { action: 'Отменить', onAction: () => restoreFields(it, prev) });
}

function completeWithUndo(it) {
  const prev = it.status;
  setStatus(it, doneStatus().id);
  toast('Выполнено', { action: 'Отменить', onAction: () => setStatus(it, prev) });
}

function reopenFromDone(it) {
  const target = data.statuses.find(s => /^to\s*do$/i.test(s.name)) || data.statuses[0];
  setStatus(it, target.id);
  toast(`Возвращено в ${target.name}`, { action: 'Отменить', onAction: () => setStatus(it, doneStatus().id) });
}

function toggleGroup(key, headEl) {
  const before = headEl?.getBoundingClientRect().top;
  collapsed.has(key) ? collapsed.delete(key) : collapsed.add(key);
  store.set(LS.collapsed, [...collapsed]);
  render();
  const section = [...document.querySelectorAll('#list .group')].find(g => g.dataset.key === key);
  if (before != null && section) {
    const after = section.getBoundingClientRect().top;
    if (after < before) window.scrollBy(0, after - before);
  }
}

function renderConnect() {
  $('#title').textContent = 'Board';
  $('#tabs').replaceChildren();
  $('#fab').hidden = true;
  $('#groupBtn').hidden = true;
  $('#searchBtn').hidden = true;
  const input = h('input', { type: 'password', name: 'token', 'aria-label': 'Токен GitHub', placeholder: 'ghp_…', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'go' });
  const go = h('button', { class: 'btn primary wide' }, 'Подключить');
  const connect = async () => {
    const v = input.value.trim();
    if (!v) return;
    token = v;
    go.disabled = true;
    input.blur();
    try { await pickProject(); } catch (e) { token = null; toast(e.message); go.disabled = false; }
  };
  go.addEventListener('click', connect);
  input.addEventListener('keydown', e => { if (e.key === 'Enter') connect(); });
  $('#list').replaceChildren(h('div', { class: 'setup' },
    h('h2', { text: 'Подключение к GitHub' }),
    h('p', {}, 'Нужен classic-токен со scope ', h('code', { text: 'repo' }), ' и ', h('code', { text: 'project' }), '. Он хранится только на этом устройстве.'),
    h('a', { class: 'btn wide', href: TOKEN_URL, target: '_blank', rel: 'noopener' }, 'Создать токен на GitHub'),
    input, go));
  syncHeaderHeight();
}

async function pickProject() {
  const d = await gql(`{viewer{login projectsV2(first:30,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{id number title closed}}}}`);
  store.set(LS.token, token);
  netState = 'ok';
  warnScopes();
  const projects = d.viewer.projectsV2.nodes.filter(p => !p.closed);
  if (!projects.length) throw new Error('У аккаунта нет открытых проектов');
  if (projects.length === 1) return chooseProject(projects[0]);
  $('#fab').hidden = true;
  $('#tabs').replaceChildren();
  $('#list').replaceChildren(h('div', { class: 'setup' },
    h('h2', { text: 'Выбери доску' }),
    h('p', { text: `Аккаунт ${d.viewer.login}` }),
    projects.map(p => h('button', { class: 'btn wide', onclick: () => chooseProject(p) }, p.title))));
  syncHeaderHeight();
}

function chooseProject(p) {
  if (project?.id !== p.id && queue.length && !confirm(`Есть неотправленные изменения (${queue.length}). Если сменить доску, они пропадут. Сменить?`)) { render(); return; }
  if (project?.id !== p.id) generation++;
  if (project?.id !== p.id) { data = null; store.del(LS.cache); tab = null; renderedTab = null; collapsed = new Set(); store.del(LS.collapsed); queue = []; store.del(LS.queue); }
  project = { id: p.id, title: p.title };
  store.set(LS.project, project);
  render();
  load();
}

let sheetReturnFocus = null;

function openSheet(content, onClose = null, { back = null, name = '' } = {}) {
  if (!$('#sheetWrap').classList.contains('open')) sheetReturnFocus = document.activeElement;
  $('#toast').classList.remove('show');
  const previousClose = sheetOnClose;
  sheetOnClose = onClose;
  const sheet = $('#sheet');
  sheet.dataset.name = name;
  const heading = content.querySelector('h2');
  if (heading) { heading.id = 'sheetTitle'; sheet.setAttribute('aria-labelledby', 'sheetTitle'); } else sheet.removeAttribute('aria-labelledby');
  sheet.style.transform = '';
  const backBtn = back ? h('button', { class: 'link-btn back-btn', onclick: () => { const cb = sheetOnClose; sheetOnClose = null; cb?.(); back(); } }, icon('chevron', 16), 'Назад') : null;
  sheet.replaceChildren(h('div', { class: 'grab' }), ...(backBtn ? [backBtn] : []), content);
  if (previousClose && previousClose !== onClose) previousClose();
  sheet.scrollTop = 0;
  root.classList.add('locked');
  $('#sheetWrap').classList.add('open');
}

function closeSheet(skipCallback = false) {
  const cb = sheetOnClose;
  sheetOnClose = null;
  const sheet = $('#sheet');
  sheet.classList.remove('dragging');
  sheet.style.transform = '';
  const wrap = $('#sheetWrap');
  wrap.style.opacity = '';
  wrap.classList.remove('open');
  sheetClosedAt = Date.now();
  root.classList.remove('locked');
  document.activeElement?.blur?.();
  if (sheetReturnFocus?.isConnected) sheetReturnFocus.focus({ preventScroll: true });
  sheetReturnFocus = null;
  if (cb && !skipCallback) cb();
  if (updateReady) setTimeout(applyUpdateWhenSafe, 400);
}

function bindSheetDrag() {
  const sheet = $('#sheet'), wrap = $('#sheetWrap');
  let y0 = 0, t0 = 0, dy = 0, active = false, dragging = false;
  sheet.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) return;
    const onGrab = !!e.target.closest('.grab');
    const inField = !!e.target.closest('textarea,input,select');
    active = onGrab || (!inField && sheet.scrollTop <= 0);
    dragging = false;
    y0 = e.touches[0].clientY; t0 = Date.now(); dy = 0;
  }, { passive: true });
  sheet.addEventListener('touchmove', e => {
    if (!active) return;
    dy = e.touches[0].clientY - y0;
    if (!dragging) {
      if (dy < 6) { if (dy < -6) active = false; return; }
      if (sheet.scrollTop > 0) { active = false; return; }
      dragging = true;
      sheet.classList.add('dragging');
      document.activeElement?.blur?.();
    }
    e.preventDefault();
    const y = Math.max(0, dy);
    sheet.style.transform = `translateY(${y}px)`;
    wrap.style.opacity = String(Math.max(0.2, 1 - y / (sheet.offsetHeight * 1.2)));
  }, { passive: false });
  const end = () => {
    if (!dragging) { active = false; return; }
    const velocity = dy / Math.max(1, Date.now() - t0);
    sheet.classList.remove('dragging');
    wrap.style.opacity = '';
    if (dy > Math.min(140, sheet.offsetHeight * 0.3) || velocity > 0.6) closeSheet();
    else sheet.style.transform = '';
    active = dragging = false;
  };
  sheet.addEventListener('touchend', end);
  sheet.addEventListener('touchcancel', end);
  wrap.addEventListener('touchmove', e => { if (e.target === wrap) e.preventDefault(); }, { passive: false });
}

function bindPullToRefresh() {
  const ptr = $('#ptr');
  let y0 = 0, dy = 0, pulling = false;
  const show = y => {
    const p = Math.min(1, y / PULL_TRIGGER);
    ptr.style.opacity = String(p);
    ptr.style.transform = `translateY(${Math.min(y, PULL_TRIGGER) * 0.6 - 20}px) rotate(${p * 180}deg)`;
    ptr.classList.toggle('ready', y >= PULL_TRIGGER);
  };
  document.addEventListener('touchstart', e => {
    if (root.classList.contains('locked') || window.scrollY > 0 || !data || e.target.closest('.tabs')) { pulling = false; return; }
    y0 = e.touches[0].clientY; dy = 0; pulling = true;
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!pulling) return;
    if (drag || $('#list').classList.contains('tab-swiping')) { pulling = false; show(0); return; }
    dy = e.touches[0].clientY - y0;
    if (dy <= 0 || window.scrollY > 0) { show(0); return; }
    show(dy * 0.55);
  }, { passive: true });
  document.addEventListener('touchend', async () => {
    if (!pulling) return;
    pulling = false;
    if (dy * 0.55 >= PULL_TRIGGER && !loading) {
      ptr.classList.add('spin');
      ptr.style.transform = `translateY(${PULL_TRIGGER * 0.6 - 20}px)`;
      await load();
      ptr.classList.remove('spin');
    }
    ptr.style.transition = 'opacity .2s, transform .2s';
    show(0);
    setTimeout(() => { ptr.style.transition = ''; }, 220);
  });
}

function bindViewport() {
  const vv = window.visualViewport;
  if (!vv) return;
  const update = () => {
    const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    root.style.setProperty('--kb', kb + 'px');
    root.style.setProperty('--vvh', vv.height + 'px');
    root.classList.toggle('kb', kb > 80);
    const field = document.activeElement;
    if (kb > 80 && field?.matches('input,textarea') && field.closest('#sheet')) setTimeout(() => field.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50);
  };
  vv.addEventListener('resize', update);
  vv.addEventListener('scroll', update);
  update();
}

function keepFocus(el) {
  el.addEventListener('pointerdown', e => { if (document.activeElement?.matches('textarea,input')) e.preventDefault(); });
  el.addEventListener('mousedown', e => { if (document.activeElement?.matches('textarea,input')) e.preventDefault(); });
  return el;
}

function chipGroup(options, value, onPick, { holdFocus = false } = {}) {
  const wrap = h('div', { class: 'chips', role: 'group' });
  for (const o of options) {
    const b = h('button', { class: 'chip' + (o.id === value ? ' active' : ''), style: o.color ? `--c:${o.color}` : null, 'aria-pressed': String(o.id === value) },
      o.color ? h('span', { class: 'dot' }) : o.swatch ? swatch(o.id) : null, o.name);
    b.addEventListener('click', () => {
      wrap.querySelectorAll('.chip').forEach(c => { c.classList.remove('active'); c.setAttribute('aria-pressed', 'false'); });
      b.classList.add('active');
      b.setAttribute('aria-pressed', 'true');
      onPick(o.id);
    });
    if (holdFocus) keepFocus(b);
    wrap.append(b);
  }
  return wrap;
}

const statusOptions = () => data.statuses.map(s => ({ id: s.id, name: s.name, color: optionColor(s.color) }));
const epicOptions = () => [...data.epics.map(e => ({ id: e.id, name: e.title })), { id: NO_EPIC, name: 'Без проекта' }];

const HALF_LIFE_DAYS = 7;
const SESSION_MS = 3 * 3600e3;

function rankedEpicOptions() {
  const now = Date.now();
  const score = new Map();
  for (const it of data.items) {
    const t = Date.parse(it.createdAt || '');
    if (!t) continue;
    const k = epicKey(it);
    score.set(k, (score.get(k) || 0) + Math.pow(0.5, (now - t) / 864e5 / HALF_LIFE_DAYS));
  }
  const last = store.get(LS.lastAdd);
  if (last && now - last.ts < SESSION_MS) score.set(last.epicId, (score.get(last.epicId) || 0) + 1000);
  return epicOptions().map((o, i) => ({ o, i, s: score.get(o.id) || 0 })).sort((a, b) => b.s - a.s || a.i - b.i).map(x => x.o);
}

const chipLine = (label, chips) => h('div', { class: 'chip-line' }, h('span', { class: 'cl-label', text: label }), chips);

function revealActiveChip(chips) {
  const prev = chips.querySelector('.chip.active')?.previousElementSibling;
  chips.scrollLeft = prev ? prev.offsetLeft - chips.offsetLeft : 0;
}

function autoGrow(ta) {
  const fit = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 2 + 'px'; };
  ta.addEventListener('input', fit);
  requestAnimationFrame(fit);
  return fit;
}

const findStatus = re => data.statuses.find(x => re.test(x.name));

function quickMove(it, target, label) {
  const prev = it.status;
  closeSheet();
  setStatus(it, target.id);
  toast(label, { action: 'Отменить', onAction: () => setStatus(it, prev) });
}

const BULLET = /^\s*(?:[-*+•–]|[1-9]\d?[.)])\s+(.+?)\s*$/;
const HR = /^\s*([-*_])(\s*\1){2,}\s*$/;
const CHECKBOX = /^\[([ xX])\]\s+(.+)$/;

function parseBullets(text) {
  const items = [], keep = [];
  let fenced = false;
  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; keep.push(line); continue; }
    const m = !fenced && !HR.test(line) ? line.match(BULLET) : null;
    if (!m) { keep.push(line); continue; }
    const box = m[1].match(CHECKBOX);
    if (box && box[1].toLowerCase() === 'x') { keep.push(line); continue; }
    items.push(box ? box[2].trim() : m[1]);
  }
  return { items, remaining: keep.join('\n').replace(/\n{3,}/g, '\n\n').trim() };
}

const oneLine = t => t.replace(/\s*\n+\s*/g, ' ').trim();

function subtasksBlock(it, body) {
  const head = h('div', { class: 'field-label sub-head' });
  const list = h('div', { class: 'list subs' });
  const note = h('p', { class: 'muted small sub-note', text: 'Загрузка…' });
  const splitBtn = h('button', { class: 'btn split-btn' });
  const input = h('input', { type: 'text', name: 'subtask', placeholder: 'Добавить подзадачу…', 'aria-label': 'Новая подзадача', autocomplete: 'off', enterkeyhint: 'done', autocapitalize: 'sentences' });
  const bullets = () => parseBullets(body.value).items;
  if (!it.id) { it.subList ||= []; it.subLoaded = true; }
  let loadingSubs = !!it.id;
  let adding = false;
  const addRow = h('div', { class: 'inline-add sub-add' }, input, h('button', { class: 'btn', 'aria-label': 'Добавить подзадачу', onclick: () => add() }, icon('plus', 18)));
  const openAdd = h('button', { class: 'link-btn sub-open', onclick: () => { adding = true; draw(); input.focus(); } }, icon('plus', 16), 'Подзадача');
  const draw = () => {
    const subs = it.subList || [];
    const done = subs.filter(x => x.state === 'CLOSED').length;
    const expanded = adding || subs.length > 0;
    head.textContent = subs.length ? `Подзадачи · ${done} из ${subs.length}` : 'Подзадачи';
    head.hidden = !expanded && !loadingSubs;
    addRow.hidden = !expanded;
    openAdd.hidden = expanded;
    list.hidden = !subs.length;
    note.hidden = !(loadingSubs && !subs.length);
    list.replaceChildren(...subs.map(sub => {
      const subDone = sub.state === 'CLOSED';
      return h('div', { class: 'sub-row' + (subDone ? ' done' : '') + (sub.pending ? ' pending' : '') },
        h('button', { class: 'sub-check', role: 'checkbox', 'aria-checked': String(subDone), 'aria-label': subDone ? `Вернуть «${sub.title}» в работу` : `Выполнить «${sub.title}»`, onclick: () => { setSubDone(it, sub, !subDone); draw(); } }, subDone ? icon('check', 16) : null),
        sub.url ? h('a', { class: 'sub-title', href: sub.url, target: '_blank', rel: 'noopener' }, sub.title) : h('span', { class: 'sub-title' }, sub.title));
    }));
    const n = bullets().length;
    splitBtn.hidden = !n;
    splitBtn.replaceChildren(icon('split', 18), `Разбить описание на подзадачи · ${n}`);
  };
  const add = () => {
    const t = input.value.trim();
    if (!t) { input.focus(); return; }
    createSubtask(it, t);
    input.value = '';
    draw();
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
  splitBtn.addEventListener('click', () => {
    const items = bullets();
    if (!items.length || !confirm(`Создать ${items.length} ${plural(items.length, ['подзадачу', 'подзадачи', 'подзадач'])} из пунктов описания? Пункты уберутся из описания.`)) return;
    for (const t of items) createSubtask(it, t);
    body.value = parseBullets(body.value).remaining;
    body.dispatchEvent(new Event('input'));
    toast(`Создано подзадач: ${items.length}`);
    draw();
  });
  body.addEventListener('input', draw);
  draw();
  if (it.id) loadSubs(it).catch(() => {}).finally(() => { loadingSubs = false; if (head.isConnected) draw(); });
  return h('div', { class: 'subtasks' }, head, note, list, addRow, h('div', { class: 'sub-actions' }, openAdd, splitBtn));
}

const SESSION_ID = /^(local_)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sessionInfo(value) {
  const ids = (value || '').split('|').map(x => x.trim()).filter(x => SESSION_ID.test(x));
  const app = ids.find(x => x.startsWith('local_'));
  const cli = ids.find(x => !x.startsWith('local_'));
  if (!app && !cli) return null;
  return {
    short: (app || cli).replace(/^local_/, '').slice(0, 8),
    id: app || cli,
  };
}

async function copyLink(url, message = 'Ссылка скопирована') {
  if (!url) return;
  try {
    await navigator.clipboard.writeText(url);
  } catch {
    const ta = h('textarea', { 'aria-hidden': 'true', style: 'position:fixed;opacity:0;top:0;left:0' });
    ta.value = url;
    document.body.append(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  toast(message);
}

function openTask(it) {
  const title = h('textarea', { class: 't-title', rows: '1', enterkeyhint: 'done', autocapitalize: 'sentences', 'aria-label': 'Название задачи' });
  title.value = it.title;
  title.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); title.blur(); } });
  title.addEventListener('input', () => { if (title.value.includes('\n')) title.value = oneLine(title.value); });
  const body = h('textarea', { rows: '4', placeholder: 'Детали, ссылки, чек-лист…', autocapitalize: 'sentences', autocomplete: 'off', 'aria-label': 'Заметки' });
  body.value = it.body;
  const done = doneStatus();
  const isDone = done?.id === it.status;
  const quick = [];
  if (isDone) {
    const back = findStatus(/^to\s*do$/i) || data.statuses[0];
    quick.push(h('button', { class: 'qa primary', onclick: () => quickMove(it, back, `Возвращено в ${back.name}`) }, icon('undo'), 'Вернуть в работу'));
  } else if (done) {
    quick.push(h('button', { class: 'qa primary', onclick: () => { closeSheet(); completeWithUndo(it); } }, icon('check'), 'Выполнено'));
  }
  for (const [re, ico] of [[/^pause$/i, 'pause'], [/^backlog$/i, 'inbox']]) {
    const st = findStatus(re);
    if (st && st.id !== it.status && !isDone) quick.push(h('button', { class: 'qa', onclick: () => quickMove(it, st, `Перенесено в ${st.name}`) }, icon(ico), st.name));
  }
  const proj = epicKey(it) !== NO_EPIC ? epicKey(it) : null;
  const meta = [it.number ? `#${it.number}` : 'Сохраняется…', proj ? epicTitle(proj) : null].filter(Boolean).join(' · ');
  const parentItem = it.parent ? data.items.find(x => keyOf(x) === it.parent.id) : null;
  const session = sessionInfo(it.session);
  const statusChips = chipGroup(statusOptions(), it.status, id => { if (id !== it.status) { setStatus(it, id); toast(`Перенесено в ${statusName(id)}`); } });
  const epicChips = chipGroup(epicOptions().map(o => ({ ...o, swatch: true })), epicKey(it), id => setEpic(it, id === NO_EPIC ? null : id));
  openSheet(h('div', { class: 'task' },
    h('div', { class: 'sheet-head' },
      h('span', { class: 'sh-meta' }, proj ? swatch(proj) : null, meta),
      h('button', { class: 'icon-btn copy-link', 'aria-label': 'Скопировать ссылку на задачу', disabled: it.url ? null : true, onclick: () => copyLink(it.url) }, icon('link', 20)),
      h('button', { class: 'link-btn', onclick: () => closeSheet() }, 'Закрыть')),
    session ? h('button', { class: 'parent-link session-link', 'aria-label': 'Скопировать номер сессии', onclick: () => copyLink(session.id, 'Номер сессии скопирован') },
      icon('link', 15), h('span', { text: `Сессия ${session.short}` })) : null,
    it.parent ? h('button', { class: 'parent-link', disabled: parentItem ? null : true, onclick: () => { closeSheet(); openTask(parentItem); } },
      icon('sub', 15), h('span', { text: `Часть задачи «${it.parent.title}»` })) : null,
    title,
    quick.length ? h('div', { class: 'quick' + (quick.length === 1 ? ' one' : '') }, quick) : null,
    chipLine('Статус', statusChips),
    chipLine('Проект', epicChips),
    subtasksBlock(it, body),
    h('div', { class: 'field-label', text: 'Заметки' }),
    body,
    h('div', { class: 'actions' },
      h('button', { class: 'btn', onclick: () => toast(move(it, 'top') ? 'Поднято наверх' : 'Задача уже наверху') }, icon('top', 18), 'Наверх'),
      h('button', { class: 'btn', 'aria-label': 'Выше', onclick: () => { if (!move(it, 'up')) toast('Задача уже первая'); } }, icon('up', 18)),
      h('button', { class: 'btn', 'aria-label': 'Ниже', onclick: () => { if (!move(it, 'down')) toast('Задача уже последняя'); } }, icon('down', 18)),
      it.url ? h('a', { class: 'btn', href: it.url, target: '_blank', rel: 'noopener' }, `#${it.number}`, icon('external', 16)) : h('span')),
    h('button', { class: 'btn danger wide delete', onclick: () => removeTask(it) }, icon('trash', 18), 'Удалить задачу')),
    () => {
      const t = oneLine(title.value) || it.title;
      if (t !== it.title || body.value !== it.body) saveText(it, t, body.value);
    });
  autoGrow(title);
  autoGrow(body);
  revealActiveChip(statusChips);
  revealActiveChip(epicChips);
}

function openNew() {
  if (!data.repoId) { toast('К доске не привязан репозиторий — привяжи его в настройках доски на GitHub'); return; }
  const ranked = rankedEpicOptions();
  let epicId = view === 'epic' ? epicTab : ranked[0].id;
  const current = ranked.findIndex(o => o.id === epicId);
  if (current > 0) ranked.unshift(...ranked.splice(current, 1));
  let statusId = view === 'epic' || tab === NO_STATUS ? defaultStatusId() : tab;
  const title = h('textarea', { class: 't-title new-title', rows: '1', placeholder: 'Что нужно сделать?', 'aria-label': 'Название задачи', autocomplete: 'off', enterkeyhint: 'next', autocapitalize: 'sentences' });
  const body = h('textarea', { class: 'new-body', rows: '1', placeholder: 'Описание…', 'aria-label': 'Описание', autocomplete: 'off', autocapitalize: 'sentences' });
  const top = keepFocus(h('input', { type: 'checkbox' }));
  const closeAfter = keepFocus(h('input', { type: 'checkbox' }));
  closeAfter.checked = store.get(LS.closeAfterAdd, false);
  closeAfter.addEventListener('change', () => store.set(LS.closeAfterAdd, closeAfter.checked));
  const add = keepFocus(h('button', { class: 'btn primary add-btn' }, icon('plus', 18), 'Добавить'));
  if (newTaskDraft) { title.value = newTaskDraft.title; body.value = newTaskDraft.body; }
  const fitTitle = autoGrow(title);
  const fitBody = autoGrow(body);
  let submitted = false;
  const submit = () => {
    const t = oneLine(title.value);
    if (!t) { title.focus(); return; }
    newTaskDraft = null;
    submitted = true;
    store.set(LS.lastAdd, { epicId, ts: Date.now() });
    createTask({ title: t, body: body.value.trim(), epicId: epicId === NO_EPIC ? null : epicId, statusId, top: top.checked });
    toast('Добавлено');
    if (closeAfter.checked) { closeSheet(true); return; }
    submitted = false;
    title.value = '';
    body.value = '';
    fitTitle();
    fitBody();
    title.focus();
  };
  add.addEventListener('click', submit);
  title.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); body.focus(); } });
  title.addEventListener('input', () => { if (title.value.includes('\n')) { title.value = oneLine(title.value); fitTitle(); } });
  const epicChips = chipGroup(ranked.map(o => ({ ...o, swatch: true })), epicId, id => { epicId = id; }, { holdFocus: true });
  const statusChips = chipGroup(statusOptions(), statusId, id => { statusId = id; }, { holdFocus: true });
  openSheet(h('div', { class: 'new-task' },
    h('div', { class: 'new-head' }, h('h2', { text: 'Новая задача' }), add),
    title,
    body,
    chipLine('Проект', epicChips),
    chipLine('Статус', statusChips),
    h('div', { class: 'toggles' },
      keepFocus(h('label', { class: 'toggle' }, top, 'В начало')),
      keepFocus(h('label', { class: 'toggle' }, closeAfter, 'Закрыть после')))),
    () => { if (!submitted) newTaskDraft = oneLine(title.value) || body.value.trim() ? { title: title.value, body: body.value } : null; });
  revealActiveChip(epicChips);
  revealActiveChip(statusChips);
  title.focus();
}

function openSettings() {
  const extra = extraScopes();
  openSheet(h('div', {},
    h('h2', { text: 'Настройки' }),
    data ? h('div', { class: 'list' },
      h('button', { class: 'list-row', onclick: () => openView({ back: openSettings }) }, h('span', { class: 'lr-title', text: 'Вид списка' }), h('span', { class: 'rchev' }, icon('chevron', 18))),
      h('button', { class: 'list-row', onclick: () => openEpics({ back: openSettings }) }, h('span', { class: 'lr-title', text: 'Проекты' }), h('span', { class: 'n', text: data.epics.length }), h('span', { class: 'rchev' }, icon('chevron', 18))),
      h('button', { class: 'list-row', onclick: () => openStatuses({ back: openSettings }) }, h('span', { class: 'lr-title', text: 'Статусы' }), h('span', { class: 'n', text: data.statuses.length }), h('span', { class: 'rchev' }, icon('chevron', 18)))) : null,
    h('div', { class: 'field-label', text: 'Жесты' }),
    h('p', { class: 'muted small', text: 'Свайп задачи влево — выполнено, вправо — наверх. Удержи задачу и тащи, чтобы поменять приоритет. Свайп от края экрана или по заголовкам — соседняя вкладка. Потяни список вниз, чтобы обновить.' }),
    h('div', { class: 'field-label', text: 'GitHub' }),
    h('p', { class: 'muted small', text: project ? `Доска: ${project.title}` : 'Доска не выбрана' }),
    tokenScopes ? h('p', { class: 'small' + (extra.length ? ' warn' : ' muted'), text: extra.length
      ? `Права токена: ${tokenScopes.join(', ')}. Лишние: ${extra.join(', ')} — лучше выпустить новый только с repo и project.`
      : `Права токена: ${tokenScopes.join(', ')} — ничего лишнего.` }) : null,
    token ? h('div', { class: 'list' },
      h('button', { class: 'list-row', onclick: async () => { closeSheet(); try { await pickProject(); } catch (e) { toast(e.message); } } }, h('span', { class: 'lr-title', text: 'Сменить доску' }), h('span', { class: 'rchev' }, icon('chevron', 18))),
      h('button', { class: 'list-row', onclick: () => openReauth({ back: openSettings }) }, h('span', { class: 'lr-title', text: 'Заменить токен' }), h('span', { class: 'rchev' }, icon('chevron', 18)))) : null,
    token ? h('button', { class: 'btn danger wide', onclick: disconnect }, 'Отключить GitHub на этом устройстве') : null,
    h('p', { class: 'muted small app-version', text: appVersion ? `Версия ${appVersion}` : 'Версия не определена' })));
}

const childrenOf = epicId => data.items.filter(it => epicKey(it) === epicId);

function openEpics(opts = {}) {
  const input = h('input', { type: 'text', name: 'project', placeholder: 'Название нового проекта…', 'aria-label': 'Название нового проекта', autocomplete: 'off', enterkeyhint: 'done', autocapitalize: 'sentences' });
  const create = async () => {
    const t = input.value.trim();
    if (!t) { input.focus(); return; }
    if (data.epics.some(e => e.title.toLowerCase() === t.toLowerCase())) { toast(`Проект «${t}» уже есть`); input.focus(); return; }
    input.value = '';
    input.blur();
    await createEpic(t);
    if ($('#sheetWrap').classList.contains('open') && $('#sheet').dataset.name === 'projects') openEpics(opts);
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); create(); } });
  openSheet(h('div', {},
    h('h2', { text: 'Проекты' }),
    h('div', { class: 'list' }, [...data.epics, { id: NO_EPIC, title: 'Без проекта', virtual: true }].map(e => {
      const n = childrenOf(e.id).length;
      return h('button', { class: 'list-row', onclick: () => openEpic(e, { back: () => openEpics(opts) }) },
        swatch(e.id),
        h('span', { class: 'lr-title' + (e.virtual ? ' muted' : ''), text: e.title }),
        h('span', { class: 'n', text: n }),
        h('span', { class: 'rchev' }, icon('chevron', 18)));
    })),
    h('div', { class: 'field-label', text: 'Новый проект' }),
    h('div', { class: 'inline-add' }, input, h('button', { class: 'btn primary', onclick: create }, 'Создать'))), null, { back: opts.back, name: 'projects' });
}

function openEpic(epic, { back = null } = {}) {
  const isVirtual = epic.id === NO_EPIC;
  const kids = childrenOf(epic.id);
  const selected = new Set();
  let target = null;
  let color = epic.color;
  const title = h('textarea', { class: 't-title', rows: '1', enterkeyhint: 'done', autocapitalize: 'sentences', 'aria-label': 'Название проекта' });
  title.value = epic.title;
  title.readOnly = isVirtual;
  title.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); title.blur(); } });
  const colorBtn = isVirtual ? null : h('button', { class: 'st-dot', style: `--c:${optionColor(color)}`, 'aria-label': 'Цвет проекта' });
  colorBtn?.addEventListener('click', () => { color = COLOR_ORDER[(COLOR_ORDER.indexOf(color) + 1) % COLOR_ORDER.length]; colorBtn.style.setProperty('--c', optionColor(color)); });
  const moveBtn = h('button', { class: 'btn primary wide' });
  const updateMoveBtn = () => {
    moveBtn.textContent = selected.size ? `Перенести ${selected.size} ${plural(selected.size, ['задачу', 'задачи', 'задач'])}` : 'Выбери задачи';
    moveBtn.disabled = !selected.size || target === null;
  };
  const targets = [...data.epics.filter(e => e.id !== epic.id).map(e => ({ id: e.id, name: e.title, swatch: true })), ...(isVirtual ? [] : [{ id: NO_EPIC, name: 'Без проекта', swatch: true }])];
  const allBox = h('input', { type: 'checkbox' });
  const boxes = [];
  const rows = kids.map(k => {
    const cb = h('input', { type: 'checkbox', disabled: k.pending ? true : null });
    cb.addEventListener('change', () => {
      cb.checked ? selected.add(k.itemId) : selected.delete(k.itemId);
      allBox.checked = selected.size === kids.length;
      updateMoveBtn();
    });
    boxes.push([cb, k]);
    return h('label', { class: 'pick-row' }, cb, h('span', { class: 'lr-title', text: k.title }), h('span', { class: 'n', text: statusName(k.status) || '—' }));
  });
  allBox.addEventListener('change', () => {
    for (const [cb, k] of boxes) { if (k.pending) continue; cb.checked = allBox.checked; allBox.checked ? selected.add(k.itemId) : selected.delete(k.itemId); }
    updateMoveBtn();
  });
  moveBtn.addEventListener('click', async () => {
    const chosen = kids.filter(k => selected.has(k.itemId));
    const dest = target === NO_EPIC ? null : data.epics.find(e => e.id === target);
    closeSheet(true);
    await bulkMove(chosen, dest);
  });
  updateMoveBtn();
  openSheet(h('div', {},
    h('div', { class: 'project-head' }, colorBtn, title),
    h('p', { class: 'muted small', text: `${kids.length} ${plural(kids.length, ['задача', 'задачи', 'задач'])} на доске` }),
    view === 'epic' && epicTab === epic.id ? null : h('button', { class: 'btn wide', onclick: () => { closeSheet(); setView('epic', epic.id); } }, 'Показать все задачи списком'),
    kids.length ? h('div', {},
      h('div', { class: 'field-label', text: 'Задачи' }),
      h('label', { class: 'pick-row all' }, allBox, h('span', { class: 'lr-title', text: 'Выбрать все' })),
      h('div', { class: 'list' }, rows),
      h('div', { class: 'field-label', text: 'Перенести выбранные в' }),
      targets.length ? chipGroup(targets, null, id => { target = id; updateMoveBtn(); }) : h('p', { class: 'muted', text: 'Нет других проектов' }),
      moveBtn) : h('p', { class: 'muted', text: 'Задач в этом проекте нет' }),
    isVirtual ? null : h('button', { class: 'btn danger wide delete', onclick: () => closeEpic(epic) }, icon('trash', 18), 'Удалить проект')),
    () => {
      const t = title.value.trim();
      if (isVirtual || !((t && t !== epic.title) || color !== epic.color)) return;
      if (t && t !== epic.title && data.epics.some(e => e.id !== epic.id && e.title.toLowerCase() === t.toLowerCase())) { toast(`Проект «${t}» уже есть — название не изменено`); return; }
      renameEpic(epic, t || epic.title, color);
    }, { back });
  autoGrow(title);
}

const plural = (n, [one, few, many]) => { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many; };

const optionInput = e => ({ ...(e.id ? { id: e.id } : {}), name: e.title, color: e.color || 'GRAY', description: e.description || '' });

async function saveProjects(list) {
  if (!data.projectFieldId) {
    const field = (await gql(M.createField, { p: project.id, n: PROJECT_FIELD, o: list.map(optionInput) })).createProjectV2Field.projectV2Field;
    data.projectFieldId = field.id;
    return projectsFrom(field.options);
  }
  return projectsFrom((await gql(M.statuses, { f: data.projectFieldId, o: list.map(optionInput) })).updateProjectV2Field.projectV2Field.options);
}

function nextProjectColor() {
  const used = new Set(data.epics.map(e => e.color));
  return COLOR_ORDER.find(c => c !== 'GRAY' && !used.has(c)) || COLOR_ORDER[data.epics.length % COLOR_ORDER.length];
}

async function createEpic(title) {
  if (queue.length) await flush();
  try {
    data.epics = await saveProjects([...data.epics, { id: null, title, color: nextProjectColor() }]);
    persistRender();
    toast(`Проект «${title}» создан`);
  } catch (e) { toast('Не создался: ' + e.message); }
}

async function renameEpic(epic, title, color) {
  const next = data.epics.map(e => e.id === epic.id ? { ...e, title, color } : e);
  const prev = data.epics;
  await mutateNow(() => { data.epics = next; }, () => { data.epics = prev; }, async () => { data.epics = await saveProjects(next); });
}

async function bulkMove(tasks, dest) {
  const moving = tasks.filter(t => (t.project ?? null) !== (dest?.id ?? null));
  if (!moving.length || !data.projectFieldId) return;
  for (const t of moving) setEpic(t, dest?.id ?? null);
  toast(`Перенесено: ${moving.length} → ${dest ? dest.title : 'без проекта'}`);
}

async function closeEpic(epic) {
  const kids = childrenOf(epic.id);
  if (kids.length && !confirm(`В проекте ${kids.length} ${plural(kids.length, ['задача', 'задачи', 'задач'])}. Удалить проект? Задачи останутся на доске и переедут в «Без проекта».`)) return;
  if (!kids.length && !confirm(`Удалить проект «${epic.title}»?`)) return;
  closeSheet(true);
  const prev = data.epics;
  const next = data.epics.filter(e => e.id !== epic.id);
  if (await mutateNow(() => { data.epics = next; }, () => { data.epics = prev; }, async () => { data.epics = await saveProjects(next); })) toast(`Проект «${epic.title}» удалён`);
}

function openStatuses({ back = null } = {}) {
  const draft = data.statuses.map(s => ({ id: s.id, name: s.name, color: s.color || 'GRAY', description: s.description || '' }));
  const initial = JSON.stringify(draft);
  const listEl = h('div', { class: 'list' });
  const draw = () => {
    listEl.replaceChildren(...draft.map((s, i) => {
      const name = h('input', { type: 'text', class: 'st-name', 'aria-label': 'Название статуса', autocomplete: 'off', autocapitalize: 'sentences', enterkeyhint: 'done' });
      name.value = s.name;
      name.addEventListener('input', () => { s.name = name.value; });
      const count = s.id ? data.items.filter(it => it.status === s.id).length : 0;
      return h('div', { class: 'st-row' },
        h('button', { class: 'st-dot', style: `--c:${optionColor(s.color)}`, 'aria-label': 'Цвет', onclick: () => { s.color = COLOR_ORDER[(COLOR_ORDER.indexOf(s.color) + 1) % COLOR_ORDER.length]; draw(); } }),
        name,
        h('span', { class: 'n', text: count }),
        h('button', { class: 'st-btn', 'aria-label': 'Выше', disabled: i === 0 ? true : null, onclick: () => { [draft[i - 1], draft[i]] = [draft[i], draft[i - 1]]; draw(); } }, icon('up', 18)),
        h('button', { class: 'st-btn', 'aria-label': 'Ниже', disabled: i === draft.length - 1 ? true : null, onclick: () => { [draft[i + 1], draft[i]] = [draft[i], draft[i + 1]]; draw(); } }, icon('down', 18)),
        h('button', { class: 'st-btn danger', 'aria-label': 'Удалить', onclick: () => {
          if (count && !confirm(`В статусе «${s.name}» ${count} ${plural(count, ['задача', 'задачи', 'задач'])}. После сохранения они попадут во вкладку «Без статуса». Удалить?`)) return;
          draft.splice(i, 1); draw();
        } }, icon('x', 20)));
    }));
  };
  draw();
  const saveBtn = h('button', { class: 'btn primary wide' }, 'Сохранить');
  let saving = false;
  const save = async () => {
    if (saving) return false;
    const options = draft.map(s => ({ ...(s.id ? { id: s.id } : {}), name: s.name.trim(), color: s.color, description: s.description }));
    if (!options.length) { toast('Нужен хотя бы один статус'); return false; }
    if (options.some(o => !o.name)) { toast('У каждого статуса должно быть название'); return false; }
    const names = options.map(o => o.name.toLowerCase());
    if (new Set(names).size !== names.length) { toast('Названия статусов не должны повторяться'); return false; }
    if (queue.length) await flush();
    if (queue.length) { toast('Сначала дождись отправки изменений, потом сохрани статусы'); return false; }
    saving = true;
    saveBtn.disabled = true;
    try {
      const saved = (await gql(M.statuses, { f: data.fieldId, o: options })).updateProjectV2Field.projectV2Field.options;
      data.statuses = saved;
      if ($('#sheet').dataset.name === 'statuses') closeSheet(true);
      persistRender();
      toast('Статусы сохранены');
      return true;
    } catch (e) {
      toast('Не сохранилось: ' + e.message + '. Изменения остались в редакторе');
      return false;
    } finally { saving = false; saveBtn.disabled = false; }
  };
  saveBtn.addEventListener('click', save);
  openSheet(h('div', {},
    h('h2', { text: 'Статусы' }),
    h('p', { class: 'muted small', text: 'Тап по кружку меняет цвет. Порядок здесь — порядок вкладок и колонок на доске.' }),
    listEl,
    h('button', { class: 'btn wide', onclick: () => { draft.push({ id: null, name: 'Новый статус', color: 'GRAY', description: '' }); draw(); listEl.lastChild?.querySelector('input')?.select(); } }, icon('plus', 18), 'Добавить статус'),
    saveBtn),
    () => { if (JSON.stringify(draft) !== initial && confirm('Сохранить изменения статусов?')) save().then(ok => { if (!ok) openStatuses({ back }); }); },
    { back, name: 'statuses' });
}

function disconnect() {
  if (!confirm('Удалить токен и кэш с этого устройства?')) return;
  generation++;
  clearTimeout(retryTimer);
  clearTimeout(loadRetryTimer);
  Object.values(LS).forEach(k => store.del(k));
  token = project = data = tab = renderedTab = null;
  collapsed = new Set();
  queue = [];
  netState = 'ok';
  updateNet();
  closeSheet(true);
  render();
}

async function mutateNow(apply, rollback, run) {
  if (queue.length) await flush();
  if (queue.length) { toast('Сначала дождись отправки изменений, потом повтори'); return false; }
  apply();
  persistRender();
  try { await run(); persist(); return true; }
  catch (e) {
    rollback();
    persistRender();
    toast(retryable(e) ? 'Нет связи — повтори, когда появится сеть' : e.message);
    if (e.kind === 'auth' || e.kind === 'perm') setNet('auth', e.message);
    return false;
  }
}

const byItem = id => data.items.find(x => x.itemId === id);

function applyOp(op) {
  if (op.type === 'create') {
    const ref = op.real?.itemId ?? op.tmp;
    if (byItem(ref) || (op.real && data.items.some(x => x.id === op.real.id))) return;
    const it = { itemId: ref, id: op.real?.id ?? null, number: op.real?.number ?? null, title: op.title, body: op.body || '', state: 'OPEN',
      url: op.real?.url ?? null, status: op.statusId, project: op.project ?? null, parent: null, subs: null, createdAt: op.createdAt };
    if (!op.real) it.pending = true;
    op.top ? data.items.unshift(it) : data.items.push(it);
    return;
  }
  if (op.type === 'subCreate' || op.type === 'subState') {
    const parent = data.items.find(x => keyOf(x) === op.parent);
    if (!parent) return;
    if (!parent.subLoaded) {
      const subs = parent.subs || { total: 0, completed: 0 };
      if (op.type === 'subCreate' && !op.real) subs.total++;
      if (op.type === 'subState') subs.completed = Math.max(0, Math.min(subs.total, subs.completed + (op.close ? 1 : -1)));
      parent.subs = subs.total ? subs : null;
      return;
    }
    if (op.type === 'subCreate') {
      const id = op.real?.id ?? op.tmp;
      if (!parent.subList.some(x => x.id === id)) parent.subList.push({ id, number: op.real?.number ?? null, title: op.title, url: op.real?.url ?? null, state: 'OPEN', pending: !op.real });
    } else {
      const sub = parent.subList.find(x => x.id === op.issue);
      if (sub) sub.state = op.close ? 'CLOSED' : 'OPEN';
    }
    recountSubs(parent);
    return;
  }
  const it = byItem(op.item);
  if (!it) return;
  if (op.type === 'status') it.status = op.optionId;
  else if (op.type === 'place') { if (op.optionId) it.status = op.optionId; if (op.projectId) it.project = op.projectId; }
  else if (op.type === 'project') it.project = op.optionId;
  else if (op.type === 'text') Object.assign(it, { title: op.title, body: op.body });
  else if (op.type === 'remove') data.items = data.items.filter(x => x !== it);
  else if (op.type === 'position') {
    const rest = data.items.filter(x => x !== it);
    const after = op.after ? rest.find(x => x.itemId === op.after) : null;
    if (op.after && !after) return;
    rest.splice(after ? rest.indexOf(after) + 1 : 0, 0, it);
    data.items = rest;
  }
}

const COALESCE = new Set(['status', 'project', 'text']);

function enqueue(op) {
  op.qid = Date.now() + '-' + Math.random().toString(36).slice(2);
  if (COALESCE.has(op.type)) {
    const from = flushing ? 1 : 0;
    const last = queue.length - 1;
    if (last >= from && queue[last].type === op.type && queue[last].item === op.item) queue.pop();
  }
  queue.push(op);
  updateNet();
  store.set(LS.queue, queue);
  applyOp(op);
  persistRender();
  flush();
}

const isTemp = id => typeof id === 'string' && id.startsWith('tmp-');

async function execOp(op) {
  if (op.type === 'create') {
    if (!data.repoId) throw fail('К доске не привязан репозиторий — привяжи его в настройках доски на GitHub', 'gql');
    let issue = op.created || (op.attempted ? await findCreatedIssue(op) : null);
    if (!issue) {
      op.attempted = true;
      store.set(LS.queue, queue);
      issue = (await gql(M.create, { r: data.repoId, t: op.title, b: op.body || null, par: null, p: project.id })).createIssue.issue;
    }
    if (!op.created) { op.created = { id: issue.id, number: issue.number, url: issue.url }; store.set(LS.queue, queue); }
    const itemId = await boardItemFor(issue);
    op.real = { itemId, id: issue.id, number: issue.number, url: issue.url };
    const optionId = op.statusId && op.statusId !== NO_STATUS ? op.statusId : null;
    const projectId = op.project && data.projectFieldId ? op.project : null;
    if (optionId || projectId || op.top) queue.splice(queue.indexOf(op) + 1, 0, { qid: op.qid + '-place', type: 'place', item: itemId, issue: issue.id, optionId, projectId, top: !!op.top, done: !!optionId && doneStatus()?.id === optionId });
    for (const q of queue) if ((q.type === 'subCreate' || q.type === 'subState') && q.parent === op.tmp) q.parent = issue.id;
    for (const q of queue) {
      if (q.item === op.tmp) { q.item = itemId; q.issue = issue.id; }
      if (q.after === op.tmp) q.after = itemId;
    }
    const temp = byItem(op.tmp);
    if (data.items.some(x => x !== temp && x.id === issue.id)) data.items = data.items.filter(x => x !== temp);
    else if (temp) { Object.assign(temp, { itemId, id: issue.id, number: issue.number, url: issue.url }); delete temp.pending; }
    return;
  }
  if (op.type === 'subCreate') {
    if (isTemp(op.parent)) return;
    let issue = op.attempted ? await findCreatedSub(op) : null;
    if (!issue) {
      op.attempted = true;
      store.set(LS.queue, queue);
      issue = (await gql(M.createSub, { r: data.repoId, t: op.title, par: op.parent })).createIssue.issue;
    }
    op.real = { id: issue.id, number: issue.number, url: issue.url };
    for (const q of queue) if (q.type === 'subState' && q.issue === op.tmp) q.issue = issue.id;
    const parent = data.items.find(x => keyOf(x) === op.parent);
    const sub = parent?.subList?.find(x => x.id === op.tmp);
    if (sub) { Object.assign(sub, op.real); delete sub.pending; }
    return;
  }
  if (op.type === 'subState') {
    if (isTemp(op.issue)) return;
    await gql(op.close ? M.close : M.reopen, op.close ? { i: op.issue, r: 'COMPLETED' } : { i: op.issue });
    return;
  }
  if (isTemp(op.item) || isTemp(op.after)) return;
  const it = byItem(op.item);
  if (op.type === 'place') return placeWithRetry(op);
  if (op.type === 'status') {
    const state = it?.state ?? 'OPEN';
    if (!op.done && state === 'CLOSED') { await gql(M.reopen, { i: op.issue }); if (it) it.state = 'OPEN'; }
    if (op.optionId && data.statuses.some(x => x.id === op.optionId)) await gql(M.status, { p: project.id, i: op.item, f: data.fieldId, o: op.optionId });
    else await gql(M.clearField, { p: project.id, i: op.item, f: data.fieldId });
    if (op.done && state === 'OPEN') { await gql(M.close, { i: op.issue, r: 'COMPLETED' }); if (it) it.state = 'CLOSED'; }
  } else if (op.type === 'project') {
    if (!data.projectFieldId) return;
    if (op.optionId) await gql(M.status, { p: project.id, i: op.item, f: data.projectFieldId, o: op.optionId });
    else await gql(M.clearField, { p: project.id, i: op.item, f: data.projectFieldId });
  } else if (op.type === 'text') await gql(M.text, { i: op.issue, t: op.title, b: op.body });
  else if (op.type === 'position') await gql(M.position, { p: project.id, i: op.item, a: op.after });
  else if (op.type === 'remove') {
    const isRetry = !!op.attempted;
    op.attempted = true;
    store.set(LS.queue, queue);
    try {
      await gql(M.remove, { p: project.id, i: op.item, c: op.issue });
    } catch (e) { if (!(isRetry && e.notFound)) throw e; }
  }
}

const FIND_RECENT_Q = `query($r:ID!){node(id:$r){... on Repository{issues(last:30,orderBy:{field:CREATED_AT,direction:ASC}){nodes{id number title url createdAt projectItems(first:10){nodes{id project{id}}}}}}}}`;

async function findCreatedIssue(op) {
  const since = Date.parse(op.createdAt || 0) - 120000;
  const nodes = (await gql(FIND_RECENT_Q, { r: data.repoId })).node?.issues?.nodes || [];
  return nodes.find(n => n.title === op.title && Date.parse(n.createdAt) >= since) || null;
}

const ISSUE_ITEMS_Q = `query($i:ID!){node(id:$i){... on Issue{id number url projectItems(first:10){nodes{id project{id}}}}}}`;
const itemOnBoard = issue => issue?.projectItems?.nodes.find(n => n.project.id === project.id)?.id;

async function boardItemFor(issue) {
  for (let attempt = 0; ; attempt++) {
    const found = itemOnBoard(issue);
    if (found) return found;
    try {
      return (await gql(M.addItem, { p: project.id, c: issue.id })).addProjectV2ItemById.item.id;
    } catch (e) {
      if (e.kind !== 'gql') throw e;
      if (attempt >= PLACE_RETRY_MS.length) throw Object.assign(e, { kind: 'transient' });
      await sleep(PLACE_RETRY_MS[attempt]);
      issue = (await gql(ISSUE_ITEMS_Q, { i: issue.id })).node || issue;
    }
  }
}

async function findCreatedSub(op) {
  const nodes = (await gql(M.subs, { i: op.parent })).node?.subIssues?.nodes || [];
  return nodes.find(n => n.title === op.title) || null;
}

const PLACE_RETRY_MS = [800, 1600, 3200, 6400];
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function placeWithRetry(op) {
  for (let attempt = 0; ; attempt++) {
    try {
      await gql(M.placeNew, { p: project.id, i: op.item, f: data.fieldId, o: op.optionId || '', setStatus: !!op.optionId,
        pf: data.projectFieldId || data.fieldId, po: op.projectId || '', setProj: !!(op.projectId && data.projectFieldId), top: !!op.top });
      if (op.done) { await gql(M.close, { i: op.issue, r: 'COMPLETED' }); const it = byItem(op.item); if (it) it.state = 'CLOSED'; }
      return;
    } catch (e) {
      if (e.kind !== 'gql' || attempt >= PLACE_RETRY_MS.length) throw e;
      await sleep(PLACE_RETRY_MS[attempt]);
    }
  }
}

function dropOp(op) {
  if (queue[0] === op) queue.shift();
  else queue = queue.filter(q => q !== op);
  store.set(LS.queue, queue);
}

function flush() {
  if (flushing) return flushing;
  let reload = false;
  const gen = generation;
  flushing = (async () => {
    while (queue.length && token && project && data && gen === generation) {
      const op = queue[0];
      try { await execOp(op); }
      catch (e) {
        if (gen !== generation) return;
        if (e.kind === 'network') { setNet('offline'); scheduleRetry(); return; }
        if (e.kind === 'auth' || e.kind === 'perm') { setNet('auth', e.message); return; }
        if (e.kind === 'forbidden' && (op.forbidden = (op.forbidden || 0) + 1) >= FORBIDDEN_LIMIT) { store.set(LS.queue, queue); setNet('auth', e.message); return; }
        if (e.kind !== 'gql' && Date.now() - (op.transientSince ??= Date.now()) < MAX_TRANSIENT_MS) {
          store.set(LS.queue, queue);
          if (e.kind === 'http' || e.kind === 'forbidden') toast(e.message);
          setNet('offline');
          scheduleRetry();
          return;
        }
        dropOp(op);
        if (op.type === 'create') {
          data.items = data.items.filter(x => x.itemId !== op.tmp);
          queue = queue.filter(q => q.item !== op.tmp && q.after !== op.tmp && q.parent !== op.tmp);
          store.set(LS.queue, queue);
          if (op.created) toast(`Задача «${op.title}» создана, но не попала на доску — проверь её на GitHub`);
          else {
            newTaskDraft = { title: op.title, body: op.body || '' };
            toast(`Задача «${op.title}» не создалась: ${e.message}. Текст сохранён в окне новой задачи`);
          }
        } else toast(op.type === 'place' ? 'Задача создана, но статус не сохранился — выбери его ещё раз' : 'Не сохранилось: ' + e.message);
        reload = true;
        continue;
      }
      if (gen !== generation) return;
      dropOp(op);
      if (loading) doneWhileLoading.push(op);
      setNet('ok');
      persistRender();
    }
  })().finally(() => {
    flushing = null;
    if (gen !== generation) return;
    updateNet();
    if (updateReady) setTimeout(applyUpdateWhenSafe, 0);
    if (reload) load();
  });
  return flushing;
}

const MAX_RETRY_DELAY_MS = 5 * 60e3;
const MAX_AUTO_RETRIES = 16;
let retryAttempts = 0;
let loadRetryAttempts = 0;
const backoff = n => Math.min(RETRY_MS * 2 ** n, MAX_RETRY_DELAY_MS);

function scheduleRetry() {
  clearTimeout(retryTimer);
  if (retryAttempts >= MAX_AUTO_RETRIES) return;
  retryTimer = setTimeout(() => { retryTimer = null; flush(); }, backoff(retryAttempts++));
}

function setNet(state, message) {
  if (state === 'ok') { retryAttempts = 0; loadRetryAttempts = 0; }
  if (netState === state) return updateNet();
  netState = state;
  updateNet();
  if (state === 'auth') toast(message || 'GitHub не принимает токен — введи новый');
}

function updateNet() {
  const badge = $('#netBadge');
  root.classList.toggle('offline', netState === 'offline');
  if (netState === 'ok' && !queue.length) { badge.hidden = true; return; }
  badge.hidden = false;
  badge.className = 'net-badge ' + netState;
  badge.textContent = netState === 'auth' ? 'Токен ⚠︎' : netState === 'offline' ? (queue.length ? `Не отправлено · ${queue.length}` : 'Нет связи') : `Сохраняю · ${queue.length}`;
}

function onBadge() {
  retryAttempts = 0;
  loadRetryAttempts = 0;
  if (netState === 'auth') return openReauth();
  if (netState === 'offline') {
    toast(queue.length ? `Изменений в очереди: ${queue.length}. Отправятся, когда появится связь` : 'Нет связи с GitHub — на экране сохранённая версия');
    flush();
    load();
  }
}

function openReauth({ back = null } = {}) {
  const input = h('input', { type: 'password', name: 'token', 'aria-label': 'Токен GitHub', placeholder: 'ghp_…', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'go' });
  const save = h('button', { class: 'btn primary wide' }, 'Сохранить');
  const go = async () => {
    const v = input.value.trim();
    if (!v) { input.focus(); return; }
    const prev = token;
    token = v;
    save.disabled = true;
    try {
      await gql('{viewer{login}}');
      store.set(LS.token, token);
      netState = 'auth';
      setNet('ok');
      closeSheet(true);
      warnScopes();
      await flush();
      load();
    } catch (e) {
      token = prev;
      save.disabled = false;
      toast(e.message);
    }
  };
  save.addEventListener('click', go);
  input.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  openSheet(h('div', {},
    h('h2', { text: 'Новый токен' }),
    h('p', { class: 'muted', text: queue.length ? `GitHub не принимает токен или у него не хватает прав. Несохранённые изменения (${queue.length}) никуда не делись — они отправятся с новым токеном.` : 'GitHub не принимает токен или у него не хватает прав — скорее всего, истёк срок. Создай новый с правами repo и project.' }),
    h('a', { class: 'btn wide', href: TOKEN_URL, target: '_blank', rel: 'noopener' }, 'Создать токен на GitHub'),
    input, save), null, { back });
  input.focus();
}

function warnScopes() {
  const extra = extraScopes();
  if (extra.length) toast(`У токена лишние права: ${extra.join(', ')}. Лучше выпустить новый только с repo и project`);
}

function setStatus(it, optionId) {
  const target = optionId && data.statuses.some(x => x.id === optionId) ? optionId : null;
  if ((it.status ?? null) === target) return;
  enqueue({ type: 'status', item: it.itemId, issue: it.id, optionId: target, done: !!target && doneStatus()?.id === target });
}

function setEpic(it, epicId) {
  const optionId = epicId && data.epics.some(e => e.id === epicId) ? epicId : null;
  if ((it.project ?? null) === optionId) return;
  enqueue({ type: 'project', item: it.itemId, issue: it.id, optionId });
}

function saveText(it, title, body) {
  enqueue({ type: 'text', item: it.itemId, issue: it.id, title, body });
}

const siblingsOf = it => data.items.filter(x => statusKey(x) === statusKey(it) && (view === 'epic' || grouped ? epicKey(x) === epicKey(it) : true));

function move(it, dir) {
  const from = siblingsOf(it).indexOf(it);
  return placeAt(it, dir === 'top' ? 0 : dir === 'up' ? from - 1 : from + 1);
}

function placeAt(it, index) {
  const siblings = siblingsOf(it);
  const from = siblings.indexOf(it);
  const others = siblings.filter(x => x !== it);
  if (!others.length || index < 0 || index > others.length || index === from) return false;
  const rest = data.items.filter(x => x !== it);
  const after = index === 0 ? rest[rest.indexOf(others[0]) - 1] ?? null : others[index - 1];
  enqueue({ type: 'position', item: it.itemId, after: after?.itemId ?? null });
  return true;
}

const tmpId = () => 'tmp-' + Date.now() + '-' + Math.random().toString(36).slice(2);

function createTask({ title, body, epicId, statusId, top }) {
  const projectId = epicId && data.epics.some(e => e.id === epicId) ? epicId : null;
  enqueue({ type: 'create', tmp: tmpId(), title, body: body || '', project: projectId, statusId, top: !!top, createdAt: new Date().toISOString() });
}

function createSubtask(parent, title) {
  enqueue({ type: 'subCreate', tmp: tmpId(), parent: keyOf(parent), title });
}

function setSubDone(parent, sub, close) {
  enqueue({ type: 'subState', parent: keyOf(parent), issue: sub.id, close });
}

async function loadSubs(it) {
  if (!it.id) return;
  const node = (await gql(M.subs, { i: it.id })).node;
  const pending = (it.subList || []).filter(x => x.pending);
  it.subList = [...node.subIssues.nodes, ...pending];
  it.subLoaded = true;
  for (const op of queue) if (op.type === 'subCreate' && op.parent === it.id && !op.real && !it.subList.some(x => x.id === op.tmp)) it.subList.push({ id: op.tmp, title: op.title, state: 'OPEN', pending: true });
  for (const op of queue) if (op.type === 'subState' && op.parent === it.id) { const sub = it.subList.find(x => x.id === op.issue); if (sub) sub.state = op.close ? 'CLOSED' : 'OPEN'; }
  recountSubs(it);
  persist();
}

function removeTask(it) {
  if (!confirm(`Удалить «${it.title}»?\nIssue закроется как not planned и уйдёт с доски.`)) return;
  closeSheet(true);
  enqueue({ type: 'remove', item: it.itemId, issue: it.id });
}

const norm = t => (t || '').toLowerCase().replace(/ё/g, 'е');

function searchItems(q) {
  const words = norm(q).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const doneId = doneStatus()?.id;
  return data.items
    .map(it => ({ it, title: norm(it.title), all: norm([it.title, it.body, it.parent?.title, epicKey(it) !== NO_EPIC ? epicTitle(epicKey(it)) : ''].join(' ')) }))
    .filter(x => words.every(w => x.all.includes(w)))
    .sort((a, b) => (words.every(w => b.title.includes(w)) - words.every(w => a.title.includes(w))) || ((a.it.status === doneId) - (b.it.status === doneId)))
    .map(x => x.it);
}

function highlight(text, q) {
  const words = norm(q).split(/\s+/).filter(Boolean);
  const low = norm(text);
  const marks = new Array(text.length).fill(false);
  for (const w of words) for (let i = low.indexOf(w); i !== -1; i = low.indexOf(w, i + 1)) marks.fill(true, i, i + w.length);
  const out = [];
  let i = 0;
  while (i < text.length) {
    let j = i;
    while (j < text.length && marks[j] === marks[i]) j++;
    out.push(marks[i] ? h('mark', { text: text.slice(i, j) }) : text.slice(i, j));
    i = j;
  }
  return out;
}

function openSearch() {
  const input = h('input', { type: 'search', name: 'q', class: 'search-input', 'aria-label': 'Поиск задач', autocomplete: 'off', placeholder: 'Название, описание, проект…', enterkeyhint: 'search', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' });
  const results = h('div', { class: 'search-results' });
  const doneId = doneStatus()?.id;
  const draw = () => {
    const q = input.value.trim();
    if (!q) { results.replaceChildren(h('p', { class: 'muted small', text: `Поиск по всем ${data.items.length} задачам, включая Done` })); return; }
    const found = searchItems(q);
    results.replaceChildren(
      h('p', { class: 'muted small', text: !found.length ? 'Ничего не нашлось' : found.length > 60 ? `Найдено: ${found.length}, показаны первые 60 — уточни запрос` : `Найдено: ${found.length}` }),
      found.length ? h('div', { class: 'list' }, found.slice(0, 60).map(it => {
        const st = data.statuses.find(x => x.id === it.status);
        return h('button', { class: 'list-row search-row' + (it.status === doneId ? ' done' : ''), onclick: () => { closeSheet(true); openTask(it); } },
          h('span', { class: 'lr-title' },
            h('span', { class: 'sr-title' }, highlight(it.title, q)),
            h('span', { class: 'lr-hint' },
              h('span', { class: 'dot', style: `--c:${st ? optionColor(st.color) : 'transparent'}` }), st?.name ?? 'Без статуса',
              epicKey(it) !== NO_EPIC ? [h('span', { class: 'sep', text: '·' }), swatch(epicKey(it)), epicTitle(epicKey(it))] : null)),
          h('span', { class: 'rchev' }, icon('chevron', 18)));
      })) : null);
  };
  input.addEventListener('input', draw);
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
  openSheet(h('div', { class: 'search' }, input, results));
  draw();
  input.focus();
}

function adjacentTab(dir) {
  const ids = [...document.querySelectorAll('#tabs .tab')].map(b => b.dataset.id);
  const i = ids.indexOf(view === 'epic' ? epicTab : tab);
  return i === -1 ? null : ids[i + dir] ?? null;
}

function bindTabSwipe() {
  const list = $('#list');
  let x0 = 0, y0 = 0, dx = 0, axis = null, active = false;
  const startsOnRow = e => !!e.target.closest('.swipe');
  document.addEventListener('touchstart', e => {
    active = false;
    if (e.touches.length !== 1 || !data || !token || root.classList.contains('locked') || drag) return;
    if (e.target.closest('.tabs,.top,.fab,.toast,.sheet-wrap.open,.net-badge')) return;
    x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
    const atEdge = x0 < EDGE || x0 > window.innerWidth - EDGE;
    if (!atEdge && startsOnRow(e)) return;
    active = true; axis = null; dx = 0;
  }, { passive: true, capture: true });
  document.addEventListener('touchmove', e => {
    if (!active || drag) return;
    const t = e.touches[0];
    const mx = t.clientX - x0, my = t.clientY - y0;
    if (!axis) {
      if (Math.abs(mx) < 10 && Math.abs(my) < 10) return;
      axis = Math.abs(mx) > Math.abs(my) * 1.3 ? 'x' : 'y';
      if (axis === 'y') { active = false; return; }
      list.classList.add('tab-swiping');
    }
    e.preventDefault();
    dx = mx;
    const blocked = !adjacentTab(dx < 0 ? 1 : -1);
    list.style.transform = `translateX(${dx * (blocked ? 0.15 : 0.45)}px)`;
  }, { passive: false, capture: true });
  const end = () => {
    if (!active) return;
    active = false;
    if (axis !== 'x') return;
    tabSwipeAt = Date.now();
    list.classList.remove('tab-swiping');
    const next = Math.abs(dx) > TAB_SWIPE ? adjacentTab(dx < 0 ? 1 : -1) : null;
    if (!next) { list.style.transform = ''; return; }
    list.style.transition = 'none';
    list.style.transform = `translateX(${dx < 0 ? 40 : -40}px)`;
    list.style.opacity = '0.4';
    selectTab(next);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      list.style.transition = '';
      list.style.transform = '';
      list.style.opacity = '';
    }));
  };
  document.addEventListener('touchend', end, { capture: true });
  document.addEventListener('touchcancel', () => { active = false; list.classList.remove('tab-swiping'); list.style.transform = ''; }, { capture: true });
  document.addEventListener('click', e => {
    const tapThrough = Date.now() - sheetClosedAt < TAP_THROUGH_MS && !!e.target.closest('#list');
    if (Date.now() - tabSwipeAt < 400 || tapThrough) { e.stopPropagation(); e.preventDefault(); }
  }, { capture: true });
}

let toastTimer;
const UPDATE_CHECK_MS = 30 * 60e3;
const UPDATED_FLAG = 'pb.justUpdated';
let updateReady = false;
let appVersion = null;

function applyUpdate() {
  try { sessionStorage.setItem(UPDATED_FLAG, '1'); } catch {}
  location.reload();
}

function applyUpdateWhenSafe() {
  if (!updateReady) return;
  if (root.classList.contains('locked') || document.activeElement?.matches('input,textarea') || drag) return;
  if (flushing || loading) return;
  applyUpdate();
}

async function readAppVersion() {
  try {
    const key = (await caches.keys()).filter(k => k.startsWith('board-v')).sort((a, b) => parseInt(b.slice(7)) - parseInt(a.slice(7)))[0];
    appVersion = key ? key.slice(7) : null;
  } catch {}
}

function bindUpdates() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  let controlled = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then(readAppVersion).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!controlled) { controlled = true; readAppVersion(); return; }
    updateReady = true;
    applyUpdateWhenSafe();
  });
  const check = () => navigator.serviceWorker.getRegistration().then(r => r?.update()).catch(() => {});
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  setInterval(check, UPDATE_CHECK_MS);
  try {
    if (sessionStorage.getItem(UPDATED_FLAG)) {
      sessionStorage.removeItem(UPDATED_FLAG);
      readAppVersion().then(() => toast(appVersion ? `Приложение обновлено до версии ${appVersion}` : 'Приложение обновлено'));
    }
  } catch {}
}

let toastMs = 0;
let deferredToast = null;

function hideToast() {
  $('#toast').classList.remove('show');
  if (deferredToast) { const next = deferredToast; deferredToast = null; setTimeout(() => toast(next), 220); }
}

function hideToastLater() {
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, toastMs);
}

function toast(msg, { action, onAction } = {}) {
  const t = $('#toast');
  if (!action && t.classList.contains('show') && t.classList.contains('has-action')) { deferredToast = msg; return; }
  t.replaceChildren(h('span', { text: msg }));
  t.classList.toggle('has-action', !!action);
  if (action) t.append(h('button', { onclick: () => { clearTimeout(toastTimer); onAction(); hideToast(); } }, action));
  t.classList.add('show');
  toastMs = action ? 6000 : 2400;
  hideToastLater();
}

function maybeCoach() {
  if (store.get(LS.coachSeen) || !data || root.classList.contains('locked')) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { store.set(LS.coachSeen, true); return; }
  const wrap = $('#list .swipe');
  if (!wrap) return;
  store.set(LS.coachSeen, true);
  const row = wrap.querySelector('.row');
  const right = wrap.querySelector('.swipe-act.right'), left = wrap.querySelector('.swipe-act.left');
  const step = (x, vis, delay) => setTimeout(() => {
    row.classList.add('snap');
    row.style.transform = x ? `translateX(${x}px)` : '';
    right.style.visibility = vis === 'right' ? 'visible' : 'hidden';
    left.style.visibility = vis === 'left' ? 'visible' : 'hidden';
  }, delay);
  step(-96, 'right', 700);
  step(0, null, 1500);
  step(96, 'left', 1900);
  step(0, null, 2700);
  setTimeout(() => toast('Свайп влево — выполнено, вправо — наверх'), 2900);
}

$('#fab').addEventListener('click', () => data && openNew());
$('#groupBtn').addEventListener('click', () => data && openView());
$('#settingsBtn').addEventListener('click', openSettings);
$('#searchBtn').addEventListener('click', () => data && openSearch());
$('#netBadge').addEventListener('click', onBadge);
window.addEventListener('online', () => { retryAttempts = 0; loadRetryAttempts = 0; flush(); load(); });
$('#sheetWrap').addEventListener('click', e => { if (e.target.id === 'sheetWrap' && $('#sheetWrap').classList.contains('open')) closeSheet(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#sheetWrap').classList.contains('open')) closeSheet(); });
$('#toast').addEventListener('touchstart', () => clearTimeout(toastTimer), { passive: true });
$('#toast').addEventListener('touchend', hideToastLater);
document.addEventListener('touchstart', () => {}, { passive: true });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (queue.length) flush();
  if (Date.now() - lastLoad > 30000) load();
});
window.addEventListener('resize', syncHeaderHeight);
bindUpdates();

bindSheetDrag();
bindPullToRefresh();
bindTabSwipe();
bindViewport();
try { render(); } catch { data = null; store.del(LS.cache); render(); }
updateNet();
load();
