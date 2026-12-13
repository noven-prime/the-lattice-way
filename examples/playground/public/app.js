// The Lattice Way playground UI. Plain modules, no build step.
// Every call names the visitor's sandbox (x-sandbox) and the role to act as (x-role).

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const ROLE_RANK = { viewer: 0, editor: 1, admin: 2 };

const state = {
  sandbox: localStorage.getItem('lattice-playground-sandbox'),
  role: localStorage.getItem('lattice-playground-role') || 'editor',
  tab: location.hash.slice(1) || 'tasks',
  nextResetAt: null,
  actions: [],
};

// ---------------------------------------------------------------------------
// Transport

async function ensureSandbox(force = false) {
  if (state.sandbox && !force) return;
  const res = await fetch('/play/sandbox', { method: 'POST' });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error?.message || 'Could not start a sandbox.');
  state.sandbox = body.id;
  state.nextResetAt = new Date(body.nextResetAt);
  localStorage.setItem('lattice-playground-sandbox', body.id);
}

/** Call the playground. A sandbox that was wiped by the daily reset is replaced transparently. */
async function call(path, { method = 'GET', body } = {}, retried = false) {
  await ensureSandbox();
  const headers = { 'x-sandbox': state.sandbox, 'x-role': state.role };
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 410 && !retried) {
    await ensureSandbox(true);
    toast('Your sandbox was reset, so you have a fresh one.');
    return call(path, { method, body }, true);
  }
  return { status: res.status, ok: res.ok, data, headers };
}

// ---------------------------------------------------------------------------
// Small DOM helpers

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false)
      node.setAttribute(k, v === true ? '' : v);
  }
  for (const child of children.flat()) {
    if (child !== null && child !== undefined && child !== false)
      node.append(child instanceof Node ? child : String(child));
  }
  return node;
}

function json(value) {
  return JSON.stringify(value, null, 2);
}

function toast(message) {
  const t = el('div', { class: 'toast', role: 'status' }, message);
  document.body.append(t);
  setTimeout(() => t.remove(), 3500);
}

function showWire(method, path, headers, body, res) {
  const lines = [
    `${method} ${path}`,
    `x-sandbox: ${headers['x-sandbox']}`,
    `x-role: ${headers['x-role']}`,
    ...(body !== undefined ? ['', json(body)] : []),
    '',
    `← ${res.status}`,
    json(res.data),
  ];
  $('#wire').textContent = lines.join('\n');
  $('#wire').className = 'wire ' + (res.ok ? 'ok' : 'err');
}

// ---------------------------------------------------------------------------
// Header: role, reset countdown, new sandbox

function renderRole() {
  for (const b of $$('.role button')) {
    const on = b.dataset.role === state.role;
    b.setAttribute('aria-checked', on ? 'true' : 'false');
    b.classList.toggle('on', on);
  }
}

$$('.role button').forEach((b) =>
  b.addEventListener('click', () => {
    state.role = b.dataset.role;
    localStorage.setItem('lattice-playground-role', state.role);
    renderRole();
    renderMatrix();
    refreshTab();
  }),
);

function tickReset() {
  if (!state.nextResetAt) return;
  const ms = state.nextResetAt.getTime() - Date.now();
  if (ms <= 0) {
    $('#reset-in').textContent = 'Resetting…';
    return;
  }
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  $('#reset-in').textContent = `Resets in ${h}h ${String(m).padStart(2, '0')}m`;
}

$('#new-sandbox').addEventListener('click', async () => {
  if (state.sandbox)
    await fetch('/play/sandbox', {
      method: 'DELETE',
      headers: { 'x-sandbox': state.sandbox },
    }).catch(() => {});
  await ensureSandbox(true);
  $('#chat').replaceChildren();
  $('#trace').replaceChildren(
    el('li', { class: 'muted' }, 'Send a message to see each model turn and tool call.'),
  );
  toast('New, empty sandbox.');
  refreshTab();
});

// ---------------------------------------------------------------------------
// Tabs

function showTab(tab) {
  if (!$(`[data-panel="${tab}"]`)) tab = 'tasks';
  state.tab = tab;
  for (const b of $$('.tabs button'))
    b.setAttribute('aria-selected', b.dataset.tab === tab ? 'true' : 'false');
  for (const p of $$('.panel')) p.hidden = p.dataset.panel !== tab;
  if (location.hash.slice(1) !== tab) history.replaceState(null, '', `#${tab}`);
  refreshTab();
}

$$('.tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
window.addEventListener('hashchange', () => showTab(location.hash.slice(1)));

function refreshTab() {
  if (state.tab === 'tasks') loadTasks();
  if (state.tab === 'access') renderMatrix();
  if (state.tab === 'surfaces') loadTools();
  if (state.tab === 'assistant') loadBudget();
  if (state.tab === 'subs') loadSubs();
  if (state.tab === 'audit') loadAudit();
}

// ---------------------------------------------------------------------------
// Actions tab (HTTP surface)

async function api(action, body) {
  const path = `/api/tasks/${action}`;
  const res = await call(path, { method: 'POST', body });
  showWire('POST', path, res.headers, body, res);
  return res;
}

async function loadTasks() {
  const res = await call('/api/tasks/listTasks', { method: 'POST', body: {} });
  const list = $('#task-list');
  list.replaceChildren();
  if (!res.ok) {
    $('#task-empty').textContent = res.data.error?.message || 'Could not list tasks.';
    $('#task-empty').hidden = false;
    return;
  }
  const tasks = res.data.data.tasks;
  $('#task-empty').textContent = 'No tasks yet.';
  $('#task-empty').hidden = tasks.length > 0;
  for (const t of tasks) {
    list.append(
      el(
        'li',
        { class: t.done ? 'done' : '' },
        el('span', { class: 'check', 'aria-hidden': 'true' }, t.done ? '✓' : ''),
        el('span', { class: 'title' }, t.title),
        el('code', { class: 'id' }, t.id),
        el(
          'span',
          { class: 'acts' },
          t.done
            ? null
            : el(
                'button',
                {
                  type: 'button',
                  class: 'ghost small',
                  onclick: async () => {
                    await api('completeTask', { id: t.id });
                    loadTasks();
                  },
                },
                'Complete',
              ),
          el(
            'button',
            {
              type: 'button',
              class: 'ghost small danger',
              onclick: async () => {
                await api('deleteTask', { id: t.id });
                loadTasks();
              },
            },
            'Delete',
          ),
        ),
      ),
    );
  }
}

$('#task-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('#task-title');
  const title = input.value;
  input.value = '';
  const res = await api('createTask', { title });
  // Give the text back if the call failed, unless the visitor has typed something new.
  if (!res.ok && !input.value) input.value = title;
  loadTasks();
});

// ---------------------------------------------------------------------------
// Access tab

async function loadCatalog() {
  const res = await call('/api/actions');
  if (res.ok) state.actions = res.data.data.actions;
}

function renderMatrix() {
  const table = $('#matrix');
  if (!state.actions.length) return;
  const roles = ['viewer', 'editor', 'admin'];
  table.replaceChildren(
    el(
      'thead',
      {},
      el(
        'tr',
        {},
        el('th', {}, 'Action'),
        el('th', {}, 'Needs'),
        roles.map((r) => el('th', { class: r === state.role ? 'me' : '' }, r)),
      ),
    ),
    el(
      'tbody',
      {},
      state.actions.map((a) =>
        el(
          'tr',
          {},
          el('td', {}, el('code', {}, a.id), el('div', { class: 'muted' }, a.description)),
          el('td', {}, el('code', {}, a.requiredScope ?? '—')),
          roles.map((r) => {
            const ok = !a.requiredScope || ROLE_RANK[r] >= ROLE_RANK[a.requiredScope];
            return el(
              'td',
              { class: `cell ${ok ? 'yes' : 'no'} ${r === state.role ? 'me' : ''}` },
              ok ? 'allowed' : '403',
            );
          }),
        ),
      ),
    ),
  );
}

// ---------------------------------------------------------------------------
// Surfaces tab

$('#cli-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const line = $('#cli-line').value;
  const res = await call('/play/cli', { method: 'POST', body: { line } });
  const out = $('#cli-out');
  const text = res.ok ? res.data.output || '(no output)' : res.data.error?.message;
  out.append(
    el('div', { class: 'cmd' }, `$ lattice ${line}  [${state.role}]`),
    el('div', { class: res.ok && res.data.exitCode === 0 ? '' : 'err' }, text),
  );
  out.scrollTop = out.scrollHeight;
});

async function mcp(body) {
  const res = await call('/play/mcp', { method: 'POST', body });
  $('#mcp-out').textContent = res.ok
    ? `→ ${json(res.data.request)}\n\n← ${json(res.data.response)}`
    : json(res.data);
  $('#mcp-out').className =
    'wire ' + (res.ok && !res.data.response?.result?.isError ? 'ok' : 'err');
  return res;
}

$('#mcp-list').addEventListener('click', () => mcp({ method: 'tools/list' }));
$('#mcp-call').addEventListener('click', () => {
  let args;
  try {
    args = JSON.parse($('#mcp-args').value || '{}');
  } catch {
    toast('Arguments must be JSON.');
    return;
  }
  mcp({ method: 'tools/call', name: $('#mcp-tool').value, arguments: args });
});
$('#mcp-tool').addEventListener('change', () => {
  const samples = {
    lattice_tasks_createTask: '{"title":"Read the docs"}',
    lattice_tasks_listTasks: '{}',
    lattice_tasks_completeTask: '{"id":""}',
    lattice_tasks_deleteTask: '{"id":""}',
  };
  $('#mcp-args').value = samples[$('#mcp-tool').value] ?? '{}';
});

async function loadTools() {
  const res = await call(`/play/tools?format=${$('#tools-format').value}`);
  if (!res.ok) return;
  $('#tools-out').textContent = json(res.data.tools);
  const select = $('#mcp-tool');
  if (!select.options.length) {
    for (const a of state.actions) {
      const name = `lattice_${a.id.replace(/\./g, '_')}`;
      select.append(el('option', { value: name }, name));
    }
  }
}
$('#tools-format').addEventListener('change', loadTools);

// ---------------------------------------------------------------------------
// Assistant tab

function bubble(who, text) {
  const chat = $('#chat');
  chat.append(el('div', { class: `bubble ${who}` }, text));
  chat.scrollTop = chat.scrollHeight;
}

function renderTrace(trace) {
  const list = $('#trace');
  list.replaceChildren();
  for (const step of trace) {
    if (step.kind === 'model') {
      list.append(
        el(
          'li',
          { class: 'model' },
          el(
            'div',
            { class: 'step' },
            `Model turn ${step.turn}`,
            step.cached ? el('span', { class: 'tag' }, 'cache hit') : null,
            el('span', { class: 'muted' }, ` ${step.tokens} tokens`),
          ),
          step.toolCalls
            ? step.toolCalls.map((c) => el('pre', {}, `${c.name}(${JSON.stringify(c.input)})`))
            : el('pre', {}, step.text),
        ),
      );
    } else {
      list.append(
        el(
          'li',
          { class: `tool ${step.success ? 'ok' : 'err'}` },
          el(
            'div',
            { class: 'step' },
            `Tool ${step.name}`,
            el('span', { class: 'tag' }, step.success ? 'ok' : 'refused'),
          ),
          el('pre', {}, json(step.output)),
        ),
      );
    }
  }
}

function renderBudget(b) {
  if (!b) return;
  const pct = Math.min(100, Math.round((b.used / b.limit) * 100));
  $('#budget-bar').style.width = `${pct}%`;
  $('#budget-text').textContent =
    `Token budget: ${b.used.toLocaleString()} of ${b.limit.toLocaleString()} used today (enforced by the budget middleware).`;
}

async function loadBudget() {
  const res = await call('/play/assistant/budget');
  if (res.ok) renderBudget(res.data);
}

async function ask(prompt) {
  if (!prompt.trim()) return;
  bubble('me', `${prompt}  ·  as ${state.role}`);
  const res = await call('/play/assistant', { method: 'POST', body: { prompt } });
  if (!res.ok) {
    bubble('bot', res.data.error?.message || 'Something went wrong.');
    return;
  }
  bubble('bot', res.data.reply);
  renderTrace(res.data.trace);
  renderBudget(res.data.budget);
}

$('#chat-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('#chat-input');
  ask(input.value);
  input.value = '';
});
$$('#chips .chip').forEach((c) => c.addEventListener('click', () => ask(c.textContent)));

// ---------------------------------------------------------------------------
// Subscriptions tab

$('#sub-type').addEventListener('change', () => {
  const count = $('#sub-type').value === 'task-count-at-least';
  $('#sub-count-wrap').hidden = !count;
  $('#sub-match-wrap').hidden = count;
});

$('#sub-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const type = $('#sub-type').value;
  const condition =
    type === 'task-count-at-least'
      ? { type, count: Number($('#sub-count').value) }
      : { type, match: $('#sub-match').value };
  const exp = $('#sub-exp').value;
  const res = await call('/play/subscriptions', {
    method: 'POST',
    body: {
      condition,
      delivery: { mode: $('#sub-mode').value },
      expiration: exp === 'never' ? { type: 'never' } : { type: 'count', value: Number(exp) },
    },
  });
  if (!res.ok) toast(res.data.error?.message || 'Could not subscribe.');
  loadSubs();
});

function describe(sub) {
  const c = sub.condition;
  const what =
    c.type === 'task-count-at-least'
      ? `at least ${c.count} tasks`
      : `a task${c.match ? ` containing “${c.match}”` : ''} is completed`;
  const exp = sub.expiration.type === 'count' ? `, expires after ${sub.expiration.value}` : '';
  return `When ${what} · ${sub.delivery.mode}${exp} · fired ${sub.fireCount}×`;
}

async function loadSubs() {
  const res = await call('/play/subscriptions');
  if (!res.ok) return;
  const list = $('#sub-list');
  list.replaceChildren(
    ...(res.data.subscriptions.length
      ? res.data.subscriptions.map((s) =>
          el(
            'li',
            {},
            el('span', {}, describe(s)),
            el(
              'button',
              {
                type: 'button',
                class: 'ghost small',
                onclick: async () => {
                  await call(`/play/subscriptions/${s.id}`, { method: 'DELETE' });
                  loadSubs();
                },
              },
              'Remove',
            ),
          ),
        )
      : [el('li', { class: 'muted' }, 'None yet.')]),
  );
  $('#notes').replaceChildren(
    ...(res.data.notifications.length
      ? res.data.notifications.map((n) =>
          el('li', {}, el('time', {}, new Date(n.at).toLocaleTimeString()), ' ', n.message),
        )
      : [el('li', { class: 'muted' }, 'Nothing delivered yet.')]),
  );
}

// ---------------------------------------------------------------------------
// Audit tab

async function loadAudit() {
  const res = await call('/play/audit');
  if (!res.ok) return;
  const rows = res.data.entries.map((e) =>
    el(
      'tr',
      { class: e.success ? '' : 'err' },
      el('td', {}, new Date(e.timestamp).toLocaleTimeString()),
      el('td', {}, el('span', { class: `surface ${e.surface}` }, e.surface)),
      el('td', {}, e.userScope),
      el('td', {}, el('code', {}, e.actionId)),
      el('td', {}, e.success ? 'ok' : e.error || 'failed'),
      el('td', { class: 'num' }, e.duration),
    ),
  );
  $('#audit-rows').replaceChildren(
    ...(rows.length
      ? rows
      : [
          el(
            'tr',
            {},
            el('td', { colspan: '6', class: 'muted' }, 'No calls yet. Use any other tab.'),
          ),
        ]),
  );
}

// Subscriptions and the audit log change on their own, so refresh them while visible.
setInterval(() => {
  if (document.hidden) return;
  if (state.tab === 'subs') loadSubs();
  if (state.tab === 'audit') loadAudit();
}, 2000);

// ---------------------------------------------------------------------------
// Start

(async () => {
  renderRole();
  const status = await fetch('/play/status').then((r) => r.json());
  state.nextResetAt = new Date(status.nextResetAt);
  if (status.siteUrl) $('#site-link').href = status.siteUrl;
  tickReset();
  setInterval(tickReset, 30_000);
  try {
    await ensureSandbox();
    await loadCatalog();
  } catch (err) {
    toast(err.message);
  }
  showTab(state.tab);
})();
