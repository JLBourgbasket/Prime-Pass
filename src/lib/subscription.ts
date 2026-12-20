type Participant = {
  member_email?:string
  duo_member_email?:string
  birth_date?: string
  duo_birth_date?: string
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
  const holder = { ...(person.member_email && {member_email:person.member_email}), ...(person.birth_date && {birth_date:person.birth_date}), first_name, last_name, duo }
  if (!duo) return holder

  const pair = { ...(person.duo_member_email && {duo_member_email:person.duo_member_email}), ...(person.duo_birth_date && {duo_birth_date:person.duo_birth_date}), ...holder, duo_first_name, duo_last_name }
  if (!professional) return pair

  return { ...pair, duo_billing_name, duo_billing_email, duo_billing_address }
}
