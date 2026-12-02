const region = document.getElementById('labs-region');
const userLabel = document.getElementById('user');
const staffRegion = document.getElementById('staff-region');

// Set only for staff, once the forms are built. The server decides who may add; this only decides who sees the forms.
let staffMessage;
let labSelect;
let latestLabs = [];

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function stationsText(n) {
  return n === 1 ? '1 работна станция' : `${n} работни станции`;
}

// Loading: grey cards of the final size, so nothing jumps when the real ones arrive.
function showLoading() {
  const list = el('ul', 'cards');
  list.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 2; i += 1) list.append(el('li', 'card card--skeleton'));
  const status = el('p', 'visually-hidden', 'Зареждане на лабораториите…');
  status.setAttribute('role', 'status');
  region.replaceChildren(status, list);
}

function showEmpty() {
  const box = el('div', 'empty stack');
  box.append(el('h2', null, 'Още няма лаборатории'), el('p', 'muted', 'Когато персоналът добави лаборатория, тя ще се появи тук.'));
  region.replaceChildren(box);
}

function showError(text) {
  const box = el('div', 'alert alert--error');
  box.setAttribute('role', 'alert');
  const retry = el('button', 'button button--quiet', 'Опитай отново');
  retry.type = 'button';
  retry.addEventListener('click', loadLabs);
  box.append(el('p', null, `Грешка: ${text}`), retry);
  region.replaceChildren(box);
}

function showLabs(labs) {
  const list = el('ul', 'cards');
  for (const lab of labs) {
    const card = el('li', 'card');
    card.append(el('h2', null, lab.name), el('p', 'muted', stationsText(lab.workstations)));
    list.append(card);
  }
  region.replaceChildren(list);
}

function signedOut() {
  window.location.assign('/login');
}

async function errorText(response) {
  const body = await response.json().catch(() => ({}));
  return response.status < 500 && body.error ? body.error.message : 'Нещо се обърка. Опитайте отново.';
}

// Staff only. A word first, never colour alone.
function staffSay(kind, text) {
  staffMessage.hidden = false;
  staffMessage.className = `alert alert--${kind}`;
  staffMessage.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  staffMessage.textContent = `${kind === 'error' ? 'Грешка: ' : 'Готово: '}${text}`;
}

// The select of the second form lists the labs that are on the page; the chosen lab stays chosen after a reload.
function fillLabOptions(labs) {
  latestLabs = labs;
  if (!labSelect) return;
  const chosen = labSelect.value;
  labSelect.replaceChildren(el('option', null, labs.length === 0 ? 'Първо добавете лаборатория' : 'Изберете лаборатория'));
  labSelect.firstChild.value = '';
  for (const lab of labs) {
    const option = el('option', null, lab.name);
    option.value = String(lab.id);
    labSelect.append(option);
  }
  labSelect.value = labs.some((lab) => String(lab.id) === chosen) ? chosen : '';
  labSelect.disabled = labs.length === 0;
}

function field(id, labelText, control) {
  const wrapper = el('div', 'field');
  const label = el('label', null, labelText);
  label.htmlFor = id;
  control.id = id;
  wrapper.append(label, control);
  return wrapper;
}

function nameInput() {
  const input = el('input');
  input.type = 'text';
  input.maxLength = 60;
  input.autocomplete = 'off';
  input.required = true;
  return input;
}

// Sends one add request and reloads the list. Returns true when the server said yes.
async function addRequest(url, body, done, button, busyText) {
  const idle = button.textContent;
  button.disabled = true;
  button.textContent = busyText;
  try {
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (response.status === 401) {
      signedOut();
      return false;
    }
    if (response.ok) {
      staffSay('success', done(await response.json()));
      await loadLabs();
      return true;
    }
    staffSay('error', await errorText(response));
  } catch {
    staffSay('error', 'няма връзка със сървъра. Проверете интернет връзката и опитайте отново.');
  } finally {
    button.disabled = false;
    button.textContent = idle;
  }
  return false;
}

function showStaffForms() {
  const panel = el('div', 'panel stack');
  panel.append(el('h2', null, 'Добавяне (само за персонал)'));

  const labForm = el('form', 'form-grid form-grid--staff');
  labForm.noValidate = true;
  const labName = nameInput();
  const labButton = el('button', 'button', 'Добави лаборатория');
  labButton.type = 'submit';
  labForm.append(field('new-lab-name', 'Нова лаборатория', labName), labButton);
  labForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!labName.value.trim()) return staffSay('error', 'въведете име на лабораторията.');
    const added = await addRequest('/api/labs', { name: labName.value }, ({ lab }) => `добавихте лабораторията „${lab.name}".`, labButton, 'Добавяне…');
    if (added) labName.value = '';
    return added;
  });

  const stationForm = el('form', 'form-grid form-grid--staff form-grid--staff-3');
  stationForm.noValidate = true;
  labSelect = el('select');
  const stationName = nameInput();
  const stationButton = el('button', 'button', 'Добави станция');
  stationButton.type = 'submit';
  stationForm.append(field('station-lab', 'Лаборатория', labSelect), field('new-station-name', 'Нова работна станция', stationName), stationButton);
  stationForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!labSelect.value || !stationName.value.trim()) return staffSay('error', 'изберете лаборатория и въведете име на станцията.');
    const added = await addRequest(
      `/api/labs/${labSelect.value}/workstations`,
      { name: stationName.value },
      ({ workstation }) => `добавихте ${workstation.name} към ${workstation.lab}.`,
      stationButton,
      'Добавяне…',
    );
    if (added) stationName.value = '';
    return added;
  });

  staffMessage = el('p');
  staffMessage.hidden = true;
  panel.append(labForm, stationForm, staffMessage);
  staffRegion.replaceChildren(panel);
  fillLabOptions(latestLabs);
}

async function loadLabs() {
  showLoading();
  try {
    const response = await fetch('/api/labs');
    if (response.status === 401) return signedOut();
    if (!response.ok) return showError('лабораториите не могат да се заредят. Опитайте след малко.');
    const { labs } = await response.json();
    fillLabOptions(labs);
    return labs.length === 0 ? showEmpty() : showLabs(labs);
  } catch {
    return showError('няма връзка със сървъра. Проверете интернет връзката.');
  }
}

async function loadUser() {
  try {
    const response = await fetch('/api/auth/me');
    if (response.status === 401) return signedOut();
    if (response.ok) {
      const { user } = await response.json();
      userLabel.textContent = `${user.name} · ${user.email}`;
      if (user.role === 'staff') showStaffForms();
    }
  } catch {
    // the list has its own error state; the name in the corner is not worth a second one
  }
}

document.getElementById('logout').addEventListener('click', async () => {
  try {
    await fetch('/api/auth/logout', { method: 'POST' });
  } finally {
    signedOut();
  }
});

loadUser();
loadLabs();
