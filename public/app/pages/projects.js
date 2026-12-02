// Projects: every Grev project in one place, with its downloads and GitHub links. Public: no sign-in needed.
// /projects lists them; /projects/<id> is one project's page. Release details come live from GitHub.
import { h, icon, bytes } from '../ui.js';

const GITHUB = 'https://github.com/';
const latest = (repo, asset) => `${GITHUB}${repo}/releases/latest/download/${asset}`;

export const PROJECTS = [
  {
    id: 'grev-home',
    name: 'Grev Home',
    tagline: 'The family smart screen app: calendar, chores, lists, meals, weather and timers.',
    logo: '/app/projects/grev-home-icon.png',
    repo: 'Grevyo/Grev-Home',
    platform: 'Linux now, more to come',
    status: 'Early preview',
    about: [
      'Grev Home is the app on the screen: a lock screen with your family, a front page of tiles, a family calendar (with Google, Outlook and iCloud calendar links), shared lists, chores with points, a meal plan and kitchen timers.',
      'Link a screen to your Grev.dad account to send it YouTube videos from your phone.',
    ],
    downloads: [],
    steps: [],
    versionsTitle: 'Versions',
    versions: [
      {
        name: 'Grev Home for Linux',
        status: 'Available',
        platform: 'Debian 13, x86-64',
        about: ['Comes built into Grevbian, the GrevOS edition for the Surface Pro 7: install Grevbian and Grev Home is ready.',
          'Already running Debian 13 (no desktop)? Add Grev Home with one command:'],
        code: 'curl -fLO https://github.com/Grevyo/Grev-Home/releases/latest/download/install.sh\nsudo bash install.sh',
        releases: true,
        downloads: [{ label: 'Get Grevbian', note: 'GrevOS with Grev Home built in', href: '/projects/grevos#grevbian', primary: true }],
      },
      {
        name: 'Grev Home for Android',
        status: 'Planned',
        platform: 'Android tablets',
        about: ['Grev Home as an app for Android tablets, for screens that already run Android.'],
      },
    ],
    links: [
      { label: 'Your Grev Home screens', href: '/grevos' },
      { label: 'Plan and stages', href: `${GITHUB}Grevyo/Grev-Home/blob/main/docs/PLAN.md` },
    ],
  },
  {
    id: 'grevos',
    name: 'GrevOS',
    tagline: 'Operating systems for family screens. Each edition starts straight into Grev Home.',
    logo: '/app/projects/grevos-icon.png',
    repo: 'Grevyo/Grev-Home',
    platform: 'Grevbian for the Surface Pro 7',
    status: 'Early preview',
    about: [
      'GrevOS is the family of Grev operating systems. Each edition is made for one kind of device, with Grev Home and the GrevOS Agent built in, touch support, the GrevOS boot screen and nightly updates from Grev.dad.',
    ],
    downloads: [],
    steps: [],
    versionsTitle: 'Editions',
    versions: [
      {
        id: 'grevbian',
        name: 'Grevbian',
        logo: '/app/projects/grevbian-logo.png',
        status: 'Early preview',
        platform: 'Surface Pro 7 first (other x86-64 touchscreen PCs later)',
        about: ['Grevbian is GrevOS on Debian 13, with the linux-surface kernel for the Surface touchscreen, pen and battery. It installs from a USB stick by touch: no keyboard, no internet.'],
        releases: true,
        downloads: [
          { label: 'Download Grevbian', note: 'USB installer image', asset: ['Grevbian-installer-amd64.iso', 'GrevOS-installer-amd64.iso'], primary: true },
          { label: 'SHA256 checksum', note: 'to check the download', asset: ['Grevbian-installer-amd64.iso.sha256', 'GrevOS-installer-amd64.iso.sha256'] },
        ],
        steps: [
          'Download the Grevbian installer above.',
          'Write it to a USB stick (2 GB or bigger) with Rufus (choose DD image mode if asked) or balenaEtcher.',
          'On a Surface: hold Volume Up while switching on to open the UEFI, set Secure Boot to None and put USB Storage first.',
          'Boot from the stick. The installer opens by itself and works by touch: choose the drive, tap Install Grevbian and confirm.',
          'The device restarts into Grev Home and walks you through Wi-Fi and setting up your family.',
        ],
        links: [{ label: 'Full install guide', href: `${GITHUB}Grevyo/Grev-Home/blob/main/docs/DEVICE_SETUP.md` }],
      },
    ],
    links: [{ label: 'Grev Home, the app', href: '/projects/grev-home' }],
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
    about: ['The site you are on. It runs on Cloudflare and is shared by Grevstation, Grev Home and GrevOS.'],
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

const assetNames = (d) => (Array.isArray(d.asset) ? d.asset : d.asset ? [d.asset] : []);

/** Download buttons for a release (undefined: still loading, null: none published). */
function downloadButtons(repo, downloads, release) {
  const assets = new Map((release?.assets || []).map(a => [a.name, a]));
  return downloads.map(d => {
    const names = assetNames(d);
    const asset = names.map(n => assets.get(n)).find(Boolean);
    const ready = Boolean(asset) || (d.href && (!names.length || !release));
    if (!ready) {
      return h('span', { class: `btn ${d.primary ? 'accent' : ''} proj-disabled`, 'aria-disabled': 'true' }, icon('download'),
        h('span', { class: 'proj-btn-text' }, d.label, h('small', { text: release === undefined ? 'Checking…' : 'Coming soon: the first build is being tested' })));
    }
    return h('a', { class: `btn ${d.primary ? 'accent' : ''}`, href: d.href || latest(repo, asset.name) }, icon('download'),
      h('span', { class: 'proj-btn-text' }, d.label, h('small', { text: [d.note, asset ? bytes(asset.size) : null].filter(Boolean).join(' · ') })));
  });
}

function releaseText(line, release) {
  line.textContent = release?.tag_name ? `Latest release ${release.tag_name}, ${day(release.published_at)}.` : 'No release published yet.';
  if (release?.html_url) line.append(' ', h('a', { href: release.html_url, target: '_blank', rel: 'noopener', text: 'Release notes' }));
}

const linkRow = (links) => (links?.length
  ? h('div', { class: 'row' }, ...links.map(l => h('a', { class: 'btn sm', href: l.href, target: l.href.startsWith('http') ? '_blank' : null, rel: 'noopener' }, icon('link'), l.label)))
  : null);

/** One version or edition of a project: its own logo, status, release, downloads and install steps. */
function versionPanel(p, v) {
  const downloads = v.downloads || [];
  const buttons = h('div', { class: 'row proj-downloads' });
  const line = v.releases ? h('p', { class: 'muted', text: 'Checking the latest release…' }) : null;
  const draw = (release) => {
    buttons.replaceChildren(...downloadButtons(p.repo, downloads, release));
    if (line && release !== undefined) releaseText(line, release);
  };
  draw(undefined);
  if (v.releases) latestRelease(p.repo).then(draw);
  return h('section', { class: `panel raised stack proj-version-panel${v.status === 'Planned' ? ' planned' : ''}`, id: v.id || null },
    h('div', { class: 'proj-version-head' },
      v.logo ? h('img', { class: 'proj-edition-logo', src: v.logo, alt: v.name }) : null,
      h('div', {}, h('p', { class: 'eyebrow', text: `${v.status} · ${v.platform}` }), v.logo ? null : h('h2', { text: v.name }))),
    ...(v.about || []).map(t => h('p', { text: t })),
    v.code ? h('pre', { class: 'proj-code' }, h('code', { text: v.code })) : null,
    downloads.length ? buttons : null, line,
    v.steps?.length ? h('div', { class: 'stack' }, h('h3', { text: 'How to install' }), h('ol', { class: 'proj-steps' }, ...v.steps.map(s => h('li', { text: s })))) : null,
    linkRow(v.links));
}

function renderProject(container, p) {
  document.title = `${p.name} · Grev.dad`;
  const releaseLine = h('p', { class: 'muted', text: 'Checking the latest release…' });
  const downloadRow = h('div', { class: 'row proj-downloads' });
  const github = h('a', { class: 'btn', href: GITHUB + p.repo, target: '_blank', rel: 'noopener' }, icon('code'), 'View on GitHub');
  const versions = p.versions || [];

  const drawDownloads = (release) => {
    downloadRow.replaceChildren(...downloadButtons(p.repo, p.downloads, release), github);
    if (release !== undefined) releaseText(releaseLine, release);
  };
  drawDownloads(undefined);
  // A project with versions shows each version's release in its own panel instead.
  const ownRelease = !p.noReleases && !versions.length;
  if (ownRelease) latestRelease(p.repo).then(drawDownloads);

  container.append(
    h('p', { class: 'proj-back' }, h('a', { href: '/projects', text: '← All projects' })),
    h('header', { class: 'panel raised proj-hero' },
      h('img', { class: 'proj-logo big', src: p.logo, alt: '', width: 112, height: 112 }),
      h('div', { class: 'stack' },
        h('div', {}, h('p', { class: 'eyebrow', text: `${p.status} · ${p.platform}` }), h('h1', { text: p.name }), h('p', { class: 'muted', text: p.tagline })),
        downloadRow, ownRelease ? releaseLine : null)),
    h('div', { class: p.steps.length ? 'grid-2' : 'stack' },
      h('section', { class: 'panel stack' }, h('h2', { text: 'About' }), ...p.about.map(t => h('p', { text: t })), linkRow(p.links)),
      p.steps.length ? h('section', { class: 'panel stack' }, h('h2', { text: 'How to install' }),
        h('ol', { class: 'proj-steps' }, ...p.steps.map(s => h('li', { text: s })))) : null),
    versions.length ? h('h2', { class: 'proj-section-title', text: p.versionsTitle || 'Versions' }) : null,
    versions.length ? h('div', { class: 'stack' }, ...versions.map(v => versionPanel(p, v))) : null,
    p.alternative ? h('section', { class: 'panel stack' }, h('h2', { text: p.alternative.title }), h('p', { class: 'muted', text: p.alternative.text }),
      h('pre', { class: 'proj-code' }, h('code', { text: p.alternative.code }))) : null);
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}
