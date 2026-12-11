const { test } = require('node:test');
const assert = require('node:assert/strict');
const { describeError } = require('../src/reason');

test('an ordinary error gives its message', () => {
  assert.equal(describeError(new Error('connect ECONNREFUSED 127.0.0.1:5433')), 'connect ECONNREFUSED 127.0.0.1:5433');
});

test('an AggregateError with an empty message gives the reasons inside it, each once', () => {
  const error = new AggregateError([
    new Error('connect ECONNREFUSED ::1:5433'),
    new Error('connect ECONNREFUSED 127.0.0.1:5433'),
    new Error('connect ECONNREFUSED 127.0.0.1:5433'),
  ]);
  assert.equal(error.message, '');
  assert.equal(describeError(error), 'connect ECONNREFUSED ::1:5433; connect ECONNREFUSED 127.0.0.1:5433');
});

test('with no message and no reasons inside, the code is given, then the name, then a plain sentence', () => {
  assert.equal(describeError(Object.assign(new Error(''), { code: 'ECONNRESET' })), 'ECONNRESET');
  assert.equal(describeError(new AggregateError([])), 'AggregateError');
  assert.equal(describeError({ errors: [null, {}] }), 'no reason was given');
  assert.equal(describeError(undefined), 'no reason was given');
});
