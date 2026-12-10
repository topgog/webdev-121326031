const { Router } = require('express');

// GET /api/availability?day=2026-12-03: every workstation with its blocks, free or taken.
function availabilityRoutes({ bookings }) {
  const router = Router();

  router.get('/', async (req, res) => {
    const { day } = req.query;
    res.json({ day, workstations: await bookings.listFree(req.user, day) });
  });

  return router;
}

module.exports = { availabilityRoutes };
