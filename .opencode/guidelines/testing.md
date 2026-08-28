# Testing

> TEMPLATE — adapt to your project. Delete sections that don't apply.

## Frameworks

- JUnit <4 / 5>, Mockito <version> — <which matcher syntax is allowed>
- <AssertJ, Testcontainers, etc.>

## Conventions

- Unit tests: <naming, location, mock strategy>
- Integration tests: <H2 config, test profile, @DataJpaTest, etc.>
- <coverage expectations>

## Running tests

- Module: `mvn test -pl <module>`
- Single class: `mvn test -pl <module> -Dtest=<TestClassName>`
