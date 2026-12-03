import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { announceArrival, listenerCount, subscribeToNotifications } from './notification-bus'

describe('notification bus', () => {
  it('tells a listener when something arrives for its person', () => {
    let heard = 0
    const stop = subscribeToNotifications('bus-a', () => (heard += 1))
    announceArrival(['bus-a'])
    announceArrival(['bus-a'])
    assert.equal(heard, 2)
    stop()
  })

  it('does not tell anybody else', () => {
    let other = 0
    const stop = subscribeToNotifications('bus-b', () => (other += 1))
    announceArrival(['bus-someone-else'])
    assert.equal(other, 0)
    stop()
  })

  it('tells each of several connections, and each person once per announcement', () => {
    let first = 0
    let second = 0
    const stopFirst = subscribeToNotifications('bus-c', () => (first += 1))
    const stopSecond = subscribeToNotifications('bus-c', () => (second += 1))
    // The same person named twice is one announcement, not two.
    announceArrival(['bus-c', 'bus-c'])
    assert.equal(first, 1)
    assert.equal(second, 1)
    stopFirst()
    stopSecond()
  })

  it('stops telling a listener once it has stopped, and tidies up', () => {
    let heard = 0
    const stop = subscribeToNotifications('bus-d', () => (heard += 1))
    assert.equal(listenerCount('bus-d'), 1)
    stop()
    announceArrival(['bus-d'])
    assert.equal(heard, 0)
    assert.equal(listenerCount('bus-d'), 0)
  })

  it('lets one broken listener fail without stopping the rest', () => {
    let heard = 0
    const stopBroken = subscribeToNotifications('bus-e', () => {
      throw new Error('socket closed')
    })
    const stopWorking = subscribeToNotifications('bus-e', () => (heard += 1))
    const logged = console.error
    console.error = () => {}
    try {
      announceArrival(['bus-e'])
    } finally {
      console.error = logged
    }
    assert.equal(heard, 1)
    stopBroken()
    stopWorking()
  })

  it('survives a listener stopping while it is being called', () => {
    let stop = () => {}
    let heard = 0
    stop = subscribeToNotifications('bus-f', () => {
      heard += 1
      stop()
    })
    announceArrival(['bus-f'])
    announceArrival(['bus-f'])
    assert.equal(heard, 1)
  })
})
