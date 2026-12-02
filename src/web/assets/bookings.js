const region = document.getElementById('bookings-region');
const userLabel = document.getElementById('user');
const form = document.getElementById('booking-form');
const message = document.getElementById('message');
const submit = document.getElementById('submit');
const select = document.getElementById('workstation');
const dayInput = document.getElementById('day');
const availability = document.getElementById('availability-region');
const suggestForm = document.getElementById('suggest-form');
const sentenceInput = document.getElementById('sentence');
const suggestSubmit = document.getElementById('suggest-submit');
const suggestionRegion = document.getElementById('suggestion-region');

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
  return Promise.all([loadBookings(), loadAvailability()]);
}

function showAvailabilityHint() {
  availability.replaceChildren(el('p', 'muted', 'Изберете ден, за да видите кои блокове са свободни.'));
}

// Loading: a grey block of about the final height, so the page does not jump.
function showAvailabilityLoading() {
  const status = el('p', 'visually-hidden', 'Зареждане на свободните места…');
  status.setAttribute('role', 'status');
  const placeholder = el('div', 'card card--skeleton');
  placeholder.setAttribute('aria-hidden', 'true');
  availability.replaceChildren(status, placeholder);
}

function showAvailabilityError(text) {
  const box = el('div', 'alert alert--error');
  box.setAttribute('role', 'alert');
  const retry = el('button', 'button button--quiet', 'Опитай отново');
  retry.type = 'button';
  retry.addEventListener('click', loadAvailability);
  box.append(el('p', null, `Грешка: ${text}`), retry);
  availability.replaceChildren(box);
}

// One row per workstation, one column per block. Free and taken are words, not only colours.
function showAvailabilityGrid(workstations) {
  if (workstations.length === 0) {
    const box = el('div', 'empty stack');
    box.append(el('h3', null, 'Още няма работни станции'), el('p', 'muted', 'Когато персоналът добави станции, те ще се покажат тук.'));
    availability.replaceChildren(box);
    return;
  }
  const table = el('table', 'grid');
  table.append(el('caption', 'visually-hidden', 'Свободни и заети блокове по работни станции'));
  const head = el('tr');
  head.append(Object.assign(el('th', null, 'Станция'), { scope: 'col' }));
  for (const { block } of workstations[0].blocks) head.append(Object.assign(el('th', null, `Блок ${block}`), { scope: 'col' }));
  const thead = el('thead');
  thead.append(head);
  table.append(thead);
  const body = el('tbody');
  for (const w of workstations) {
    const row = el('tr');
    row.append(Object.assign(el('th', null, `${w.lab} · ${w.workstation}`), { scope: 'row' }));
    for (const { free } of w.blocks) row.append(el('td', free ? 'cell cell--free' : 'cell cell--taken', free ? 'Свободен' : 'Зает'));
    body.append(row);
  }
  table.append(body);
  const wrap = el('div', 'table-scroll');
  wrap.append(table);
  availability.replaceChildren(wrap);
}

// Answers can arrive out of order when the day is changed quickly: only the newest one is drawn.
let availabilityRequest = 0;

async function loadAvailability() {
  if (!dayInput.value) return showAvailabilityHint();
  availabilityRequest += 1;
  const mine = availabilityRequest;
  showAvailabilityLoading();
  try {
    const response = await fetch(`/api/availability?day=${encodeURIComponent(dayInput.value)}`);
    if (mine !== availabilityRequest) return undefined;
    if (response.status === 401) return signedOut();
    if (!response.ok) return showAvailabilityError(await errorText(response));
    const { workstations } = await response.json();
    return mine === availabilityRequest ? showAvailabilityGrid(workstations) : undefined;
  } catch {
    return mine === availabilityRequest ? showAvailabilityError('няма връзка със сървъра. Проверете интернет връзката.') : undefined;
  }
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

// Sends one booking request and says what happened. The form and "confirm the suggestion" both use it.
// Returns true when the booking was made.
async function reserve(workstationId, day, block) {
  try {
    const response = await fetch('/api/bookings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workstationId, day, block }),
    });
    if (response.status === 401) {
      signedOut();
      return false;
    }
    if (response.ok) {
      const { booking } = await response.json();
      say('success', `резервирахте ${booking.workstation} (${booking.lab}) за ${booking.day}, блок ${booking.block}.`);
      await Promise.all([loadBookings(), loadAvailability()]);
      return true;
    }
    say('error', await errorText(response));
    loadAvailability(); // the grid may be out of date: that is often why the booking was refused
  } catch {
    say('error', 'няма връзка със сървъра. Проверете интернет връзката и опитайте отново.');
  }
  return false;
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
  await reserve(Number(select.value), dayInput.value, Number(form.block.value));
  submit.disabled = false;
  submit.textContent = 'Резервирай';
});

// Why the rule answered instead of the model: said to the student in plain words.
const FALLBACK_REASONS = {
  no_key: 'моделът не е настроен',
  timeout: 'моделът не отговори навреме',
  rate_limited: 'моделът е претоварен в момента',
  provider_error: 'моделът не е достъпен в момента',
  invalid_answer: 'моделът предложи място, което не може да се ползва',
};

function showSuggestionLoading() {
  const status = el('p', 'visually-hidden', 'Търсене на предложение…');
  status.setAttribute('role', 'status');
  const placeholder = el('div', 'card card--skeleton');
  placeholder.setAttribute('aria-hidden', 'true');
  suggestionRegion.replaceChildren(status, placeholder);
}

function showSuggestionError(text) {
  const box = el('div', 'alert alert--error');
  box.setAttribute('role', 'alert');
  box.append(el('p', null, `Грешка: ${text}`));
  suggestionRegion.replaceChildren(box);
}

// The suggestion, where it came from, and a button: nothing is booked until the student presses it.
function showSuggestion({ suggestion, source, reason }) {
  const box = el('div', 'card');
  const when = `${dayFormat.format(new Date(`${suggestion.day}T12:00:00`))}, блок ${suggestion.block}`;
  box.append(el('h3', null, `${suggestion.lab} · ${suggestion.workstation}`), el('p', null, when));
  box.append(
    el('p', 'muted', source === 'model'
      ? 'Предложено от модела.'
      : `Резервен вариант: най-ранният свободен блок (${FALLBACK_REASONS[reason] ?? FALLBACK_REASONS.provider_error}).`),
  );
  const confirm = el('button', 'button', 'Потвърди и резервирай');
  confirm.type = 'button';
  confirm.addEventListener('click', async () => {
    confirm.disabled = true;
    confirm.textContent = 'Резервиране…';
    message.hidden = true;
    const done = await reserve(suggestion.workstationId, suggestion.day, suggestion.block);
    if (done) {
      suggestionRegion.replaceChildren();
    } else {
      confirm.disabled = false;
      confirm.textContent = 'Потвърди и резервирай';
    }
  });
  box.append(confirm);
  suggestionRegion.replaceChildren(box);
}

suggestForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  message.hidden = true;
  if (!dayInput.value) return showSuggestionError('изберете ден във формата по-горе.');
  if (!sentenceInput.value.trim()) return showSuggestionError('опишете с няколко думи какво търсите.');
  suggestSubmit.disabled = true;
  suggestSubmit.textContent = 'Търсене…';
  showSuggestionLoading();
  try {
    const response = await fetch('/api/suggestions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sentence: sentenceInput.value, day: dayInput.value }),
    });
    if (response.status === 401) return signedOut();
    if (response.ok) showSuggestion(await response.json());
    else showSuggestionError(await errorText(response));
  } catch {
    showSuggestionError('няма връзка със сървъра. Проверете интернет връзката и опитайте отново.');
  }
  suggestSubmit.disabled = false;
  suggestSubmit.textContent = 'Предложи';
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
dayInput.addEventListener('change', loadAvailability);
loadUser();
loadWorkstations();
loadBookings();
loadAvailability();
