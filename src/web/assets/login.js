const form = document.getElementById('login-form');
const message = document.getElementById('message');
const submit = document.getElementById('submit');

function show(kind, text) {
  message.hidden = false;
  message.className = `alert alert--${kind}`;
  message.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  message.textContent = `${kind === 'error' ? 'Грешка: ' : 'Готово: '}${text}`;
}

// Google sends the browser back here with the code of what went wrong. Only these codes are known; any other is the generic one.
const GOOGLE_MESSAGES = {
  oauth_not_configured: 'входът с Google не е настроен.',
  oauth_denied: 'влизането с Google беше отказано.',
  oauth_state: 'опитът за вход изтече или не е започнат от тази страница. Опитайте отново.',
  email_not_verified: 'Google не е потвърдил имейла на този акаунт.',
  no_account: 'няма акаунт с този имейл. Влезте с парола или поискайте акаунт от персонала.',
  already_linked: 'към този акаунт вече е свързан друг Google акаунт.',
  oauth_failed: 'входът с Google не успя. Опитайте отново.',
};
const googleCode = new URLSearchParams(window.location.search).get('google');
if (googleCode) show('error', GOOGLE_MESSAGES[googleCode] ?? GOOGLE_MESSAGES.oauth_failed);

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  message.hidden = true;
  submit.disabled = true;
  submit.textContent = 'Влизане…';

  try {
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: form.email.value, password: form.password.value }),
    });
    if (response.ok) {
      show('success', 'влязохте. Пренасочване…');
      window.location.assign('/labs');
      return;
    }
    const body = await response.json().catch(() => ({}));
    show('error', response.status < 500 && body.error ? body.error.message : 'Нещо се обърка. Опитайте отново.');
    form.password.focus();
  } catch {
    show('error', 'Няма връзка със сървъра. Проверете интернет връзката и опитайте отново.');
  }
  submit.disabled = false;
  submit.textContent = 'Вход';
});
