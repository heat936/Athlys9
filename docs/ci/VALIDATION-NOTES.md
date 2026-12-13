# Athlys staging validation notes

This file is an intentional, harmless trigger for the isolated staging-only validation workflow.

The current candidate source is `heat936/Athlys2@integration/athlys-unified-20261213`.
The workflow uses the existing read-only source token and rewrites only the ephemeral runner's client config to the staging Supabase project.

No production deployment, database mutation, Android packaging, public release, or personal-data export is permitted by this validation.

Second validation attempt: the current service-worker cache test now derives the versioned cache identifier and checks the actual obsolete-cache cleanup contract.
