import { describe, expect, it } from 'vitest'
import { HttpError, pathAfter, readJson } from './http.ts'

const post = (body: string) => new Request('https://vault.example/api/titles', { method: 'POST', body })

describe('request parsing', () => {
  it('reads an object, and an empty body as an empty object', async () => {
    expect(await readJson(post('{"a":1}'))).toEqual({ a: 1 })
    expect(await readJson(post(''))).toEqual({})
  })

  it.each(['null', '5', '"text"', '{'])('answers 400 to the body %s', async (body) => {
    await expect(readJson(post(body))).rejects.toMatchObject({ status: 400 })
  })

  it('answers 400 to a malformed path', () => {
    expect(pathAfter(new Request('https://vault.example/api/titles/a%20b'), '/api/titles')).toBe('a b')
    expect(() => pathAfter(new Request('https://vault.example/api/titles/%E0%A4%A'), '/api/titles')).toThrow(HttpError)
  })
})
