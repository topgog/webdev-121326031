const { Router } = require('express');

function workstationsRoutes({ bookings }) {
  const router = Router();

  router.get('/', async (req, res) => {
    res.json({ workstations: await bookings.listWorkstations(req.user) });
  });

  return router;
}

module.exports = { workstationsRoutes };
