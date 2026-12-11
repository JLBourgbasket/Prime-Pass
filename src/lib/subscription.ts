type Participant = {
  first_name: string
  last_name: string
  duo: boolean
  duo_first_name: string
  duo_last_name: string
  duo_billing_name?: string
  duo_billing_email?: string
  duo_billing_address?: string
}

export function subscriptionParticipant(person: Participant, professional: boolean) {
  const { first_name, last_name, duo, duo_first_name, duo_last_name,
    duo_billing_name, duo_billing_email, duo_billing_address } = person
  const holder = { first_name, last_name, duo }
  if (!duo) return holder

  const pair = { ...holder, duo_first_name, duo_last_name }
  if (!professional) return pair

  return { ...pair, duo_billing_name, duo_billing_email, duo_billing_address }
}
