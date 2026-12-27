# SeedMeHome2

This project was generated using [Nx](https://nx.dev).

<p align="center"><img src="https://raw.githubusercontent.com/nrwl/nx/master/images/nx-logo.png" width="450"></p>

🔎 **Nx is a set of Extensible Dev Tools for Monorepos.**

## Security configuration

The backend refuses to start if the first two variables are missing or unsafe.

| Variable             | Content                                                                                                     |
| -------------------- | ----------------------------------------------------------------------------------------------------------- |
| `AUTHENT_JWT_SECRET` | Private random value, for example the result of `openssl rand -hex 32`                                      |
| `USERS_AUTHORIZED`   | Google emails or Google account ids of the users, separated by commas. Display names are no longer accepted |
| `USERS_ADMIN`        | Same format. Administrators must also be in `USERS_AUTHORIZED`                                              |

## Docker image

The image runs on Node 24 (LTS), like the CI. It writes only in its volumes, so it can run as any user (`--user node`, or `runAsUser` in Kubernetes) who can write in `/frontend`, `/nas`, `/downloaded` and `/progress`.

In `package.json`, `dependencies` only contains what the servers need when they run: everything else, including what the frontend uses, goes in `devDependencies` to keep the image small.

## Versions and releases

Versions are managed by [release-please](https://github.com/googleapis/release-please) from the commit messages ([Conventional Commits](https://www.conventionalcommits.org/)). Never change the version by hand.

| Commit                                | Next version   |
| ------------------------------------- | -------------- |
| `fix: ...`                            | patch          |
| `feat: ...`                           | minor          |
| `fix!: ...` or `BREAKING CHANGE: ...` | major          |
| `chore:`, `docs:`, `ci:`, `test:`...  | no new version |

1. On a pull request, the CI runs the checks and builds the Docker image without publishing it.
2. After the merge on `master`, release-please opens or updates the **Release PR** (version and `CHANGELOG.md`). Nothing is deployed yet.
3. Merging the Release PR creates the release `vX.Y.Z`, publishes `bibulle/seed-me-home:VX.Y.Z` and updates `myKubernetesConfig`, then ArgoCD deploys.

GitHub secrets: `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN` and `ACTIONS_TOKEN` (write access to `myKubernetesConfig`). In the repository settings, _Actions > General > Workflow permissions_, "Allow GitHub Actions to create and approve pull requests" must be checked.

## Quick Start & Documentation

[Nx Documentation](https://nx.dev/angular)

[10-minute video showing all Nx features](https://nx.dev/angular/getting-started/what-is-nx)

[Interactive Tutorial](https://nx.dev/angular/tutorial/01-create-application)

## Adding capabilities to your workspace

Nx supports many plugins which add capabilities for developing different types of applications and different tools.

These capabilities include generating applications, libraries, etc as well as the devtools to test, and build projects as well.

Below are our core plugins:

- [Angular](https://angular.io)
  - `ng add @nx/angular`
- [React](https://reactjs.org)
  - `ng add @nrwl/react`
- Web (no framework frontends)
  - `ng add @nrwl/web`
- [Nest](https://nestjs.com)
  - `ng add @nrwl/nest`
- [Express](https://expressjs.com)
  - `ng add @nrwl/express`
- [Node](https://nodejs.org) 24.15 or later
  - `ng add @nx/node`

There are also many [community plugins](https://nx.dev/nx-community) you could add.

## Generate an application

Run `ng g @nx/angular:app my-app` to generate an application.

> You can use any of the plugins above to generate applications as well.

When using Nx, you can create multiple applications and libraries in the same workspace.

## Generate a library

Run `ng g @nx/angular:lib my-lib` to generate a library.

> You can also use any of the plugins above to generate libraries as well.

Libraries are sharable across libraries and applications. They can be imported from `@seed-me-home/mylib`.

## Development server

Run `ng serve my-app` for a dev server. Navigate to http://localhost:4200/. The app will automatically reload if you change any of the source files.

## Code scaffolding

Run `ng g component my-component --project=my-app` to generate a new component.

## Build

Run `ng build my-app` to build the project. The build artifacts will be stored in the `dist/` directory. Use the `--prod` flag for a production build.

## Running unit tests

Run `ng test my-app` to execute the unit tests via [Jest](https://jestjs.io).

Run `nx affected:test` to execute the unit tests affected by a change.

## Running end-to-end tests

Run `ng e2e my-app` to execute the end-to-end tests via [Cypress](https://www.cypress.io).

Run `nx affected:e2e` to execute the end-to-end tests affected by a change.

## Understand your workspace

Run `nx dep-graph` to see a diagram of the dependencies of your projects.

## Further help

Visit the [Nx Documentation](https://nx.dev/angular) to learn more.

## ☁ Nx Cloud

### Computation Memoization in the Cloud

<p align="center"><img src="https://raw.githubusercontent.com/nrwl/nx/master/images/nx-cloud-card.png"></p>

Nx Cloud pairs with Nx in order to enable you to build and test code more rapidly, by up to 10 times. Even teams that are new to Nx can connect to Nx Cloud and start saving time instantly.

Teams using Nx gain the advantage of building full-stack applications with their preferred framework alongside Nx’s advanced code generation and project dependency graph, plus a unified experience for both frontend and backend developers.

Visit [Nx Cloud](https://nx.app/) to learn more.
