# Contributing

The step list every feature follows, human or agent.

## Where does my code go

| I am adding | Layer | Folder |
|---|---|---|
| an HTTP endpoint | route plus controller | `modules/<name>/` |
| a business rule | service | `modules/<name>/` |
| a database query | repository | `modules/<name>/` |
| a schema change | migration | `db/migrations/` |
| input validation | schema | `modules/<name>/<name>.schema.ts` |
| a background task | job | `modules/<name>/jobs/` |
| a third-party API call | adapter | `services/<vendor>/` |
| a cross cutting request step | middleware | `middleware/` |
| a pure helper | util | `utils/` |
| a shared contract | type | `types/` |
| a shared test helper | test | `test/` |

## The ten steps

1. Search `docs/04-modules-and-endpoints.md` first. If it exists, extend it.
2. Pick one layer from the table above.
3. Copy the matching template from `docs/templates/`.
4. Create or update the module files. Add the `index.ts` barrel.
5. Write `x.schema.ts` and `x.types.ts` before any logic.
6. Add a migration if persistence changes.
7. Write the repository method, then the service rule.
8. Add the controller and route, with guards.
9. Update the module and endpoint registry rows.
10. Run tests, lint, and the full build.

## Worked example: coupon validation endpoint

| Step | File | Change |
|---|---|---|
| 1 | `docs/04-modules-and-endpoints.md` | check for an existing coupon route, none |
| 2 | layer | module, service, repository, route |
| 3 | `docs/templates/module.md` | copy |
| 4 | `modules/coupons/` | module file set |
| 5 | `coupons.schema.ts`, `coupons.types.ts` | `code`, `cartTotal`, result |
| 6 | `db/migrations/20260102_add_coupons.ts` | `coupons` table |
| 7 | `coupons.repository.ts`, `coupons.service.ts` | lookup and rule |
| 8 | `coupons.controller.ts`, `coupons.routes.ts` | `POST /v1/coupons/validate` |
| 9 | `docs/04-modules-and-endpoints.md` | new module and endpoint rows |
| 10 | checks | tests, lint, build pass |

## Do not

| Do not | Why |
|---|---|
| call the database from a controller | one transaction boundary |
| call `process.env` outside config | one validated env object |
| put business rules in middleware | hard to test |
| query another module's table directly | ownership gets blurred |
| skip input validation at the route | malformed input reaches services |
| edit a migration already applied in production | history diverges |
| add a module without a registry row | the next person builds it again |

## Definition of done

- [ ] folder and file names follow `docs/05-naming-conventions.md`
- [ ] barrel added or updated
- [ ] input schema validates every boundary value
- [ ] no `any` in types
- [ ] repository query tested against the test database
- [ ] service has success and failure tests
- [ ] route has auth, validation, and error tests
- [ ] registry rows updated
- [ ] `pnpm test`, `pnpm lint`, `pnpm build` pass
