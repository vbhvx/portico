import { migrate } from '../scripts/migrate'

/** Applies migrations to the scratch database once before the suite. */
export default async function setup() {
  const url = process.env.DATABASE_URL ?? `postgresql://${process.env.USER}@localhost:5432/build_portico`
  if (!/localhost/.test(url)) throw new Error('Refusing to run tests against a non-local database')
  await migrate(url, () => {})
}
