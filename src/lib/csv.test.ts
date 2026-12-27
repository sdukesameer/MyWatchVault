import { describe, expect, it } from 'vitest'
import { toTitle } from '@shared/normalize'
import { rowsFromCSV, toCSV } from './csv'

const titles = (text: string) => rowsFromCSV(text).map((r) => r.title)

describe('CSV import', () => {
  it('keeps a semicolon inside a title', () => {
    expect(titles('Title,Year\nSteins;Gate,2011\n')).toEqual(['Steins;Gate'])
    expect(titles('Steins;Gate\nDark\n')).toEqual(['Steins;Gate', 'Dark'])
  })

  it('reads semicolon and tab separated files', () => {
    expect(rowsFromCSV('Title;Year\nDark;2017\n')).toMatchObject([{ title: 'Dark', year: 2017 }])
    expect(rowsFromCSV('Title\tYear\nLove, Death & Robots\t2019\n')).toMatchObject([{ title: 'Love, Death & Robots', year: 2019 }])
  })

  it('reads separated files that have no header', () => {
    expect(titles('Dark\t2017\nFrieren\t2023\n')).toEqual(['Dark', 'Frieren'])
    expect(titles('Dark;2017\nFrieren;2023\n')).toEqual(['Dark', 'Frieren'])
    expect(titles('Dark;2017\nFrieren;\n')).toEqual(['Dark', 'Frieren'])
    expect(titles('Dark;completed\nFrieren;watching\n')).toEqual(['Dark', 'Frieren'])
    expect(titles('Steins;Gate\nChaos;Head\n')).toEqual(['Steins;Gate', 'Chaos;Head'])
  })

  it('uses one rating scale for the whole file', () => {
    // A 4 next to a 9 is 4 out of 10, so two stars and not four.
    expect(rowsFromCSV('Title,Rating\nA,9\nB,4\n').map((r) => r.rating)).toEqual([5, 2])
    expect(rowsFromCSV('Title,Rating\nA,5\nB,4\n').map((r) => r.rating)).toEqual([5, 4])
  })

  it('reads back its own export', () => {
    const t = toTitle({ title: 'Say "hi"; a, b', year: 2020, kind: 'movie', status: 'completed', rating: 4, notes: 'two\nlines' }, '2026-12-18T10:00:00.000Z')!
    expect(rowsFromCSV(toCSV([t]))).toEqual([{ title: 'Say "hi"; a, b', year: 2020, kind: 'movie', status: 'completed', rating: 4 }])
  })
})
