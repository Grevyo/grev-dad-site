// Projects: every Grev project in one place, with its downloads and GitHub links. Public: no sign-in needed.
// /projects lists them; /projects/<id> is one project's page. Release details come live from GitHub.
import { h, icon, bytes } from '../ui.js';

const GITHUB = 'https://github.com/';
const latest = (repo, asset) => `${GITHUB}${repo}/releases/latest/download/${asset}`;

export const PROJECTS = [
  {
    id: 'grevos',
    name: 'Grev Home / GrevOS',
    tagline: 'A family smart screen for the wall: calendar, chores, lists, meals, weather and timers.',
    logo: '/app/projects/grev-home-icon.png',
    repo: 'Grevyo/Grev-Home',
    platform: 'Surface Pro 7 first (other x86-64 touchscreen PCs later)',
    status: 'Early preview',
    about: [
      'GrevOS is the operating system: Debian 13 with the GrevOS boot screen, touch support for the Surface and the GrevOS Agent built in.',
      'Grev Home is the app on top: a lock screen with your family, a front page of tiles, a family calendar (with Google, Outlook and iCloud calendar links), shared lists, chores with points, a meal plan and kitchen timers.',
    ],
    downloads: [
      { label: 'Download GrevOS', note: 'USB installer image', asset: 'GrevOS-installer-amd64.iso', primary: true },
      { label: 'SHA256 checksum', note: 'to check the download', asset: 'GrevOS-installer-amd64.iso.sha256' },
    ],
    steps: [
      'Download the GrevOS installer above.',
      'Write it to a USB stick (2 GB or bigger) with Rufus (choose DD image mode if asked) or balenaEtcher.',
      'On a Surface: hold Volume Up while switching on to open the UEFI, set Secure Boot to None and put USB Storage first.',
      'Boot from the stick and choose “Install GrevOS (erases this device)”. Answer the Wi-Fi, admin password and “write changes” questions.',
      'The device restarts into Grev Home and walks you through setting up your family.',
    ],
    alternative: {
      title: 'Already running Debian 13?',
      text: 'Install Debian yourself (no desktop), then add Grev Home with one command:',
      code: 'curl -fLO https://github.com/Grevyo/Grev-Home/releases/latest/download/install.sh\nsudo bash install.sh',
    },
    links: [
      { label: 'Full install guide', href: `${GITHUB}Grevyo/Grev-Home/blob/main/docs/DEVICE_SETUP.md` },
      { label: 'Plan and stages', href: `${GITHUB}Grevyo/Grev-Home/blob/main/docs/PLAN.md` },
    ],
  },
  {
    id: 'grevstation',
    name: 'Grevstation',
    tagline: 'A controller-first console shell that turns a Windows PC into a games console.',
    logo: '/grevstation-logo.png',
    repo: 'Grevyo/Grevstation',
    platform: 'Windows 10 and 11',
    status: 'Available',
    about: [
      'Grevstation boots a gaming PC straight into a console-style shell you drive with a controller: your games, profiles, friends and cloud saves.',
      'Link it to your Grev.dad account to sync your profile and see your play activity here.',
    ],
    downloads: [
      { label: 'Download for Windows', note: 'Installer', asset: 'GrevstationSetup.exe', href: '/download/grevstation', primary: true },
    ],
    steps: [
      'Download GrevstationSetup.exe and run it. Grevstation updates itself after that.',
      'Sign in or link your Grev.dad account from the Grevstation page here.',
    ],
    links: [{ label: 'Your Grevstation connection', href: '/grev-home' }],
  },
  {
    id: 'grev-dad',
    name: 'Grev.dad',
    tagline: 'Accounts, profiles, friends, messages and cloud saves for the Grev family of apps.',
    logo: '/grev-dad-icon.png',
    repo: 'Grevyo/grev-dad-site',
    noReleases: true, // the site deploys from main, it has no downloads
    platform: 'Web',
    status: 'Live',
    about: ['The site you are on. It runs on Cloudflare and is shared by Grevstation and Grev Home.'],
    downloads: [],
    steps: [],
    links: [{ label: 'Open Grev.dad', href: '/' }],
  },
];

/** Latest GitHub release for a repo, cached for the visit. Null when there is none or GitHub can't be reached. */
const releases = new Map();
function latestRelease(repo) {
  if (!releases.has(repo)) {
    releases.set(repo, fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } })
      .then(r => (r.ok ? r.json() : null)).catch(() => null));
  }
  return releases.get(repo);
}

const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

export async function render(container, ctx) {
  const id = ctx.params[0];
  const project = id ? PROJECTS.find(p => p.id === id) : null;
  if (id && !project) {
    document.title = 'Projects · Grev.dad';
    container.append(h('div', { class: 'panel raised stack', style: { maxWidth: '560px' } },
      h('p', { class: 'eyebrow', text: 'Projects' }), h('h1', { text: 'No project called that' }),
      h('div', { class: 'row' }, h('a', { class: 'btn primary', href: '/projects', text: 'See all projects' }))));
    return;
  }
  if (project) return renderProject(container, project);
  return renderList(container);
}

function renderList(container) {
  document.title = 'Projects · Grev.dad';
  const cards = PROJECTS.map(p => {
    const version = h('span', { class: 'proj-version muted' });
    if (!p.noReleases) latestRelease(p.repo).then(r => { if (r?.tag_name) version.textContent = `${r.tag_name} · ${day(r.published_at)}`; });
    return h('a', { class: 'panel raised proj-card', href: `/projects/${p.id}` },
      h('img', { class: 'proj-logo', src: p.logo, alt: '', width: 72, height: 72 }),
      h('div', { class: 'stack proj-card-body' },
        h('div', { class: 'row proj-card-title' }, h('h2', { text: p.name }), h('span', { class: 'badge', text: p.status })),
        h('p', { class: 'muted', text: p.tagline }),
        h('div', { class: 'row proj-meta' }, h('span', { text: p.platform }), version)));
  });
  container.append(
    h('header', { class: 'page-head' }, h('div', {}, h('p', { class: 'eyebrow', text: 'Projects' }), h('h1', { text: 'Everything Grev makes' }),
      h('p', { text: 'Downloads, source code and guides for each project. Everything is on GitHub.' })),
      h('a', { class: 'btn', href: `${GITHUB}Grevyo`, target: '_blank', rel: 'noopener' }, icon('code'), 'Grevyo on GitHub')),
    h('div', { class: 'stack' }, ...cards));
}

function renderProject(container, p) {
  document.title = `${p.name} · Grev.dad`;
  const releaseLine = h('p', { class: 'muted', text: 'Checking the latest release…' });
  const downloadRow = h('div', { class: 'row proj-downloads' });
  const repoUrl = GITHUB + p.repo;

  const drawDownloads = (release) => {
    const assets = new Map((release?.assets || []).map(a => [a.name, a]));
    downloadRow.replaceChildren(...p.downloads.map(d => {
      const asset = assets.get(d.asset);
      const ready = Boolean(asset) || (d.href && !release);
      if (!ready) {
        return h('span', { class: `btn ${d.primary ? 'accent' : ''} proj-disabled`, 'aria-disabled': 'true' }, icon('download'),
          h('span', { class: 'proj-btn-text' }, d.label, h('small', { text: 'Coming soon: the first build is being tested' })));
      }
      return h('a', { class: `btn ${d.primary ? 'accent' : ''}`, href: d.href || latest(p.repo, d.asset) }, icon('download'),
        h('span', { class: 'proj-btn-text' }, d.label, h('small', { text: [d.note, asset ? bytes(asset.size) : null].filter(Boolean).join(' · ') })));
    }), h('a', { class: 'btn', href: repoUrl, target: '_blank', rel: 'noopener' }, icon('code'), 'View on GitHub'));
    releaseLine.textContent = release?.tag_name
      ? `Latest release ${release.tag_name}, ${day(release.published_at)}.`
      : 'No release published yet.';
    if (release?.html_url) releaseLine.append(' ', h('a', { href: release.html_url, target: '_blank', rel: 'noopener', text: 'Release notes' }));
  };
  drawDownloads(undefined);
  if (p.noReleases) drawDownloads(null), releaseLine.remove();
  else latestRelease(p.repo).then(r => drawDownloads(r));

  container.append(
    h('p', { class: 'proj-back' }, h('a', { href: '/projects', text: '← All projects' })),
    h('header', { class: 'panel raised proj-hero' },
      h('img', { class: 'proj-logo big', src: p.logo, alt: '', width: 112, height: 112 }),
      h('div', { class: 'stack' },
        h('div', {}, h('p', { class: 'eyebrow', text: `${p.status} · ${p.platform}` }), h('h1', { text: p.name }), h('p', { class: 'muted', text: p.tagline })),
        downloadRow, releaseLine)),
    h('div', { class: 'grid-2' },
      h('section', { class: 'panel stack' }, h('h2', { text: 'About' }), ...p.about.map(t => h('p', { text: t })),
        p.links.length ? h('div', { class: 'row' }, ...p.links.map(l => h('a', { class: 'btn sm', href: l.href, target: l.href.startsWith('http') ? '_blank' : null, rel: 'noopener' }, icon('link'), l.label))) : null),
      p.steps.length ? h('section', { class: 'panel stack' }, h('h2', { text: 'How to install' }),
        h('ol', { class: 'proj-steps' }, ...p.steps.map(s => h('li', { text: s })))) : null),
    p.alternative ? h('section', { class: 'panel stack' }, h('h2', { text: p.alternative.title }), h('p', { class: 'muted', text: p.alternative.text }),
      h('pre', { class: 'proj-code' }, h('code', { text: p.alternative.code }))) : null);
}
