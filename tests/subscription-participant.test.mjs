import { test } from 'node:test'
import assert from 'node:assert/strict'
import { subscriptionParticipant } from '../src/lib/subscription.ts'

const person = {
  first_name: 'Camille', last_name: 'Martin', duo: true,
  duo_first_name: 'Lou', duo_last_name: 'Martin',
  duo_billing_name: 'Lou Martin', duo_billing_email: 'lou@example.com',
  duo_billing_address: '10 rue du Test',
}

test('professional PLUS keeps alternate member and separate payer in the same participant', () => {
  assert.deepEqual(subscriptionParticipant(person, true), person)
})

test('personal PLUS omits the former professional duo billing data', () => {
  assert.deepEqual(subscriptionParticipant(person, false), {
    first_name: 'Camille', last_name: 'Martin', duo: true,
    duo_first_name: 'Lou', duo_last_name: 'Martin',
  })
})

test('turning off a duo omits its alternate member and payer', () => {
  assert.deepEqual(subscriptionParticipant({ ...person, duo: false }, true), {
    first_name: 'Camille', last_name: 'Martin', duo: false,
  })
})
