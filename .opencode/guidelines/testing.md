# Testing

> TEMPLATE. Fill from the real repo before relying on any rule. A section still
> showing a placeholder is **UNKNOWN** — verify it against the existing tests;
> do NOT invent a convention.

## Frameworks

- JUnit <4 / 5>, Mockito <version> — UNKNOWN until verified
- AssertJ / Testcontainers / others: <or "UNKNOWN">

## Conventions

- Unit tests (naming, location, mock strategy): <or "UNKNOWN">
- Integration tests (test DB, test profile, @DataJpaTest, etc.): <or "UNKNOWN">

## Running tests

- Module: `mvn test -pl <module>`
- Single class: `mvn test -pl <module> -Dtest=<TestClassName>`
