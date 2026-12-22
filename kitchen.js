const root = document.querySelector('main');
const nav = document.querySelector('nav');
const paths = {
  calendar: 'M6 3v4m12-4v4M3 10h18M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M8 14h1m3 0h1m3 0h1m-9 3h1m3 0h1',
  book: 'M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15',
  bag: 'M5 7h14l2 14H3L5 7zm3 2V6a4 4 0 0 1 8 0v3',
  time: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0m-2 5 6 6',
  copy: 'M8 8h13v13H8zM4 16H3V3h13v1',
  close: 'M6 6l12 12M6 18 18 6',
  sun: 'M17 12a5 5 0 1 0-10 0 5 5 0 0 0 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  morning: 'M3 18h18M6 21h12M6 15a6 6 0 0 1 12 0M12 3v3M4 7l2 2m12 0 2-2M2 14h1m18 0h1',
  moon: 'M20 15a9 9 0 0 1-11-11 9 9 0 1 0 11 11zM17 3v6m-3-3h6',
  fruit: 'M12 8c-3-3-9-1-9 4 0 4 3 10 6 9q3-1 6 0c3 1 6-5 6-9 0-5-6-7-9-4m0 0q1-6 6-6-1 5-6 6zm0 0-2-5',
  check: 'M5 12l5 5L20 6',
};
const slotIcon = { 'Завтрак': 'morning', 'Обед': 'sun', 'Ужин': 'moon', 'Перекус': 'fruit' };
const icon = name => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const localDay = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' });
const asDate = key => new Date(key + 'T12:00:00');
const shortDate = key => asDate(key).toLocaleDateString('ru', { day: 'numeric', month: 'long' });
const weekday = (key, length) => asDate(key).toLocaleDateString('ru', { weekday: length });
const upperFirst = str => str[0].toUpperCase() + str.slice(1);
const norm = str => str.toLowerCase().replaceAll('ё', 'е').trim();
const sections = [['menu', 'Меню', 'calendar'], ['recipes', 'Рецепты', 'book'], ['shopping', 'Покупки', 'bag']];
let data, recipes, selected, filter = '', search = '', flashTimer;
const marks = Object.create(null);

function checked(key) {
  try { return marks[key] ?? localStorage.getItem('kitchen:' + key) === '1'; }
  catch { return marks[key] || false; }
}

function mark(key, on) {
  marks[key] = on;
  try {
    if (on) localStorage.setItem('kitchen:' + key, '1');
    else localStorage.removeItem('kitchen:' + key);
  } catch { /* The in-memory checklist still works when storage is disabled. */ }
}

function notify(text) {
  clearTimeout(flashTimer);
  const el = document.getElementById('notice');
  el.textContent = text;
  flashTimer = setTimeout(() => { el.textContent = ''; }, 2300);
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); notify('Скопировано'); }
  catch {
    const dialog = document.querySelector('dialog');
    const field = dialog.querySelector('textarea');
    field.value = text;
    dialog.showModal();
    field.focus();
    field.select();
  }
}

// A change to another recipe must not clear the shopping list.
const listKey = () => 'list/' + data.days[0].date;
const shoppingKey = item => [listKey(), item.id, item.qty].join('/');
const checkKey = text => [listKey(), 'check', text].join('/');

function restoreChecklist() {
  const active = [...data.shopping.map(shoppingKey), ...data.checks.map(checkKey)];
  const prefix = 'kitchen:';
  try {
    // Older releases keyed marks by publication time. Migrate matching
    // items once and never borrow marks from a different week's list.
    for (const storageKey of Object.keys(localStorage)) {
      if (!storageKey.startsWith(prefix)) continue;
      const current = storageKey.slice(prefix.length);
      if (current.startsWith(listKey() + '/') && !active.includes(current)) mark(current, false);
      const old = /^(\d{4}-\d\d-\d\dT[\d:.]+Z)(\/.*)$/.exec(current);
      if (!old || old[1] > data.updatedAt) continue;
      const date = new Date(old[1]).toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' });
      if (old[1] !== data.updatedAt && !data.days.some(d => d.date === date)) continue;
      const key = listKey() + old[2];
      if (active.includes(key) && localStorage.getItem(storageKey) === '1') mark(key, true);
      localStorage.removeItem(storageKey);
    }
  } catch { /* Local storage may be disabled. */ }
}
function remaining() {
  return data.shopping.filter(item => !checked(shoppingKey(item)));
}
function renderNav(section) {
  nav.innerHTML = sections.map(([id, label, glyph]) => `<a href="#${id}" ${section === id ? 'aria-current="page"' : ''}>
    ${icon(glyph)}${label}${id === 'shopping' && remaining().length ? `<b>${remaining().length}</b>` : ''}</a>`).join('');
}
function drinkLine(meal) {
  return meal.drink?.trim() ? `<p class="drink"><b>Напиток</b> · ${esc(meal.drink)}</p>` : '';
}
function card(meal, featured = false) {
  return `<a class="card ${featured ? 'featured' : ''}" href="#recipe/${encodeURIComponent(meal.id)}">
    <img alt="" src="${esc(meal.photo)}" ${featured ? 'fetchpriority="high"' : 'loading="lazy"'} width="400" height="300">
    <div class="card-info">
      <div class="meta"><span class="slot">${icon(slotIcon[meal.slot])}${esc(meal.slot)}</span>
        <span>${icon('time')}${meal.minutes} мин</span></div>
      <h2>${esc(meal.title)}</h2>
      ${drinkLine(meal)}
      ${featured ? '<span class="open-label">Открыть рецепт</span>' : ''}
    </div>
  </a>`;
}

function menu() {
  const today = localDay();
  const day = data.days.find(d => d.date === selected);
  const when = selected === today ? 'Сегодня' : upperFirst(weekday(selected, 'long'));
  const current = data.days.some(d => d.date === today);
  const focus = selected === today ? new Date().toLocaleTimeString('ru', { hour: '2-digit', timeZone: 'Europe/Moscow' }) : 0;
  const slot = focus < 11 ? 'Завтрак' : focus < 15 ? 'Обед' : focus < 18 ? 'Перекус' : 'Ужин';
  const first = day.meals.find(m => m.slot === slot) || day.meals[0];
  const rest = day.meals.filter(m => m !== first);
  root.innerHTML = `<div class="title-line">
      <h1>${when}<span>, ${shortDate(selected)}</span></h1>
      ${current && selected !== today ? '<button data-today class="plain">Сегодня</button>' : ''}
    </div>
    ${!current ? `<p class="hint">Показано меню за ${asDate(selected).getFullYear()} год. На сегодня плана пока нет.</p>` : ''}
    <div class="days" role="group" aria-label="Дни меню">
      ${data.days.map(d => `<button data-day="${d.date}" aria-pressed="${d.date === selected}" aria-label="${weekday(d.date, 'long')}, ${shortDate(d.date)}" ${today === d.date ? 'aria-current="date"' : ''}>
         <span>${weekday(d.date, 'short')}</span><strong>${Number(d.date.slice(-2))}</strong>
       </button>`).join('')}
    </div>
    <div class="meals">${card(first, true)}<div class="other">${rest.map(m => card(m)).join('')}</div></div>`;
}

function cookbook() {
  root.innerHTML = `<h1>Все рецепты</h1>
    <label class="search">${icon('search')}<input type="search" aria-label="Поиск по названию или продукту" placeholder="Название или продукт" value="${esc(search)}"></label>
    <div class="filters">${['', ...Object.keys(slotIcon)].map(name => `<button class="plain" data-filter="${name}" aria-pressed="${filter === name}">${name || 'Все'}</button>`).join('')}</div>
    <div id="results"></div>`;
  root.querySelector('input').oninput = e => { search = e.target.value; results(); };
  results();
}

function results() {
  const meals = recipes.filter(m => (!filter || m.slot === filter)
    && norm([m.title, ...m.ingredients.map(x => x[0])].join(' ')).includes(norm(search)));
  document.getElementById('results').innerHTML = meals.length ? meals.map(m => card(m)).join('') :
    '<div><p>Таких рецептов нет.</p><button class="plain" data-clear>Сбросить поиск</button></div>';
}

function tick(key, label, cls = '') {
  return `<label class="tick ${cls}"><input type="checkbox" data-mark="${esc(key)}" ${checked(key) ? 'checked' : ''}>
    <span class="box">${icon('check')}</span><span>${label}</span></label>`;
}
const stepKey = (meal, i) => [meal.date, meal.id, i, meal.steps[i]].join('/');
function detail(meal) {
  document.title = meal.title + ' · Что поесть';
  root.innerHTML = `<div class="recipe-actions">
      <button class="plain" data-back>${icon('close')}Закрыть</button>
      <button class="plain" data-link>${icon('copy')}Ссылка на рецепт</button>
    </div><article class="recipe">
      <div class="intro">
        <img src="${esc(meal.photo)}" alt="${esc(meal.title)}" width="600" height="450">
        <div class="meta"><span class="slot">${icon(slotIcon[meal.slot])}${esc(meal.slot)}</span>
          <span>${icon('calendar')}${shortDate(meal.date)}</span><span>${icon('time')}${meal.minutes} мин</span></div>
        <h1>${esc(meal.title)}</h1>
        ${drinkLine(meal)}
        <section><h2>На одну порцию</h2>
          <dl>${meal.ingredients.map(([name, qty]) => `<div><dt>${esc(name)}</dt><dd>${esc(qty)}</dd></div>`).join('')}</dl>
          ${meal.optional ? `<p class="hint">${meal.optional.startsWith('Без ') ? 'Можно приготовить ' : 'По желанию добавить '}${esc(meal.optional[0].toLowerCase() + meal.optional.slice(1))}.</p>` : ''}
        </section>
      </div>
      <section class="steps"><div class="title-line"><h2>Как готовить</h2><span id="count"></span></div>
        ${meal.steps.map((text, i) => tick(stepKey(meal, i), `<b>Шаг ${i+1}</b>${esc(text)}`, 'step')).join('')}
        ${meal.tip ? `<aside><b>Совет</b>${esc(meal.tip)}</aside>` : ''}
        <button data-reset class="plain">Сбросить шаги</button>
      </section>
    </article>`;
  progress();
}

function shopping() {
  root.innerHTML = `<div class="shopping"><h1>Покупки</h1>
    <p class="hint">Список к меню до ${shortDate(data.days.at(-1).date)}. Отметки сохраняются на этом устройстве.</p>
    <section><div class="title-line"><h2>Купить</h2><span id="count"></span></div>
      ${data.shopping.map(item => tick(shoppingKey(item), `<strong>${esc(item.name)}</strong><b>${esc(item.qty)}</b>${item.note ? `<small>${esc(item.note)}</small>` : ''}`, 'product')).join('') || '<p>По меню всё есть.</p>'}
    </section>
    ${data.checks.length ? `<section><h2>Проверить дома</h2>${data.checks.map(text => tick(checkKey(text), esc(text))).join('')}</section>` : ''}
    <div class="actions"><button class="primary" data-list>${icon('copy')}Скопировать список</button>
      <button class="plain" data-reset>Сбросить отметки</button></div></div>`;
  progress();
}
function progress() {
  const count = document.getElementById('count');
  const ticks = [...root.querySelectorAll('.product input, .step input')];
  if (count) count.textContent = ticks.length ? ticks.filter(t => t.checked).length + ' из ' + ticks.length : '';
  const reset = root.querySelector('[data-reset]');
  if (reset) reset.hidden = !root.querySelector('input:checked');
  const list = root.querySelector('[data-list]');
  if (list) {
    list.disabled = !root.querySelector('input:not(:checked)');
    renderNav('shopping');
  }
}
function copyList() {
  const lines = remaining().map(item => item.name + ' · ' + item.qty + (item.note ? ' (' + item.note + ')' : ''));
  const checks = data.checks.filter(text => !checked(checkKey(text)));
  if (checks.length) lines.push('Проверить дома', ...checks);
  copy(lines.join('\n'));
}

function route(previous) {
  const y = previous ? scrollY : history.state?.scroll || 0;
  if (!previous) document.getElementById('notice').textContent = '';
  const [section, rid] = location.hash.slice(1).split('/');
  const meal = section === 'recipe' && recipes.find(m => encodeURIComponent(m.id) === rid);
  renderNav(meal ? history.state?.from || 'menu' : section === 'recipes' || section === 'shopping' ? section : 'menu');
  if (previous) {
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    if (section === 'shopping') {
      if (previous.days[0].date === data.days[0].date && previous.days.at(-1).date === data.days.at(-1).date
        && same(previous.shopping, data.shopping) && same(previous.checks, data.checks)) return;
    } else if (same(previous.days, data.days)) return;
  }
  document.title = 'Что поесть';
  if (meal) detail(meal);
  else if (previous && section === 'recipes' && root.querySelector('#results')) results();
  else if (section === 'recipes') cookbook();
  else if (section === 'shopping') shopping();
  else menu();
  if (!previous) root.focus({ preventScroll: true });
  window.scrollTo(0, y);
}

root.addEventListener('change', event => {
  const key = event.target.dataset.mark;
  if (!key) return;
  mark(key, event.target.checked);
  progress();
});
root.addEventListener('click', event => {
  const target = event.target.closest('button, a.card');
  if (!target) return;
  const d = target.dataset;
  if (target.matches('a.card')) {
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    history.replaceState({ scroll: scrollY }, '');
    history.pushState({ from: location.hash === '#recipes' ? 'recipes' : 'menu' }, '', target.href);
    route();
  } else if (d.day || 'today' in d) {
    selected = d.day || localDay();
    menu();
    root.querySelector('[aria-pressed=true]').focus({ preventScroll: true });
  } else if ('filter' in d || 'clear' in d) {
    filter = d.filter || '';
    if ('clear' in d) search = '';
    cookbook();
    root.querySelector('[aria-pressed=true]').focus({ preventScroll: true });
  } else if ('back' in d) {
    if (history.state?.from) history.back();
    else location.hash = 'menu';
  } else if ('link' in d) copy(location.href);
  else if ('list' in d) copyList();
  else if ('reset' in d) {
    for (const input of root.querySelectorAll('input:checked')) {
      mark(input.dataset.mark, false);
      input.checked = false;
    }
    progress();
  } else if ('reload' in d) location.reload();
});

let loading = false;
async function refresh() {
  if (loading || document.hidden && data) return;
  loading = true;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch('menu.json?t=' + Date.now(), { cache: 'no-store', signal: controller.signal });
    if (!response.ok) throw new Error();
    const next = await response.json();
    if (!next.days?.length || !Array.isArray(next.shopping) || !Array.isArray(next.checks)
      || !Number.isFinite(Date.parse(next.updatedAt))) throw new Error();
    // Offline fallback can return an older version while a new cache installs.
    if (data && next.updatedAt <= data.updatedAt) return;
    const previous = data;
    recipes = next.days.flatMap(d => d.meals.map(m => ({ ...m, date: d.date })));
    data = next;
    restoreChecklist();
    if (!data.days.some(d => d.date === selected)) {
      selected = data.days.find(d => d.date === localDay())?.date || data.days.at(-1).date;
    }
    const updated = new Date(data.updatedAt).toLocaleString('ru', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' });
    document.getElementById('stamp').textContent = 'Обновлено ' + updated;
    route(previous);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js?v=' + encodeURIComponent(data.updatedAt), { scope: './' })
        .catch(() => { /* Keep the online menu available when storage is disabled. */ });
    }
  } catch {
    if (!data) root.innerHTML = '<p>Не удалось загрузить меню. Проверь подключение к интернету.</p><button data-reload class="primary">Повторить</button>';
  } finally {
    clearTimeout(timer);
    loading = false;
  }
}
history.scrollRestoration = 'manual';
window.addEventListener('popstate', () => { if (data) route(); });
window.addEventListener('focus', refresh);
window.addEventListener('online', refresh);
document.addEventListener('visibilitychange', refresh);
setInterval(refresh, 60000);
refresh();
