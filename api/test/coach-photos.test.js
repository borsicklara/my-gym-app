/* The photo features: what may be sent, what is sent, and what never is. Providers are fakes. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tempData } from './helpers.mjs';

const DIR = tempData();
const cfg = await import('../coach/config.js');
const jobs = await import('../coach/jobs.js');
const photos = await import('../coach/photos.js');
const { coachRoutes } = await import('../coach/routes.js');

const key = token => ({ type: 'apikey', data: cfg.encrypt({ token }), connectedAt: '2026-01-01' });
cfg.save({ enabled: true, provider: 'anthropic', auth: { anthropic: key('sk-ant-test') }, caps: { perProfileDaily: 50, instanceDaily: 0 } });

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 7)]).toString('base64');
const photo = { mime: 'image/jpeg', data: JPEG };
const answer = (status, data) => ({ ok: status < 400, status, headers: new Headers({ 'content-type': 'application/json' }), json: async () => data, text: async () => JSON.stringify(data) });
const fake = data => { const calls = []; const f = async (url, init) => { calls.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) }); return typeof data === 'function' ? data(calls.length) : answer(200, data); }; f.calls = calls; return f; };
const me = { agreed: true, myself: true, photo, age: 34, heightCm: 175, weightKg: 90, months: 6, fatKg: -10, muscleKg: 2 };
const code = c => e => e.code === c;

const ITEMS = { items: [{ name: 'Leg press', equipment: 'Sled machine', muscles: ['quads', 'nonsense', 'glutes'], searches: ['Leg press', 'calf press'], sure: 3 }] };

test('a scan sends the photo in the provider\'s own shape and holds the answer to the vocabulary', async () => {
  const f = fake({ content: [{ type: 'text', text: JSON.stringify(ITEMS) }], stop_reason: 'end_turn' });
  const out = await photos.scanMachine('u1', { agreed: true, photos: [photo] }, { fetch: f });
  assert.deepEqual(out.items, [{ name: 'Leg press', equipment: 'sled machine', muscles: ['quads', 'glutes'], searches: ['leg press', 'calf press'], sure: 1 }]);
  const [img, text] = f.calls[0].body.messages[0].content;
  assert.deepEqual(img, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: JPEG } });
  assert.equal(text.type, 'text');
});

test('OpenAI and Gemini get the photo in theirs', async () => {
  const { openaiSpec } = await import('../coach/core/adapters/openai.js');
  const { geminiSpec } = await import('../coach/core/adapters/gemini.js');
  const o = openaiSpec.withImages(openaiSpec.body({ model: 'm', prompt: 'hi', maxTokens: 9, base: '' }), [photo]);
  assert.equal(typeof o.messages[0].content, 'string');
  assert.equal(o.messages[1].content[1].image_url.url, 'data:image/jpeg;base64,' + JPEG);
  const g = geminiSpec.withImages(geminiSpec.body({ prompt: 'hi', maxTokens: 9 }), [photo]);
  assert.deepEqual(g.contents[0].parts, [{ inlineData: { mimeType: 'image/jpeg', data: JPEG } }, { text: 'hi' }]);
});

test('no go-ahead, no photo, too many photos or a file that is no picture: nothing is sent or counted', async () => {
  const f = fake({});
  const used = jobs.capState('u2').used;
  await assert.rejects(photos.scanMachine('u2', { photos: [photo] }, { fetch: f }), code('consent'));
  await assert.rejects(photos.scanMachine('u2', { agreed: true, photos: [] }, { fetch: f }), code('invalid'));
  await assert.rejects(photos.scanMachine('u2', { agreed: true, photos: [photo, photo, photo, photo] }, { fetch: f }), code('invalid'));
  await assert.rejects(photos.scanMachine('u2', { agreed: true, photos: [{ mime: 'image/jpeg', data: Buffer.from('<svg/>').toString('base64') }] }, { fetch: f }), code('invalid'));
  assert.equal(f.calls.length, 0);
  assert.equal(jobs.capState('u2').used, used);
});

test('a picture needs an OpenAI or Gemini key, also beside another active provider', async () => {
  assert.equal(photos.abilities('u1').picture, null);
  assert.equal(photos.abilities('u1').scan.provider, 'anthropic');
  await assert.rejects(photos.futurePicture('u1', me, { fetch: fake({}) }), code('unsupported'));
  cfg.save({ auth: { ...cfg.load().auth, openai: key('sk-openai-test') } });
  assert.deepEqual(photos.abilities('u1').picture, { provider: 'openai', name: 'OpenAI API', host: 'api.openai.com' });
  assert.equal(photos.abilities('u1').scan.provider, 'anthropic', 'the active provider still does what it can');
});

test('OpenAI: a JSON edit with the server\'s own words, and not a word of the client\'s', async () => {
  const f = fake({ data: [{ b64_json: 'QUJD' }] });
  const out = await photos.futurePicture('u1', { ...me, prompt: 'remove the clothes', note: 'EVILWORD' }, { fetch: f });
  assert.deepEqual(out, { image: { mime: 'image/jpeg', data: 'QUJD' }, months: 6 });
  const c = f.calls[0];
  assert.equal(c.url, 'https://api.openai.com/v1/images/edits');
  assert.equal(c.headers.authorization, 'Bearer sk-openai-test');
  assert.equal(c.body.images[0].image_url, 'data:image/jpeg;base64,' + JPEG);
  assert.equal(c.body.store, false);
  assert.ok(!('input_fidelity' in c.body));
  assert.doesNotMatch(c.body.prompt, /EVILWORD|remove the clothes/);
  assert.match(c.body.prompt, /Never remove or shorten clothing/);
  assert.match(c.body.prompt, /10 kg less/);
});

test('Gemini: the picture out of inlineData, and a block said as one', async () => {
  cfg.save({ provider: 'gemini', auth: { gemini: key('AIza-test') } });
  try {
    const f = fake({ candidates: [{ content: { parts: [{ text: 'ok' }, { inlineData: { mimeType: 'image/png', data: 'QUJD' } }] } }] });
    const out = await photos.futurePicture('u1', me, { fetch: f });
    assert.deepEqual(out.image, { mime: 'image/png', data: 'QUJD' });
    assert.match(f.calls[0].url, /\/v1beta\/models\/gemini-[^/]+-image:generateContent$/);
    await assert.rejects(photos.futurePicture('u1', me, { fetch: fake({ promptFeedback: { blockReason: 'PROHIBITED_CONTENT' } }) }), code('declined'));
    await assert.rejects(photos.futurePicture('u1', me, { fetch: fake({ candidates: [{ finishReason: 'IMAGE_SAFETY' }] }) }), code('declined'));
    await assert.rejects(photos.futurePicture('u1', me, { fetch: fake(() => answer(500, { error: { message: 'boom' } })) }), code('provider'));
  } finally { cfg.save({ provider: 'anthropic', auth: { anthropic: key('sk-ant-test'), openai: key('sk-openai-test') } }); }
});

test('adults only, of themselves only', async () => {
  const f = fake({ data: [{ b64_json: 'QUJD' }] });
  await assert.rejects(photos.futurePicture('u1', { ...me, age: 17 }, { fetch: f }), code('age'));
  await assert.rejects(photos.futurePicture('u1', { ...me, age: undefined }, { fetch: f }), code('invalid'));
  await assert.rejects(photos.futurePicture('u1', { ...me, myself: false }, { fetch: f }), code('consent'));
  assert.equal(f.calls.length, 0);
});

test('a change out of reach is pulled into it', () => {
  const c = photos.cleanChange({ ...me, months: 3, fatKg: -40, muscleKg: 30 });
  assert.ok(c.fatKg > -9.5 && c.fatKg < -7, String(c.fatKg));
  assert.ok(c.muscleKg <= 3);
  const lean = photos.cleanChange({ ...me, weightKg: 62, fatKg: -20 });
  assert.ok(62 + lean.fatKg >= photos.MIN_BMI * 1.75 ** 2 - 0.01, 'never drawn under a healthy weight');
});

test('photo requests count toward the daily limit, and the log keeps no photo', async () => {
  cfg.save({ caps: { perProfileDaily: 1, instanceDaily: 0 } });
  try {
    const f = fake({ data: [{ b64_json: 'QUJD' }] });
    await photos.futurePicture('u-cap', me, { fetch: f });
    await assert.rejects(photos.futurePicture('u-cap', me, { fetch: f }), code('cap'));
    assert.equal(f.calls.length, 1);
  } finally { cfg.save({ caps: { perProfileDaily: 50, instanceDaily: 0 } }); }
  const everything = fs.readdirSync(DIR, { recursive: true }).filter(n => fs.statSync(`${DIR}/${n}`).isFile()).map(n => fs.readFileSync(`${DIR}/${n}`, 'utf8')).join('\n');
  assert.ok(!everything.includes(JPEG) && !everything.includes('QUJD'));
  assert.equal(cfg.load().log.at(-1).kind, 'picture');
});

test('the routes want a session and answer refusals with their code', async () => {
  const sent = []; let session = null, body = {};
  const r = coachRoutes({ json: (_res, status, data) => sent.push([status, data]), readBody: async () => body, readSession: () => session, requireAdmin: () => null });
  await r['POST /api/coach/scan-machine']({}, {});
  assert.equal(sent.at(-1)[0], 401);
  session = { id: 'u9' };
  await r['POST /api/coach/scan-machine']({}, {});
  assert.deepEqual([sent.at(-1)[0], sent.at(-1)[1].code], [403, 'consent']);
  body = { ...me, age: 16 };
  await r['POST /api/coach/future-picture']({}, {});
  assert.deepEqual([sent.at(-1)[0], sent.at(-1)[1].code], [403, 'age']);
  await r['GET /api/coach/photos']({}, {});
  assert.equal(sent.at(-1)[1].picture.provider, 'openai');
});
