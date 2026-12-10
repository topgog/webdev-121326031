const { ServiceError } = require('./errors');
const { requireUser, requireStaff, isId, isStorableText } = require('./guard');

const MAX_NAME = 60; // characters

// A name is text, one to 60 characters once the spaces around it are gone.
function cleanName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (name.length === 0 || name.length > MAX_NAME || !isStorableText(name)) {
    throw new ServiceError('invalid_input', `Името трябва да е от 1 до ${MAX_NAME} символа.`);
  }
  return name;
}

function createLabsService({ labs }) {
  // Any signed-in user, student or staff, may see the labs.
  async function listLabs(user) {
    requireUser(user);
    return labs.listWithWorkstationCount();
  }

  // Staff only. Who may do it is checked before anything else, so a student learns nothing about what exists.
  async function addLab(user, { name } = {}) {
    requireStaff(user);
    const clean = cleanName(name);
    const id = await labs.create(clean);
    if (id === null) throw new ServiceError('invalid_input', `Вече има лаборатория „${clean}".`);
    return { id, name: clean, workstations: 0 };
  }

  async function addWorkstation(user, labId, { name } = {}) {
    requireStaff(user);
    const lab = isId(labId) ? await labs.findById(labId) : undefined;
    if (!lab) throw new ServiceError('not_found', 'Няма такава лаборатория.');
    const clean = cleanName(name);
    const id = await labs.addWorkstation(lab.id, clean);
    if (id === null) throw new ServiceError('invalid_input', `В ${lab.name} вече има станция „${clean}".`);
    return { id, name: clean, labId: lab.id, lab: lab.name };
  }

  return { listLabs, addLab, addWorkstation };
}

module.exports = { createLabsService, MAX_NAME };
