// A rendezvous holds one HTTP request until the other device connects.
// Notes stay on the phone until the PC acknowledges a durable local write.
const utf8 = new TextEncoder();
const decode = new TextDecoder();
const bytes = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
const base64 = value => btoa(String.fromCharCode(...new Uint8Array(value)));
const keyType = { name: 'RSA-OAEP', hash: 'SHA-256' };
const hex = data => Array.from(new Uint8Array(data), n => n.toString(16).padStart(2, '0')).join('');

async function pipe(path, body, signal, ms = 13000) {
  const timeout = AbortSignal.timeout(ms);
  const response = await fetch('https://ppng.io/wte-' + path, {
    method: body === undefined ? 'GET' : 'POST', body, cache: 'no-store', credentials: 'omit',
    redirect: 'error', referrerPolicy: 'no-referrer', signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) throw new Error('Соединение прервано');
  const reader = response.body.getReader();
  let text = '';
  for (;;) {
    const {value, done} = await reader.read();
    if (done) return text.trim();
    text += decode.decode(value);
    if (text.length > 12000) {
      await reader.cancel();
      throw new Error('Сообщение слишком большое');
    }
  }
}

async function fingerprint(spki) {
  const digest = await crypto.subtle.digest('SHA-256', spki);
  return { path: 'answer-' + hex(digest).slice(0, 40),
    code: String(new DataView(digest).getUint32(0) % 100000000).padStart(8, '0') };
}

async function checkNumber(raw) {
  const hash = await crypto.subtle.digest('SHA-256', raw);
  return String(new DataView(hash).getUint32(4) % 10000).padStart(4, '0');
}

async function channel(key, direction) {
  const raw = bytes(key);
  const path = direction + '-' + hex(await crypto.subtle.digest('SHA-256', raw)).slice(0, 40);
  const aes = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  const options = iv => ({ name: 'AES-GCM', iv, additionalData: utf8.encode(path) });
  return {
    async send(value, signal) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = await crypto.subtle.encrypt(options(iv), aes, utf8.encode(JSON.stringify(value)));
      await pipe(path, base64(iv) + base64(data), signal);
    },
    async read(signal, ms) {
      const message = await pipe(path, undefined, signal, ms);
      const data = await crypto.subtle.decrypt(options(bytes(message.slice(0, 16))), aes, bytes(message.slice(16)));
      return JSON.parse(decode.decode(data));
    },
  };
}

export async function requestPair(code, showCheck, signal) {
  if (!/^\d{8}$/.test(code)) throw new Error('Введите 8 цифр с компьютера');
  const pub = bytes(await pipe('join-' + code, undefined, signal));
  const address = await fingerprint(pub);
  if (!pub.length || address.code !== code) throw new Error('Проверьте код на компьютере');
  const key = await crypto.subtle.importKey('spki', pub, keyType, false, ['encrypt']);
  if (key.algorithm.modulusLength !== 2048) throw new Error('Некорректный запрос');
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const wrapped = await crypto.subtle.encrypt(keyType, key, raw);
  await pipe(address.path, base64(wrapped), signal);
  showCheck(await checkNumber(raw));
  const answer = await (await channel(base64(raw), 'pair')).read(signal, 300000);
  if (answer !== 'paired') throw new Error('Подключение не подтверждено');
  return base64(raw);
}

// The desktop public key lasts for a single pairing. Its private key never leaves memory.
export async function offerPair() {
  const pair = await crypto.subtle.generateKey({
    ...keyType, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]),
  }, false, ['encrypt', 'decrypt']);
  const pub = await crypto.subtle.exportKey('spki', pair.publicKey);
  const { path, code } = await fingerprint(pub);
  return { code, async read(signal) {
    await pipe('join-' + code, base64(pub), signal, 300000);
    const message = await pipe(path, undefined, signal, 300000);
    const raw = await crypto.subtle.decrypt(keyType, pair.privateKey, bytes(message));
    if (raw.byteLength !== 32) throw new Error('Некорректный запрос');
    return { key: base64(raw), check: await checkNumber(raw) };
  } };
}

export async function confirmPair(key) {
  await (await channel(key, 'pair')).send('paired');
}

async function exchange(key, data) {
  const reply = crypto.randomUUID();
  await (await channel(key, 'in')).send({ ...data, reply });
  return (await channel(key, reply)).read();
}

export async function sendNote(key, note) {
  const result = await exchange(key, { note });
  if (result?.id !== note.id || !['received','done'].includes(result.status)) throw new Error('Нет подтверждения');
  return result.status;
}

export const receipts = (key, ids) => exchange(key, { ids });

export async function receiveRequest(key, signal) {
  const { reply, note, ids } = await (await channel(key, 'in')).read(signal, 100000);
  if (!/^[a-f0-9-]{36}$/.test(reply)) throw new Error('Нет адреса для ответа');
  return { note, ids, respond: async result => (await channel(key, reply)).send(result, signal) };
}
