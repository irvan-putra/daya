// Collects V8 coverage from a real headless Chrome over CDP, with no
// dependency beyond the browser itself: Node's global WebSocket speaks the
// DevTools protocol, and Chrome's DevToolsActivePort file says where to talk.
//
// Needs Node 22 or newer: the client is Node's global WebSocket, so there is
// no puppeteer or playwright dependency to install or keep current.
//
// Usage as a library:
//   const { collect } = require('./v8-coverage.cjs');
//   const result = await collect({ url, setup, beforeNavigate, workerCoverage, breakpoints });
// result is the coverage of every script served from the page's own origin, merged
// across every snapshot taken during the drive, plus the page's console errors.
//
// A navigation throws a compilation away: V8 reports one entry per script and, once
// the context that ran it is gone, nothing. So a page that reloads itself has to be
// measured in pieces. The drive gets a snapshot() it can call between phases, and
// breakpoints ({url, lineNumber}) pause a script at a line: the collector takes the
// coverage there and resumes, which is how a line that navigates away - a reload
// handler - is measured while the compilation that ran it still exists.
//
// beforeNavigate runs after the page session is set up and before the URL is
// loaded, which is where a script has to be injected for the page's own scripts
// to see it (Page.addScriptToEvaluateOnNewDocument).
//
// workerCoverage attaches to service workers as they start, because a worker
// does its install and activate work before any later attach can see it.
'use strict';

const { spawn } = require('node:child_process');
const { mkdtempSync, readFileSync, existsSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const CHROME =
  process.env.CHROME_PATH ||
  ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) =>
    existsSync(p)
  );

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForPort(userDataDir, timeoutMs = 20000) {
  const file = join(userDataDir, 'DevToolsActivePort');
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (existsSync(file)) {
      const [port, path] = readFileSync(file, 'utf8').split('\n');
      if (port && path) return { port: Number(port), path: path.trim() };
    }
    await sleep(50);
  }
  throw new Error('chrome did not write DevToolsActivePort');
}

// A tiny CDP client: send(method, params, sessionId) resolves with the result.
function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let nextId = 1;
  const pending = new Map();
  const events = [];
  const listeners = [];
  ws.addEventListener('message', (msg) => {
    const data = JSON.parse(msg.data);
    if (data.id && pending.has(data.id)) {
      const { resolve, reject } = pending.get(data.id);
      pending.delete(data.id);
      if (data.error) reject(new Error(`${data.error.message} (${data.error.code})`));
      else resolve(data.result);
      return;
    }
    if (data.method) {
      events.push(data);
      for (const listener of listeners) {
        if (listener.method !== data.method) continue;
        // Target.attachedToTarget already carries the child's own sessionId in its params;
        // any other event only says which session it came from in the envelope.
        const params =
          data.params && data.params.sessionId !== undefined
            ? data.params
            : { ...data.params, sessionId: data.sessionId };
        listener.handler(params);
      }
    }
  });
  const opened = new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', () => reject(new Error('cdp socket error')));
  });
  return {
    ws,
    opened,
    events,
    send(method, params = {}, sessionId) {
      const id = nextId++;
      const payload = { id, method, params };
      if (sessionId) payload.sessionId = sessionId;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify(payload));
      });
    },
    on(method, handler) {
      listeners.push({ method, handler });
    },
    async waitFor(method, timeoutMs = 20000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const seen = events.find((e) => e.method === method);
        if (seen) return seen;
        await sleep(25);
      }
      throw new Error(`timed out waiting for ${method}`);
    },
  };
}

// One entry per script URL, its ranges merged by offset with the highest count any
// compilation recorded: a range is covered if it ever ran, in any load of the page.
function mergeEntries(entries) {
  const byUrl = new Map();
  for (const entry of entries) {
    if (!entry || !entry.url) continue;
    let merged = byUrl.get(entry.url);
    if (!merged) {
      merged = { url: entry.url, scriptId: entry.scriptId, functions: [] };
      byUrl.set(entry.url, merged);
    }
    for (const fn of entry.functions || []) {
      const key = (f) => `${f.functionName}@${f.ranges.length ? f.ranges[0].startOffset : -1}`;
      let target = merged.functions.find((f) => key(f) === key(fn));
      if (!target) {
        target = { functionName: fn.functionName, isBlockCoverage: fn.isBlockCoverage, ranges: [] };
        merged.functions.push(target);
      }
      for (const range of fn.ranges) {
        const seen = target.ranges.find(
          (r) => r.startOffset === range.startOffset && r.endOffset === range.endOffset
        );
        if (seen) seen.count = Math.max(seen.count, range.count);
        else
          target.ranges.push({
            startOffset: range.startOffset,
            endOffset: range.endOffset,
            count: range.count,
          });
      }
    }
  }
  return [...byUrl.values()];
}

async function collect({
  url,
  setup,
  beforeNavigate,
  workerCoverage = false,
  settleMs = 1500,
  origin,
  chromeArgs = [],
  breakpoints = [],
}) {
  if (!CHROME) throw new Error('no chrome binary found; set CHROME_PATH');
  const userDataDir = mkdtempSync(join(tmpdir(), 'v8cov-'));
  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      // A hosted runner is not a desktop: Chrome's sandbox needs privileges the job does not have,
      // and a launch that dies there never writes DevToolsActivePort, which reads as "the harness
      // broke" rather than "the browser refused to start".
      '--no-sandbox',
      '--window-size=1280,900',
      ...chromeArgs,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  );
  let stderr = '';
  chrome.stderr.on('data', (d) => {
    stderr += d.toString();
  });

  let cdp;
  try {
    let port, path;
    try {
      ({ port, path } = await waitForPort(userDataDir));
    } catch (err) {
      // Chrome's own words are the only thing that says why it would not start. Without them the
      // error names the symptom and hides the cause.
      const said = stderr.trim().split('\n').slice(-3).join(' | ');
      throw new Error(`${err.message}${said ? `; chrome said: ${said}` : '; chrome said nothing'}`);
    }
    cdp = connect(`ws://127.0.0.1:${port}${path}`);
    await cdp.opened;

    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });

    const consoleErrors = [];
    const workerSessions = new Set();
    const workerErrors = [];
    cdp.on('Runtime.exceptionThrown', (params) => {
      if (params.sessionId && params.sessionId !== sessionId) return;
      consoleErrors.push(
        params.exceptionDetails?.exception?.description || params.exceptionDetails?.text
      );
    });

    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Profiler.enable', {}, sessionId);
    await cdp.send('Profiler.startPreciseCoverage', { callCount: true, detailed: true }, sessionId);

    // A service worker does its install and activate work before any later
    // attach can see it, so attach as it starts: the browser pauses each new
    // worker, coverage is switched on, and only then is it resumed.
    if (workerCoverage) {
      cdp.on('Target.attachedToTarget', async (params) => {
        if (params.targetInfo.type !== 'service_worker') return;
        try {
          await cdp.send('Profiler.enable', {}, params.sessionId);
          await cdp.send(
            'Profiler.startPreciseCoverage',
            { callCount: true, detailed: true },
            params.sessionId
          );
          workerSessions.add(params.sessionId);
        } catch (err) {
          workerErrors.push(`${params.targetInfo.url}: ${err.message}`);
        } finally {
          await cdp
            .send('Runtime.runIfWaitingForDebugger', {}, params.sessionId)
            .catch(() => {});
        }
      });
      await cdp.send('Target.setAutoAttach', {
        autoAttach: true,
        waitForDebuggerOnStart: true,
        flatten: true,
      });
    }

    // Every coverage entry taken so far. The page's counts are taken between phases
    // and at the end; a worker's are taken while it is still alive, because a worker
    // that has been replaced answers nothing.
    const taken = [];
    const snapshot = async () => {
      try {
        const page = await cdp.send('Profiler.takePreciseCoverage', {}, sessionId);
        taken.push(...page.result);
      } catch (err) {
        consoleErrors.push(`page coverage snapshot failed: ${err.message}`);
      }
      for (const workerSession of [...workerSessions]) {
        try {
          const worker = await cdp.send('Profiler.takePreciseCoverage', {}, workerSession);
          taken.push(...worker.result);
        } catch {
          // The worker this session belonged to is gone, so its coverage was taken
          // while it lived; a replaced worker is the normal case, not an error.
          workerSessions.delete(workerSession);
        }
      }
    };

    if (breakpoints.length) {
      // A page that reloads itself takes the compilation that ran the reload with it.
      // A breakpoint on that line pauses the page there instead: coverage is taken
      // while the compilation is alive, then the page carries on and reloads for real.
      await cdp.send('Debugger.enable', {}, sessionId);
      for (const point of breakpoints) {
        await cdp.send(
          'Debugger.setBreakpointByUrl',
          { url: point.url, lineNumber: point.lineNumber, columnNumber: 0 },
          sessionId
        );
      }
      cdp.on('Debugger.paused', async (params) => {
        if (params.sessionId && params.sessionId !== sessionId) return;
        await snapshot();
        await cdp
          .send('Debugger.resume', {}, sessionId)
          .catch((err) => consoleErrors.push(`could not resume after a coverage pause: ${err.message}`));
      });
    }

    if (beforeNavigate) await beforeNavigate({ cdp, sessionId, sleep });

    await cdp.send('Page.navigate', { url }, sessionId);
    await cdp.waitFor('Page.loadEventFired');
    await sleep(settleMs);
    if (setup) await setup({ cdp, sessionId, sleep, snapshot });

    await snapshot();
    await cdp.send('Profiler.stopPreciseCoverage', {}, sessionId);
    for (const workerSession of workerSessions) {
      await cdp.send('Profiler.stopPreciseCoverage', {}, workerSession).catch(() => {});
    }

    const want = origin ? new URL(origin).origin : new URL(url).origin;
    const scripts = mergeEntries(taken).filter((entry) => {
      if (!entry.url) return false;
      try {
        return new URL(entry.url).origin === want;
      } catch {
        return false;
      }
    });

    return { scripts, consoleErrors, workerErrors, chromeStderr: stderr };
  } finally {
    try {
      if (cdp) {
        await cdp.send('Browser.close').catch(() => {});
        cdp.ws.close();
      }
    } catch {
      /* closing best effort */
    }
    chrome.kill('SIGKILL');
    // Chrome is still writing its profile while it dies; a failed cleanup must
    // not turn a good collection into an error.
    try {
      rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      /* a leftover profile directory is not a result */
    }
  }
}

module.exports = { collect };
