// Settings: profile details (shared with Grevstation), username, RetroAchievements and your friend code.
import { api } from '../api.js';
import { h, avatar, toast, confirmSheet } from '../ui.js';

export async function render(container, ctx) {
  document.title = 'Settings · Grev.dad';
  const [{ profile }, ra] = await Promise.all([api('/api/v2/profiles/me'), api('/api/v2/profile/retroachievements').catch(() => ({ retroAchievements: null }))]);
  container.append(
    h('header', { class: 'page-head' }, h('div', {}, h('p', { class: 'eyebrow', text: 'Settings' }), h('h1', { text: 'Settings' }))),
    h('div', { class: 'grid-2', style: { alignItems: 'start' } },
      h('div', { class: 'stack' }, identityPanel(profile, ctx), cardPanel(ctx)),
      h('div', { class: 'stack' }, accountPanel(ctx), lookPanel(), retroPanel(ra.retroAchievements), friendCodePanel(ctx))));
}

// The same fields, names and limits as Grevstation's Edit Profile. When an account is linked these
// are one shared profile: a change here reaches Grevstation on its next sync, and the other way round.
function identityPanel(profile, ctx) {
  const card = profile.card ?? {};
  const field = (label, control, help) => h('label', { class: 'field' }, label, control, help ? h('small', { text: help }) : null);
  const displayName = h('input', { name: 'displayName', maxlength: 50, required: true, value: profile.displayName });
  const headline = h('input', { name: 'headline', maxlength: 60, value: card.headline ?? '' });
  const bio = h('textarea', { name: 'bio', maxlength: 800, rows: 5 }); bio.value = card.bio ?? '';
  const media = { avatarMedia: card.avatarMedia ?? null, coverMedia: card.coverMedia ?? null };
  const changed = new Set();
  const preview = h('div', { class: 'row' });
  const drawPreview = () => preview.replaceChildren(avatar({ displayName: displayName.value, avatarMedia: media.avatarMedia }, 'lg'),
    h('div', { class: 'stack', style: { gap: '6px' } },
      picker('Choose photo', (url) => { media.avatarMedia = url; changed.add('avatarMedia'); drawPreview(); }),
      media.avatarMedia ? h('button', { class: 'btn sm ghost', type: 'button', text: 'Remove photo', onclick: () => { media.avatarMedia = null; changed.add('avatarMedia'); drawPreview(); } }) : null));
  const cover = h('div', { class: 'cover-preview' });
  const drawCover = () => {
    cover.style.backgroundImage = media.coverMedia ? `url("${media.coverMedia}")` : '';
    cover.replaceChildren(h('div', { class: 'row' }, picker(media.coverMedia ? 'Change banner' : 'Choose banner', (url) => { media.coverMedia = url; changed.add('coverMedia'); drawCover(); }),
      media.coverMedia ? h('button', { class: 'btn sm ghost', type: 'button', text: 'Remove', onclick: () => { media.coverMedia = null; changed.add('coverMedia'); drawCover(); } }) : null));
  };
  drawPreview(); drawCover();
  const msg = h('p', { class: 'msg', role: 'status' });
  const form = h('form', { class: 'form' },
    field('Profile photo', preview), field('Banner', cover, 'Shown behind your profile card.'),
    field('Display name', displayName, 'Up to 50 characters. Your username does not change.'),
    field('Headline', headline, 'A short line under your name, up to 60 characters.'),
    field('About', bio, 'Up to 800 characters.'),
    msg, h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'submit', text: 'Save profile' }),
      h('a', { class: 'btn ghost', href: `/profile/${encodeURIComponent(profile.username)}`, text: 'View profile' })));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    msg.className = 'msg'; msg.textContent = 'Saving…';
    const body = { displayName: displayName.value, headline: headline.value, bio: bio.value };
    for (const key of changed) body[key] = media[key];
    try {
      await api('/api/v2/profile/identity', { method: 'PUT', body }); changed.clear();
      msg.className = 'msg ok'; msg.textContent = ctx.session.grevHome.linked ? 'Saved. Grevstation updates when you next open your profile there.' : 'Saved.';
      await ctx.refreshSession();
    } catch (error) { msg.className = 'msg bad'; msg.textContent = error.message; }
  });
  return h('section', { class: 'panel stack' }, h('div', {}, h('h2', { text: 'Profile' }),
    h('p', { class: 'muted small', text: 'What people see on your profile. When Grevstation is linked these are the same there: change them here or in Grevstation.' })), form);
}

// The profile card's options, exactly as Grevstation's Edit Profile offers them.
const CARD_KEYS = ['theme', 'frame', 'avatarShape', 'showUsername', 'showLevel', 'showXp', 'showPlaytime', 'showSessions', 'showStatus', 'statusMessage'];
function cardPanel(ctx) {
  const host = h('section', { class: 'panel stack' }, h('div', {}, h('h2', { text: 'Profile card' }), h('p', { class: 'muted small', text: 'How your card looks to others, here and in Grevstation.' })),
    h('div', { class: 'loading', style: { minHeight: '160px' } }));
  api('/api/v2/public-card').then(({ card }) => {
    const state = Object.fromEntries(CARD_KEYS.map(k => [k, card[k]]));
    const msg = h('p', { class: 'msg', role: 'status' });
    const choice = (label, key, options) => h('div', { class: 'field' }, label, h('div', { class: 'tg-presets', role: 'group', 'aria-label': label },
      options.map(([value, text]) => {
        const b = h('button', { type: 'button', class: state[key] === value ? 'active' : '', 'aria-pressed': String(state[key] === value), text });
        b.addEventListener('click', () => { state[key] = value; b.parentElement.querySelectorAll('button').forEach(x => { const on = x === b; x.classList.toggle('active', on); x.setAttribute('aria-pressed', String(on)); }); });
        return b;
      })));
    const toggle = (key, label) => {
      const input = h('input', { type: 'checkbox', role: 'switch', checked: state[key] !== false });
      input.addEventListener('change', () => { state[key] = input.checked; });
      return h('label', { class: 'switch-row' }, h('span', { class: 'grow' }, h('strong', { text: label })), input, h('span', { class: 'switch', 'aria-hidden': 'true' }));
    };
    const save = h('button', { class: 'btn primary', type: 'button', text: 'Save card' });
    save.addEventListener('click', async () => {
      save.disabled = true; msg.className = 'msg'; msg.textContent = 'Saving…';
      try { await api('/api/v2/public-card', { method: 'PUT', body: { card: state } }); msg.className = 'msg ok'; msg.textContent = 'Card saved.'; }
      catch (error) { msg.className = 'msg bad'; msg.textContent = error.message; }
      finally { save.disabled = false; }
    });
    host.lastChild.replaceWith(h('div', { class: 'stack' },
      choice('Frame', 'frame', [['role', 'Role frame'], ['clean', 'Clean'], ['glow', 'Glow'], ['double', 'Double']]),
      choice('Photo shape', 'avatarShape', [['circle', 'Circle'], ['rounded', 'Rounded'], ['square', 'Square']]),
      h('div', { class: 'field' }, 'Show on my card', h('div', { class: 'list' },
        toggle('showUsername', 'Username'), toggle('showLevel', 'Level'), toggle('showXp', 'XP'),
        toggle('showPlaytime', 'Play time'), toggle('showSessions', 'Sessions'), toggle('showStatus', 'Status'))),
      msg, h('div', { class: 'row' }, save)));
  }).catch(error => host.lastChild.replaceWith(h('p', { class: 'msg bad', text: error.message })));
  return host;
}

function picker(label, onPick) {
  const input = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', hidden: true });
  const button = h('button', { class: 'btn sm', type: 'button', text: label, onclick: () => input.click() });
  input.addEventListener('change', async () => {
    const file = input.files?.[0]; if (!file) return;
    try { onPick(await shrink(file)); } catch (error) { toast(error.message); }
    input.value = '';
  });
  return h('span', {}, button, input);
}

async function shrink(file) {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error("That picture couldn't be read. Try a PNG or JPEG."); });
  const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  for (const q of [0.86, 0.74, 0.6, 0.48]) { const url = canvas.toDataURL('image/jpeg', q); if (url.length * 0.75 < 1_300_000) return url; }
  throw new Error('That picture is too large. Try a smaller one.');
}

function accountPanel(ctx) {
  const { user } = ctx.session;
  const username = h('input', { name: 'username', maxlength: 24, pattern: '[A-Za-z0-9_]{3,24}', value: user.username, autocomplete: 'username' });
  const msg = h('p', { class: 'msg', role: 'status' });
  const form = h('form', { class: 'form' }, h('label', { class: 'field' }, 'Username', username, h('small', { text: '3–24 letters, numbers or underscores.' })), msg,
    h('div', { class: 'row' }, h('button', { class: 'btn', type: 'submit', text: 'Change username' })));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (username.value.trim() === user.username) return;
    try { const r = await api('/api/account/username', { method: 'POST', body: { username: username.value.trim() } }); msg.className = 'msg ok'; msg.textContent = r.message || 'Username updated.'; await ctx.refreshSession(); }
    catch (error) { msg.className = 'msg bad'; msg.textContent = error.message; }
  });
  return h('section', { class: 'panel stack' }, h('div', {}, h('h2', { text: 'Account' }),
    h('p', { class: 'muted small' }, `Your grev.dad username. Grevstation's local usernames are separate and never change. Signed in as ${user.displayName}`, user.isVerified ? ' · verified' : '', user.isOwner ? ' · owner' : user.isAdmin ? ' · admin' : '')), form);
}

function retroPanel(initial) {
  const host = h('section', { class: 'panel stack' });
  const draw = (ra) => {
    const head = h('div', {}, h('h2', { text: 'RetroAchievements' }), h('p', { class: 'muted small', text: 'Show your points and recent unlocks with the RetroAchievements widget.' }));
    if (!ra) { host.replaceChildren(head, h('p', { class: 'muted', text: 'Unavailable right now.' })); return; }
    if (ra.linked) {
      host.replaceChildren(head, h('p', {}, 'Linked as ', h('strong', { text: ra.username })),
        h('div', { class: 'row' },
          h('button', { class: 'btn sm', type: 'button', text: 'Refresh', onclick: async () => { try { draw((await api('/api/v2/profile/retroachievements', { method: 'POST', body: {} })).retroAchievements); toast('Refreshed'); } catch (e) { toast(e.message); } } }),
          h('button', { class: 'btn sm ghost', type: 'button', text: 'Unlink', onclick: async () => { if (!await confirmSheet('Unlink RetroAchievements?', 'The widget will stop showing your points.', 'Unlink')) return; try { draw((await api('/api/v2/profile/retroachievements', { method: 'DELETE' })).retroAchievements); } catch (e) { toast(e.message); } } })));
      return;
    }
    const name = h('input', { name: 'username', maxlength: 40, placeholder: 'Your RetroAchievements username' });
    const msg = h('p', { class: 'msg bad', role: 'alert' });
    const form = h('form', { class: 'form' }, h('label', { class: 'field' }, 'Username', name), msg, h('div', { class: 'row' }, h('button', { class: 'btn', type: 'submit', text: 'Link' })));
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); msg.textContent = '';
      try { draw((await api('/api/v2/profile/retroachievements', { method: 'PUT', body: { username: name.value.trim() } })).retroAchievements); toast('RetroAchievements linked'); }
      catch (error) { msg.textContent = error.message; }
    });
    host.replaceChildren(head, ra.configured === false ? h('p', { class: 'muted small', text: 'RetroAchievements is not set up on grev.dad yet, so linking is unavailable.' }) : form);
  };
  draw(initial);
  return host;
}

function friendCodePanel(ctx) {
  const code = ctx.session.friendCode;
  const copy = h('button', { class: 'btn sm', type: 'button', text: 'Copy', onclick: async () => { try { await navigator.clipboard.writeText(code); toast('Friend code copied'); } catch { toast(code); } } });
  return h('section', { class: 'panel stack' }, h('div', {}, h('h2', { text: 'Friend code' }), h('p', { class: 'muted small', text: 'Share this so people can add you from grev.dad or Grevstation.' })),
    h('div', { class: 'row' }, h('span', { class: 'code', text: code || '—' }), code ? copy : null));
}

/** Visual effects (grev-ambient.js). Saved on this device and applied straight away. */
function lookPanel() {
  const fx = window.GrevEffects;
  if (!fx) return null;
  const prefs = fx.get();
  const pointerOk = fx.supportsPointerEffects();
  const toggle = (key, label, help, available = true, note = '') => {
    const input = h('input', { type: 'checkbox', role: 'switch', checked: prefs[key], disabled: !available });
    input.addEventListener('change', () => fx.set(key, input.checked));
    return h('label', { class: `switch-row${available ? '' : ' off'}` },
      h('span', { class: 'grow' }, h('strong', { text: label }), h('span', { text: available ? help : note })),
      input, h('span', { class: 'switch', 'aria-hidden': 'true' }));
  };
  return h('section', { class: 'panel stack' },
    h('div', {}, h('h2', { text: 'Look and feel' }), h('p', { class: 'muted small', text: 'Saved on this device.' })),
    h('div', { class: 'list' },
      toggle('background', 'Animated background', fx.reducedMotion ? 'Shown still, because your device asks for reduced motion.' : 'The drifting grid, glow and dots from the unlock screen, behind every page.'),
      toggle('cursor', 'Custom cursor', 'An arrow pointer in Grev.dad colours that glows over anything you can click.', pointerOk, 'Only available with a mouse or trackpad.'),
      toggle('trail', 'Cursor trail', 'A faint trail of dots behind the pointer.', pointerOk && !fx.reducedMotion,
        fx.reducedMotion ? 'Off, because your device asks for reduced motion.' : 'Only available with a mouse or trackpad.')));
}
