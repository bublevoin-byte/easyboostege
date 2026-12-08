import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { WebSocketServer } from 'ws';
import { availablePort, chromeExecutable, createActiveSubscriptionPage, stopProcess, waitForReady } from './browser-server-harness.js';

const projectDirectory = fileURLToPath(new URL('..', import.meta.url));
const username = 'asya-voice-browser-user', jwtSecret = 'asya-voice-browser-secret-only-for-test';
let browser, child, temporaryDirectory, providerServer, providerWss;
const providerFrames = [], providerSockets = new Set();
try {
  temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'asya-voice-browser-'));
  const dataFile = path.join(temporaryDirectory, 'data.json'), instant = Date.now();
  await fs.writeFile(dataFile, JSON.stringify({
    users: { [username]: { created: instant, sub_until: instant + 86400000, privacy_consent: {
      text_processing: true, voice_processing: true, policy_version: '2026-08-26-vk-id-v1', updated_at: new Date(instant).toISOString(),
    } } }, progress: { [username]: {} },
    subscription_entitlements: { [username]: { voice_tutor: { starts_at: new Date(instant - 1000).toISOString(), ends_at: new Date(instant + 86400000).toISOString() } } },
  }));
  providerServer = http.createServer(); providerWss = new WebSocketServer({ server: providerServer });
  providerWss.on('connection', socket => {
    providerSockets.add(socket); socket.on('close', () => providerSockets.delete(socket));
    let turn = 0;
    function reply() {
      turn++; const id = `browser-response-${turn}`, item = `browser-item-${turn}`;
      const events = [
        { type: 'input_audio_buffer.speech_started' }, { type: 'input_audio_buffer.speech_stopped' },
        { type: 'response.created', response: { id } },
        { type: 'response.output_item.added', response_id: id, item: { id: item, type: 'message', role: 'assistant' } },
        { type: 'response.output_audio_transcript.delta', response_id: id, delta: turn === 1 ? 'Hello! What do you enjoy reading?' : 'I enjoy books too. What is your favourite story?' },
      ];
      // A short PCM tone exercises actual AudioBuffer playback, without a paid provider.
      const pcm = Buffer.alloc(12000);
      for (let sample = 0; sample < 6000; sample++) pcm.writeInt16LE(Math.round(Math.sin(sample * 2 * Math.PI * 440 / 24000) * 1200), sample * 2);
      events.push({ type: 'response.output_audio.delta', response_id: id, delta: pcm.toString('base64') });
      events.push({ type: 'response.output_item.done', response_id: id, item: { id: item } }, { type: 'response.done', response: { id } });
      for (const event of events) socket.send(JSON.stringify(event));
    }
    socket.on('message', data => {
      const event = JSON.parse(data.toString());
      providerFrames.push(event.type === 'input_audio_buffer.append' ? { type: event.type, bytes: Buffer.from(event.audio, 'base64').length } : event);
      if (event.type === 'session.update') socket.send(JSON.stringify({ type: 'session.updated' }));
      else if (event.type === 'input_audio_buffer.append' && !turn) reply();
      else if (event.type === 'response.create') reply();
    });
  });
  await new Promise(resolve => providerServer.listen(0, '127.0.0.1', resolve));
  const port = await availablePort(), baseUrl = `http://127.0.0.1:${port}`, output = [];
  child = spawn(process.execPath, ['server.js'], {
    cwd: projectDirectory, env: { ...process.env, NODE_ENV: 'test', PORT: String(port), APP_URL: baseUrl,
      DATABASE_PROVIDER: 'file', DATA_FILE: dataFile, JWT_SECRET: jwtSecret, TELEGRAM_BOT_TOKEN: '', ADMIN_TELEGRAM_ID: '',
      XAI_ENABLED: 'true', XAI_API_KEY: 'fake-provider-key-not-a-secret', GROQ_ENABLED: 'false',
      XAI_VOICE_MODEL: 'grok-voice-think-fast-2.0', XAI_VOICE_NAME: 'ara',
      XAI_VOICE_REALTIME_URL: `ws://127.0.0.1:${providerServer.address().port}/v1/realtime`,
      VOICE_TUTOR_ENABLED: 'true', VOICE_TUTOR_COST_KILL_SWITCH: 'false', VOICE_TUTOR_REQUIRE_ZDR: 'false',
      ADAPTIVE_LEARNING_ENABLED: 'false', SPEAKING_PRONUNCIATION_ENABLED: 'false',
    }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', chunk => output.push(chunk.toString())); child.stderr.on('data', chunk => output.push(chunk.toString()));
  await waitForReady(baseUrl, child, output);
  browser = await chromium.launch({ headless: true, executablePath: await chromeExecutable(), args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const { page, context } = await createActiveSubscriptionPage(browser, { baseUrl, username, jwtSecret,
    contextOptions: { viewport: { width: 375, height: 812 }, reducedMotion: 'reduce', serviceWorkers: 'block' } });
  await context.addInitScript(() => {
    window.__asyaAudioStarts = 0; window.__asyaMicTracks = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) { window.__asyaAudioStarts++; return start.apply(this, args); };
    const getUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (...args) => { const stream = await getUserMedia(...args); window.__asyaMicTracks.push(...stream.getTracks()); return stream; };
  });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto(baseUrl, { waitUntil: 'networkidle' }); await page.locator('#scr1.on').waitFor({ state: 'visible' });
  if (await page.locator('#privacySheet.open').count()) await page.locator('#privacyClose').click();
  await page.getByRole('button', { name: 'Открыть Асю' }).click();
  await page.waitForFunction(() => !document.getElementById('asya-microphone').disabled);
  assert.equal(await page.evaluate(() => window.__asyaMicTracks.length), 0, 'preflight does not request a microphone');
  await page.locator('#asya-microphone').click();
  await page.waitForFunction(() => document.getElementById('asya-transcript').textContent.includes('What do you enjoy reading?'), { timeout: 10000 });
  await page.waitForFunction(() => document.getElementById('asya-state').dataset.state === 'listening');
  await page.locator('#asya-input').fill('I enjoy books.'); await page.locator('#asya-input').press('Enter');
  await page.waitForFunction(() => document.getElementById('asya-transcript').textContent.includes('favourite story?'));
  await page.waitForFunction(() => window.__asyaAudioStarts >= 2);
  const microphoneCount = await page.evaluate(() => window.__asyaMicTracks.length);
  assert.equal(microphoneCount, 1);
  assert.equal(providerFrames.some(event => event.type === 'conversation.item.create' && event.item.content[0].text === 'I enjoy books.'), true);
  const artifactDirectory = path.join(projectDirectory, '.scratch', 'asya-conversation'); await fs.mkdir(artifactDirectory, { recursive: true });
  await page.screenshot({ path: path.join(artifactDirectory, 'conversation-mobile.png'), fullPage: false });
  await page.setViewportSize({ width: 844, height: 390 });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const landscape = await page.evaluate(() => {
    const root = document.getElementById('asya-assistant');
    return { noteWidth: root.querySelector('.asya-assistant__note').getBoundingClientRect().width,
      presenceWidth: root.querySelector('.asya-assistant__presence').getBoundingClientRect().width,
      overflow: document.documentElement.scrollWidth > innerWidth };
  });
  assert.ok(landscape.noteWidth >= 240 && Math.abs(landscape.noteWidth - landscape.presenceWidth) <= 2,
    'hidden landscape portrait must let the status fill its allocated panel column, not an 80px portrait column');
  assert.equal(landscape.overflow, false);
  await page.screenshot({ path: path.join(artifactDirectory, 'conversation-landscape.png'), fullPage: false });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.screenshot({ path: path.join(artifactDirectory, 'conversation-desktop.png'), fullPage: false });
  await page.locator('#asya-close').click();
  await page.waitForFunction(() => window.__asyaMicTracks.every(track => track.readyState === 'ended'));
  await page.waitForFunction(() => document.getElementById('asya-transcript').textContent === '');
  assert.deepEqual(errors, []);
  const stored = JSON.parse(await fs.readFile(dataFile, 'utf8'));
  assert.equal(stored.voice_tutor_sessions.length, 1); assert.equal(stored.voice_tutor_sessions[0].session_kind, 'conversation');
  assert.equal(stored.voice_tutor_sessions[0].capsule, null);
  assert.equal(JSON.stringify(stored).includes('I enjoy books'), false);
  console.log('Asya conversation Chromium E2E passed: Today → preflight → deliberate microphone → PCM playback → typed follow-up → second playback → immediate stop; local fake provider only.');
} finally {
  if (browser) await browser.close(); await stopProcess(child);
  for (const socket of providerSockets) socket.terminate();
  if (providerWss) await new Promise(resolve => providerWss.close(resolve));
  if (providerServer) await new Promise(resolve => providerServer.close(resolve));
  if (temporaryDirectory) await fs.rm(temporaryDirectory, { recursive: true, force: true });
}
