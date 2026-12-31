import { execSync } from 'child_process'

if (!process.env.CI) {
  try {
    execSync('effect-tsgo patch --tsrs --no-typescript', { stdio: 'inherit' })
  } catch (error) {
    console.error('Failed to patch effect-tsgo:', error)
    process.exit(1)
  }
}
