const { Router } = require('express');

// Reads the request, calls the service, turns the result into a status code. No rules here:
// who may add a lab is decided by the service, not by this file.
function labsRoutes({ labs }) {
  const router = Router();

  router.get('/', (req, res) => {
    res.json({ labs: labs.listLabs(req.user) });
  });

  router.post('/', (req, res) => {
    res.status(201).json({ lab: labs.addLab(req.user, req.body ?? {}) });
  });

  router.post('/:id/workstations', (req, res) => {
    res.status(201).json({ workstation: labs.addWorkstation(req.user, Number(req.params.id), req.body ?? {}) });
  });

  return router;
}

module.exports = { labsRoutes };
