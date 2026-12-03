// GrevOS: link Grev Home screens to this account, use their shared lists, and send YouTube videos to their YouTube Kitchen.
// A screen shows a code (Settings -> grev.dad on the screen); grev.dad/link?code=... opens this page with it filled in.
import { api } from '../api.js';
import { h, icon, ago, toast, confirmSheet } from '../ui.js';

const CODE_RE = /^[A-HJ-NP-Z2-9]{4}-?[A-HJ-NP-Z2-9]{4}$/i;

export async function render(container, ctx) {
  document.title = 'GrevOS · Grev.dad';
  const body = h('div', { class: 'stack' });
  container.append(
    h('header', { class: 'page-head' },
      h('div', {}, h('p', { class: 'eyebrow', text: 'GrevOS' }), h('h1', { text: 'Your Grev Home screens' }),
        h('p', { text: 'Link a Grev Home screen to your account, then use its lists and send it cooking videos from your phone.' })),
      h('a', { class: 'btn', href: '/projects/grevos' }, icon('download'), 'Get GrevOS')),
    body);

  const draw = async () => {
    const { devices } = await api('/api/grevos/devices');
    const panels = devices.map(d => devicePanel(d, draw));
    // The lists come first on a phone in a shop, unless a screen is being linked.
    if (devices.length && !new URLSearchParams(location.search).get('code')) { body.replaceChildren(...panels, linkPanel(draw)); return; }
    body.replaceChildren(linkPanel(draw), ...panels,
      devices.length ? '' : h('p', { class: 'empty', text: 'No screens linked yet. On the screen, open Settings → grev.dad and press “Link this screen”.' }));
  };
  await draw();
}

function linkPanel(redraw) {
  // Read from the address bar (not ctx.query), which is cleared once the code has been used.
  const fromLink = (new URLSearchParams(location.search).get('code') || '').trim().toUpperCase();
  const input = h('input', { type: 'text', name: 'code', placeholder: 'ABCD-2345', maxlength: '9', autocomplete: 'off', autocapitalize: 'characters', value: fromLink, spellcheck: 'false' });
  const result = h('div', { class: 'stack' });
  const panel = h('section', { class: 'panel raised stack' },
    h('div', { class: 'panel-head' }, h('h2', { text: 'Link a screen' })),
    h('p', { class: 'muted', text: 'Type the code shown on the screen.' }),
    h('form', { class: 'row', onsubmit: (e) => { e.preventDefault(); look(); } }, input, h('button', { class: 'btn primary', type: 'submit', text: 'Continue' })),
    result);

  async function look() {
    const code = input.value.trim().toUpperCase();
    if (!CODE_RE.test(code)) { toast('The code looks like ABCD-2345.'); return; }
    result.replaceChildren(h('p', { class: 'muted', text: 'Checking…' }));
    try {
      const { request } = await api(`/api/grevos/link/code/${encodeURIComponent(code)}`);
      result.replaceChildren(h('div', { class: 'panel stack grevos-request' },
        h('p', {}, 'Link ', h('strong', { text: request.deviceName }), request.household ? ` (${request.household})` : '', ' to your account?'),
        h('p', { class: 'muted', text: 'It will be able to show your name, share its family lists with your account and receive videos you send to it. You can remove it here at any time.' }),
        h('div', { class: 'row' },
          h('button', { class: 'btn accent', type: 'button', text: 'Link this screen', onclick: async () => {
            try { await api(`/api/grevos/link/code/${encodeURIComponent(code)}/approve`, { method: 'POST', body: {} }); toast('Linked. The screen updates in a few seconds.'); history.replaceState({}, '', '/grevos'); await redraw(); }
            catch (error) { toast(error.message); }
          } }),
          h('button', { class: 'btn ghost', type: 'button', text: 'Not my screen', onclick: async () => {
            try { await api(`/api/grevos/link/code/${encodeURIComponent(code)}/deny`, { method: 'POST', body: {} }); result.replaceChildren(h('p', { class: 'muted', text: 'Refused. Nothing was linked.' })); }
            catch (error) { toast(error.message); }
          } }))));
    } catch (error) {
      result.replaceChildren(h('p', { class: 'msg bad', text: error.message }));
    }
  }
  if (fromLink) queueMicrotask(look);
  return panel;
}

function listsPanel(device) {
  const panel = h('div', { class: 'stack' });
  const shown = new Map();
  let order = '';
  const load = async () => {
    const { lists } = await api(`/api/grevos/devices/${device.id}/lists`);
    for (const list of lists) {
      if (!shown.has(list.id)) shown.set(list.id, listView(device, list, !shown.size, load));
      shown.get(list.id).paint(list);
    }
    const now = lists.map(list => list.id).join();
    if (now !== order) panel.replaceChildren(...lists.map(list => shown.get(list.id).el));
    order = now;
  };
  load().catch(() => {});
  const timer = setInterval(() => {
    if (!panel.isConnected) clearInterval(timer);
    else if (!document.hidden) load().catch(() => {});
  }, 30000);
  return panel;
}

// One list. Painting it again changes only its items, so it never takes away what is being typed.
function listView(device, { id, name }, open, reload) {
  const add = h('input', { type: 'text', maxlength: '120', placeholder: 'Add something…', 'aria-label': `Add to ${name}`, autocomplete: 'off' });
  const change = async (body) => {
    let sent = true;
    try { await api(`/api/grevos/devices/${device.id}/send`, { method: 'POST', body: { kind: 'list', list: id, ...body } }); }
    catch (error) { sent = false; toast(error.message); }
    await reload().catch(error => toast(error.message));
    return sent;
  };
  const title = h('summary', {});
  const el = h('details', { class: 'grevos-list', open }, title,
    h('form', { class: 'row', onsubmit: async (e) => {
      e.preventDefault();
      const text = add.value.trim();
      if (!text) return;
      add.value = '';
      add.focus(); // ready for the next thing
      if (!(await change({ text })) && !add.value) add.value = text;
    } }, add, h('button', { class: 'btn', type: 'submit' }, icon('plus'), 'Add')));
  let items = [];
  const paint = (list) => {
    const left = list.items.filter(i => !i.done).length;
    title.replaceChildren(`${list.icon} ${list.name}`, h('span', { class: 'muted', text: left ? ` · ${left} left` : ' · all done' }));
    items.forEach(item => item.remove());
    items = list.items.map(item => h('label', { class: item.done ? 'done' : '' },
      // Just added here: it can be ticked once the screen has it, within a minute.
      h('input', { type: 'checkbox', checked: item.done, disabled: !item.id, onchange: (e) => change({ item: item.id, done: e.target.checked }) }), item.text));
    el.append(...items);
  };
  return { el, paint };
}

function devicePanel(device, redraw) {
  const link = h('input', { type: 'url', placeholder: 'https://www.youtube.com/watch?v=…', maxlength: '300', autocomplete: 'off' });
  const online = device.lastSeenAt && Date.now() / 1000 - device.lastSeenAt < 180;
  return h('section', { class: 'panel stack' },
    h('div', { class: 'panel-head row' },
      h('img', { src: '/app/projects/grev-home-icon.png', alt: '', width: 40, height: 40 }),
      h('div', { style: { flex: '1', minWidth: '0' } },
        h('h2', { text: device.name }),
        h('p', { class: 'muted', text: [device.household, online ? 'Online now' : device.lastSeenAt ? `Last seen ${ago(device.lastSeenAt)}` : 'Not seen yet', device.version ? `GrevOS ${device.version}` : null].filter(Boolean).join(' · ') })),
      h('button', { class: 'btn sm ghost', type: 'button', onclick: async () => {
        if (!(await confirmSheet('Remove this screen?', `${device.name} will no longer be linked to your account. You can link it again with a new code.`, 'Remove'))) return;
        try { await api(`/api/grevos/devices/${device.id}/remove`, { method: 'POST', body: {} }); toast('Removed'); await redraw(); } catch (error) { toast(error.message); }
      } }, icon('trash'), 'Remove')),
    listsPanel(device),
    h('form', { class: 'stack', onsubmit: async (e) => {
      e.preventDefault();
      if (!link.value.trim()) return;
      try { const r = await api(`/api/grevos/devices/${device.id}/send`, { method: 'POST', body: { kind: 'video', link: link.value.trim() } }); link.value = ''; toast(r.message); }
      catch (error) { toast(error.message); }
    } },
      h('label', { class: 'field' }, 'Send a YouTube video to its YouTube Kitchen', h('small', { text: 'Paste the link from the YouTube app (Share → Copy link).' }), link),
      h('div', { class: 'row' }, h('button', { class: 'btn accent', type: 'submit' }, icon('send'), 'Send to screen'))));
}
