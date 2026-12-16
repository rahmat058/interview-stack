# Template: test

Path: `src/modules/x/x.test.ts`

Tests sit next to the module they verify. One behaviour per test name.

## Service test

```ts
describe('XService.create', () => {
  it('returns the created item', async () => {
    const repo = createXRepositoryFake()
    const service = new XService(repo)

    const result = await service.create({ name: 'demo' })

    expect(result.name).toBe('demo')
  })

  it('does not publish when the repository fails', async () => {
    const repo = createXRepositoryFake({ failCreate: true })
    const events = createEventBusFake()
    const service = new XService(repo, clockFake, events)

    await expect(service.create({ name: 'demo' })).rejects.toThrow()
    expect(events.published).toHaveLength(0)
  })
})
```

## Route test

```ts
it('returns 401 without a token', async () => {
  const response = await request(app).get('/v1/x')
  expect(response.status).toBe(401)
})

it('returns 422 for invalid input', async () => {
  const response = await request(app)
    .post('/v1/x')
    .set('authorization', `Bearer ${token}`)
    .send({})

  expect(response.status).toBe(422)
})
```

## Checklist

- [ ] success and main failure paths covered
- [ ] auth and validation covered on routes
- [ ] repositories use a real test database and rollback
- [ ] external providers replaced at the adapter boundary
- [ ] no shared mutable test data
