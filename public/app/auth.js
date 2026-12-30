// Log in and sign up. After signing in, go back to where you were heading (?next=) or Home.
(() => {
  const params = new URLSearchParams(location.search);
  const safeNext = (() => {
    const value = params.get('next');
    return value && value.startsWith('/') && !value.startsWith('//') ? value : null;
  })();
  const next = () => safeNext ?? '/home';

  // Switching between log in and sign up keeps where you were heading, so someone approving a
  // Grevstation link who needs an account still lands on the approval afterwards.
  if (safeNext) {
    document.querySelectorAll('a[href="/signup"], a[href="/login"]').forEach(link => {
      link.href = `${link.getAttribute('href')}?next=${encodeURIComponent(safeNext)}`;
    });
  }

  // Arriving from Grevstation with a link code: say why you're here, and drop the download card
  // (you already have Grevstation).
  const linkCode = (() => {
    if (!safeNext) return null;
    try {
      const target = new URL(safeNext, location.origin);
      return target.pathname === '/grev-home' ? (target.searchParams.get('code') || '').toUpperCase() : null;
    } catch { return null; }
  })();
  if (linkCode !== null) {
    document.querySelector('.grev-home-download')?.remove();
    const card = document.querySelector('.auth-card');
    const isSignup = Boolean(document.getElementById('signup-form'));
    const note = document.createElement('div');
    note.className = 'link-context';
    note.innerHTML = '<strong></strong><span></span>';
    note.querySelector('strong').textContent = linkCode ? `Linking Grevstation · code ${linkCode}` : 'Linking Grevstation';
    note.querySelector('span').textContent = isSignup
      ? 'Create your grev.dad account and you will go straight to approving your console.'
      : 'Log in, or create a grev.dad account, and you will go straight to approving your console.';
    card?.prepend(note);
  }

  // Sent here by GCSTV: say so, and that they'll go back afterwards.
  if (safeNext?.startsWith('/connect/gcstv')) {
    document.querySelector('.grev-home-download')?.remove();
    const note = document.createElement('div');
    note.className = 'link-context';
    note.innerHTML = '<strong>Continue to GCSTV</strong><span></span>';
    note.querySelector('span').textContent = document.getElementById('signup-form')
      ? 'Create your grev.dad account and you will go straight back to GCSTV.'
      : 'GCSTV uses your grev.dad account. Log in, or create one, and you will go straight back.';
    document.querySelector('.auth-card')?.prepend(note);
  }

  const message = document.getElementById('message');
  const wire = (id, endpoint, build, fallback) => {
    const form = document.getElementById(id);
    if (!form) return;
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = form.querySelector('button[type=submit]');
      button.disabled = true; message.textContent = '';
      try {
        const response = await fetch(endpoint, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(build(new FormData(form))) });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || data.ok === false) throw new Error(data.message || fallback);
        location.replace(next());
      } catch (error) {
        message.textContent = error.message === 'Failed to fetch' ? "Couldn't reach grev.dad. Check your connection." : error.message;
        button.disabled = false;
      }
    });
  };
  wire('login-form', '/api/auth/login', f => ({ identifier: f.get('identifier'), password: f.get('password'), rememberMe: f.get('rememberMe') === 'on' }), 'Login failed.');
  wire('signup-form', '/api/auth/signup', f => Object.fromEntries(f), 'Sign-up failed.');
})();
