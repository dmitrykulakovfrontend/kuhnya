import { requestPair, sendNote, receipts } from './transport.js';

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {
    $('#offline').hidden = false;
  });
}

const $ = selector => document.querySelector(selector);
const pairKey = 'kuhnya.notes.v1';
const prefix = pairKey + '.message.';
const draft = pairKey + '.draft';
const states = { queued: 'В очереди', received: 'Получено на ПК', done: 'Обработано' };
const examples = {
  ate: 'Например, половина порции гречки и кофе с молоком',
  out: 'Например, огурцы и газированная вода',
  other: 'Что важно запомнить?',
};
const labels = {};
const pad = n => String(n).padStart(2, '0');
const now = () => new Date().toTimeString().slice(0, 5);
function date(daysAgo) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-');
}
let key, pairing, checking, retryAt = Infinity;
let kind = 'ate', day = 0, fixedTime = false;
const storageError = 'Не удалось сохранить данные. Разреши хранение в браузере или освободи место.';
function warn(text = '') {
  $('#notice').textContent = text;
  $('#notice').hidden = !text;
}

$('#code').oninput = event => {
  const digits = event.target.value.replace(/\D/g, '').slice(0, 8);
  event.target.value = digits.replace(/^(\d{4})(\d)/, '$1 $2');
  $('#connect').disabled = digits.length !== 8;
};
$('#cancel').onclick = () => pairing?.abort();
$('#pair').onsubmit = async event => {
  event.preventDefault();
  const code = $('#code').value.replace(/\s/g, '');
  if (pairing || !/^\d{8}$/.test(code)) return;
  warn();
  pairing = new AbortController();
  $('#pair').hidden = true;
  $('#waiting').hidden = false;
  $('#prompt').textContent = 'Отправляю запрос…';
  $('#check').textContent = '';
  try {
    const secret = await requestPair(code, check => {
      $('#prompt').textContent = 'Сверь эти цифры с экраном компьютера. Если они совпадают, подтверди подключение на компьютере.';
      $('#check').textContent = String(check).padStart(4, '0');
    }, pairing.signal);
    if (pairing.signal.aborted) return;
    try { localStorage.setItem(pairKey, secret); }
    catch { return warn(storageError); }
    $('#code').value = '';
    openNotes(secret);
  } catch {
    if (!pairing.signal.aborted) warn('Не удалось подключиться. Проверь интернет и запроси новый код на компьютере.');
  } finally {
    pairing = null;
    $('#waiting').hidden = true;
    $('#pair').hidden = false;
  }
};

function updateForm() {
  for (const button of document.querySelectorAll('[data-kind]')) {
    button.setAttribute('aria-pressed', button.dataset.kind === kind);
  }
  for (const button of document.querySelectorAll('[data-day]')) {
    button.setAttribute('aria-pressed', Number(button.dataset.day) === day);
  }
  $('#text').placeholder = examples[kind];
  $('#count').textContent = $('#text').value.length + ' / 500';
  $('#send').disabled = !$('#text').value.trim() || !$('#time').value;
}
function saveDraft() {
  updateForm();
  $('#saved').textContent = '';
  try {
    const text = $('#text').value;
    if (!text) return localStorage.removeItem(draft);
    localStorage.setItem(draft, JSON.stringify({ text, kind, date:date(day), time:fixedTime ? $('#time').value : '' }));
    $('#saved').textContent = 'Черновик сохранён';
  } catch { warn(storageError); }
}
for (const button of document.querySelectorAll('[data-kind]')) {
  labels[button.dataset.kind] = button.textContent.trim();
  button.onclick = () => { kind = button.dataset.kind; saveDraft(); $('#text').focus(); };
}
for (const button of document.querySelectorAll('[data-day]')) {
  button.onclick = () => { day = Number(button.dataset.day); saveDraft(); };
}
$('#text').oninput = saveDraft;
$('#time').oninput = () => { fixedTime = true; saveDraft(); };
setInterval(() => {
  if (!fixedTime && document.activeElement !== $('#time')) $('#time').value = now();
}, 30000);

// Keep separate records so an acknowledgement cannot overwrite a newer note.
function records() {
  return Object.keys(localStorage).filter(k => k.startsWith(prefix))
    .map(k => JSON.parse(localStorage.getItem(k))).filter(Boolean)
    .sort((a,b) => b.note.createdAt - a.note.createdAt);
}
function store(row) {
  if (localStorage.getItem(pairKey) !== key) throw new Error('Подключение изменилось');
  const name = prefix + row.note.id;
  const old = JSON.parse(localStorage.getItem(name));
  const order = Object.keys(states);
  if (old && order.indexOf(old.status) > order.indexOf(row.status)) return;
  localStorage.setItem(name, JSON.stringify(row));
}
function element(tag, value, cls) {
  const el = document.createElement(tag);
  el.textContent = value;
  if (cls) el.className = cls;
  return el;
}
function historyList() {
  const list = records();
  $('#history').replaceChildren(...list.map(({note,status}) => {
    const item = document.createElement('article');
    item.dataset.status = status;
    const header = element('div', '', 'row');
    const stamp = note.date === date(0) ? 'Сегодня' : note.date === date(1) ? 'Вчера' : note.date.split('-').reverse().join('.');
    header.append(element('b', labels[note.kind]), element('time', stamp + ' · ' + note.time));
    const meta = element('div', '', 'meta');
    meta.append(element('span', states[status]));
    if (status === 'queued') {
      const retry = element('button', 'Повторить', 'link');
      retry.onclick = () => sync();
      meta.append(retry);
    }
    item.append(header, element('p', note.text), meta);
    return item;
  }));
  if (!list.length) $('#status').textContent = 'Здесь появятся твои заметки и статусы доставки.';
}

async function sync() {
  if (!key) return;
  if (checking) {
    await checking;
    return sync();
  }
  $('#refresh').disabled = true;
  checking = exchange().catch(() => warn(storageError));
  await checking;
  checking = null;
  $('#refresh').disabled = false;
}
async function exchange() {
  $('#status').textContent = '';
  const pending = records().filter(row => row.status !== 'done');
  retryAt = Infinity;
  if (!pending.length) return historyList();
  let failed = false;
  const previous = pending.filter(row => row.status === 'received');
  for (const row of pending.reverse()) {
    if (row.status === 'received') continue;
    if (localStorage.getItem(pairKey) !== key) return;
    if (navigator.onLine === false) { failed = true; break; }
    $('#status').textContent = 'Отправляю на компьютер…';
    try { row.status = await sendNote(key, row.note); }
    catch { failed = true; break; }
    store(row);
    historyList();
  }
  if (!failed && previous.length) {
    try {
      for (let i=0; i<previous.length; i+=100) {
        const replies = await receipts(key, previous.slice(i,i+100).map(row => row.note.id));
        for (const reply of replies) {
          const row = previous.find(item => item.note.id === reply.id);
          if (row && reply.status === 'done') store({ note: row.note, status: 'done' });
        }
      }
    } catch { failed = true; }
  }
  if (failed) retryAt = Date.now() + 60000;
  historyList();
  $('#status').textContent = failed
    ? 'Нет связи с компьютером. Заметки на телефоне. Повторю, пока страница открыта, или при следующем входе.' : '';
}

$('#compose').onsubmit = event => {
  event.preventDefault();
  const text = $('#text').value.trim();
  if (!text || text.length > 500) return;
  warn();
  try {
    const note = { id:crypto.randomUUID(), kind, text, date:date(day),
      time:fixedTime ? $('#time').value : now(), createdAt:Date.now() };
    store({ note, status:'queued' });
    $('#text').value = '';
    fixedTime = false;
    $('#time').value = now();
    day = 0;
    saveDraft();
    historyList();
    sync();
  } catch { warn(storageError); }
};
$('#refresh').onclick = () => sync();
$('#disconnect').onclick = () => {
  if (!confirm('Удалить подключение, историю и черновик с этого телефона? Заметки из очереди не будут доставлены. Для новой привязки отключи телефон и на компьютере.')) return;
  try {
    for (const row of records()) localStorage.removeItem(prefix + row.note.id);
    localStorage.removeItem(draft);
    localStorage.removeItem(pairKey);
    location.reload();
  } catch { warn(storageError); }
};

function openNotes(secret) {
  key = secret;
  $('#pairing').hidden = true;
  $('#notes').hidden = false;
  const saved = JSON.parse(localStorage.getItem(draft));
  if (saved) {
    kind = saved.kind;
    day = saved.date === date(1) ? 1 : 0;
    if (saved.date !== date(day)) warn('Восстановлен старый черновик. Проверь дату и время перед отправкой.');
    fixedTime = Boolean(saved.time);
    $('#text').value = saved.text;
  }
  $('#time').value = saved?.time || now();
  updateForm();
  historyList();
  sync();
}
window.addEventListener('online', () => sync());
window.addEventListener('storage', event => {
  if (event.key === pairKey || event.key === null) location.reload();
  else if (key && event.key.startsWith(prefix)) historyList();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) sync();
});
setInterval(() => {
  if (!document.hidden && !checking && Date.now() >= retryAt) sync();
}, 5000);
try {
  const secret = localStorage.getItem(pairKey);
  if (secret) openNotes(secret);
  else $('#pairing').hidden = false;
} catch { warn(storageError); }
