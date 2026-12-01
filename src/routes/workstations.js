const { Router } = require('express');

function workstationsRoutes({ bookings }) {
  const router = Router();

  router.get('/', (req, res) => {
    res.json({ workstations: bookings.listWorkstations(req.user) });
  });

  return router;
}

module.exports = { workstationsRoutes };
