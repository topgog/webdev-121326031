const region = document.getElementById('bookings-region');
const userLabel = document.getElementById('user');
const form = document.getElementById('booking-form');
const message = document.getElementById('message');
const submit = document.getElementById('submit');
const select = document.getElementById('workstation');
const dayInput = document.getElementById('day');

const dayFormat = new Intl.DateTimeFormat('bg-BG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function signedOut() {
  window.location.assign('/login');
}

// Success and error messages for the form and for cancelling: never colour alone, always a word first.
function say(kind, text) {
  message.hidden = false;
  message.className = `alert alert--${kind}`;
  message.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  message.textContent = `${kind === 'error' ? 'Грешка: ' : 'Готово: '}${text}`;
}

async function errorText(response) {
  const body = await response.json().catch(() => ({}));
  return response.status < 500 && body.error ? body.error.message : 'Нещо се обърка. Опитайте отново.';
}

// Loading: grey rows of the final size, so nothing jumps when the real ones arrive.
function showLoading() {
  const list = el('ul', 'cards');
  list.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 2; i += 1) list.append(el('li', 'card card--skeleton'));
  const status = el('p', 'visually-hidden', 'Зареждане на резервациите…');
  status.setAttribute('role', 'status');
  region.replaceChildren(status, list);
}

function showEmpty() {
  const box = el('div', 'empty stack');
  box.append(el('h3', null, 'Нямате предстоящи резервации'), el('p', 'muted', 'Изберете станция, ден и блок в бланката по-горе и натиснете „Резервирай".'));
  region.replaceChildren(box);
}

function showError(text) {
  const box = el('div', 'alert alert--error');
  box.setAttribute('role', 'alert');
  const retry = el('button', 'button button--quiet', 'Опитай отново');
  retry.type = 'button';
  retry.addEventListener('click', loadBookings);
  box.append(el('p', null, `Грешка: ${text}`), retry);
  region.replaceChildren(box);
}

function showBookings(bookings) {
  const list = el('ul', 'cards');
  for (const booking of bookings) {
    const label = `${dayFormat.format(new Date(`${booking.day}T12:00:00`))}, блок ${booking.block}`;
    const card = el('li', 'card');
    card.append(el('h3', null, label), el('p', 'muted', `${booking.workstation} · ${booking.lab}`));
    const cancel = el('button', 'button button--quiet', 'Отмени');
    cancel.type = 'button';
    cancel.setAttribute('aria-label', `Отмени резервацията: ${label}, ${booking.workstation}`);
    cancel.addEventListener('click', () => cancelBooking(booking, label, cancel));
    card.append(cancel);
    list.append(card);
  }
  region.replaceChildren(list);
}

async function loadBookings() {
  showLoading();
  try {
    const response = await fetch('/api/bookings');
    if (response.status === 401) return signedOut();
    if (!response.ok) return showError('резервациите не могат да се заредят. Опитайте след малко.');
    const { bookings } = await response.json();
    return bookings.length === 0 ? showEmpty() : showBookings(bookings);
  } catch {
    return showError('няма връзка със сървъра. Проверете интернет връзката.');
  }
}

async function cancelBooking(booking, label, button) {
  button.disabled = true;
  button.textContent = 'Отменяне…';
  try {
    const response = await fetch(`/api/bookings/${booking.id}`, { method: 'DELETE' });
    if (response.status === 401) return signedOut();
    if (response.ok) {
      say('success', `резервацията е отменена: ${label}, ${booking.workstation}.`);
    } else {
      say('error', await errorText(response));
    }
  } catch {
    say('error', 'няма връзка със сървъра. Проверете интернет връзката и опитайте отново.');
  }
  return loadBookings();
}

async function loadWorkstations() {
  try {
    const response = await fetch('/api/workstations');
    if (response.status === 401) return signedOut();
    if (!response.ok) throw new Error('failed');
    const { workstations } = await response.json();
    select.replaceChildren(new Option('Изберете станция', ''));
    for (const w of workstations) select.append(new Option(`${w.lab} · ${w.name}`, String(w.id)));
    select.disabled = false;
  } catch {
    select.replaceChildren(new Option('Станциите не могат да се заредят', ''));
    say('error', 'списъкът със станции не може да се зареди. Презаредете страницата.');
  }
  return undefined;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  message.hidden = true;
  if (!select.value || !dayInput.value || !form.block.value) {
    say('error', 'изберете станция, ден и блок.');
    return;
  }
  submit.disabled = true;
  submit.textContent = 'Резервиране…';
  try {
    const response = await fetch('/api/bookings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workstationId: Number(select.value), day: dayInput.value, block: Number(form.block.value) }),
    });
    if (response.status === 401) return signedOut();
    if (response.ok) {
      const { booking } = await response.json();
      say('success', `резервирахте ${booking.workstation} (${booking.lab}) за ${booking.day}, блок ${booking.block}.`);
      await loadBookings();
    } else {
      say('error', await errorText(response));
    }
  } catch {
    say('error', 'няма връзка със сървъра. Проверете интернет връзката и опитайте отново.');
  }
  submit.disabled = false;
  submit.textContent = 'Резервирай';
  return undefined;
});

async function loadUser() {
  try {
    const response = await fetch('/api/auth/me');
    if (response.status === 401) return signedOut();
    if (response.ok) {
      const { user } = await response.json();
      userLabel.textContent = `${user.name} · ${user.email}`;
    }
  } catch {
    // the list has its own error state; the name in the corner is not worth a second one
  }
  return undefined;
}

document.getElementById('logout').addEventListener('click', async () => {
  try {
    await fetch('/api/auth/logout', { method: 'POST' });
  } finally {
    signedOut();
  }
});

dayInput.min = new Date().toLocaleDateString('sv-SE');
loadUser();
loadWorkstations();
loadBookings();
