const { describeError } = require('../reason');

const TIMEOUT_MS = 2000;

// Two questions with two different costs.
// live: is the app itself running? Asks nothing, so a platform may ask it as often as it likes.
// ready: does the database answer, within a limit? It costs a query, and it wakes a database that has paused.
function createHealthService({ health, timeoutMs = TIMEOUT_MS }) {
  function live() {
    return { status: 'ok' };
  }

  // Never throws and never says why: the reason goes to the log, the caller only learns "down".
  async function ready() {
    let timer;
    const limit = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`no answer within ${timeoutMs} ms`)), timeoutMs);
    });
    let answer;
    try {
      await Promise.race([health.ping(), limit]);
      answer = { status: 'ok', database: 'ok' };
    } catch (error) {
      console.error(`Health check: the database did not answer (${describeError(error)})`);
      answer = { status: 'unavailable', database: 'down' };
    } finally {
      clearTimeout(timer);
    }
    return answer;
  }

  return { live, ready };
}

module.exports = { createHealthService, TIMEOUT_MS };
