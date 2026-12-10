const { Router } = require('express');

// Reads the request, calls the service, turns the result into a status code. No rules here.
function bookingsRoutes({ bookings }) {
  const router = Router();

  router.get('/', async (req, res) => {
    res.json({ bookings: await bookings.listMine(req.user) });
  });

  router.post('/', async (req, res) => {
    res.status(201).json({ booking: await bookings.book(req.user, req.body ?? {}) });
  });

  router.delete('/:id', async (req, res) => {
    await bookings.cancel(req.user, Number(req.params.id));
    res.status(204).end();
  });

  return router;
}

module.exports = { bookingsRoutes };
