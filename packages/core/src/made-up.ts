// Until staff can sign in, the console shows its menus for a made-up person: until M1.4, which deletes this file. It must never stay as what happens when nobody is signed in.

/** The cookie with which the browser tests ask for another made-up person. */
export const MADE_UP_COOKIE = 'made-up-user';

/** The person asked for, only where the server allows it. Everywhere else, and for a name we don't know, the first one. */
export function madeUpPerson<Person>(
  people: Readonly<Record<string, Person>>,
  first: Person,
  asked: string | undefined,
  environment: Readonly<Record<string, string | undefined>>,
): Person {
  const allowed = environment.NODE_ENV === 'development' || environment.MADE_UP_USERS === 'yes';
  return (allowed && asked !== undefined && Object.hasOwn(people, asked) ? people[asked] : undefined) ?? first;
}
