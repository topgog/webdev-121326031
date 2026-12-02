const { Router } = require('express');

// POST /api/suggestions { sentence, day }: one suggested free slot. It suggests and never books.
function suggestionsRoutes({ suggest }) {
  const router = Router();

  router.post('/', async (req, res) => {
    res.json(await suggest.suggest(req.user, req.body ?? {}));
  });

  return router;
}

module.exports = { suggestionsRoutes };
