const { Router } = require('express');

// /health: the app is running (for the hosting platform). /health/ready: the database answers too (for a person).
// Neither needs a sign-in, and neither says more than ok or down.
function healthRoutes({ health }) {
  const router = Router();

  router.get('/health', (req, res) => {
    res.json(health.live());
  });

  router.get('/health/ready', async (req, res) => {
    const result = await health.ready();
    res.status(result.database === 'ok' ? 200 : 503).json(result);
  });

  return router;
}

module.exports = { healthRoutes };
