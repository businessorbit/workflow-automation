import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { GIVE_UP_AFTER, reconnectDelay } from './reconnect'

describe('reconnectDelay', () => {
  it('starts near a second and doubles each time', () => {
    // random() = 1 gives the full delay, so the doubling is visible.
    assert.equal(reconnectDelay(1, () => 1), 1_000)
    assert.equal(reconnectDelay(2, () => 1), 2_000)
    assert.equal(reconnectDelay(3, () => 1), 4_000)
    assert.equal(reconnectDelay(4, () => 1), 8_000)
  })

  it('never waits longer than thirty seconds', () => {
    assert.equal(reconnectDelay(10, () => 1), 30_000)
    assert.equal(reconnectDelay(50, () => 1), 30_000)
  })

  it('spreads the delay between half and all of it', () => {
    assert.equal(reconnectDelay(3, () => 0), 2_000)
    assert.equal(reconnectDelay(3, () => 0.5), 3_000)
    assert.equal(reconnectDelay(3, () => 1), 4_000)
  })

  it('treats a nonsense attempt number as the first', () => {
    assert.equal(reconnectDelay(0, () => 1), 1_000)
    assert.equal(reconnectDelay(-3, () => 1), 1_000)
  })

  it('gives up after a few failures in a row', () => {
    assert.ok(GIVE_UP_AFTER >= 2 && GIVE_UP_AFTER <= 6)
  })
})
