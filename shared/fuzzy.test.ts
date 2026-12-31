import { describe, expect, it } from 'vitest'
import { closeness, closest, corrected } from './fuzzy.ts'

const vault = ['Inception', 'Interstellar', 'The Dark Knight', 'Dark', 'Avengers: Endgame', 'The Godfather', 'Spider-Man: No Way Home', 'Attack on Titan', 'The Lord of the Rings', 'War', 'Mother', 'Pokémon', 'Jaane Tu... Ya Jaane Na', '進撃の巨人'].map((title) => ({ title }))
const first = (typed: string) => closest(typed, vault)[0]?.title

describe('closest titles', () => {
  it.each([
    ['incepton', 'Inception'],
    ['intersteller', 'Interstellar'],
    ['imterstelar', 'Interstellar'],
    ['dark knigt', 'The Dark Knight'],
    ['avengrs', 'Avengers: Endgame'],
    ['godfahter', 'The Godfather'],
    ['spidrman', 'Spider-Man: No Way Home'],
    ['atack on titan', 'Attack on Titan'],
    ['lord of teh rings', 'The Lord of the Rings'],
    ['pokmon', 'Pokémon'],
    ['jane tu ya jaane na', 'Jaane Tu... Ya Jaane Na'],
    ['intrest', 'Interstellar'],
    ['incepton 2010', 'Inception'],
    ['atack on titan season 2', 'Attack on Titan'],
  ])('%s finds %s', (typed, title) => expect(first(typed)).toBe(title))

  it('never takes one number for another', () => {
    expect(closeness('toy story 3', 'Toy Story 4')).toBe(0)
    expect(closeness('toy story 3', 'Toy Story 3')).toBe(1)
    expect(closeness('toy stroy 3', 'Toy Story 3')).toBeGreaterThan(0)
  })

  it('corrects only the misspelled words', () => {
    expect(corrected('avengrs', 'Avengers: Endgame')).toBe('avengers')
    expect(corrected('dark knigt', 'The Dark Knight Rises')).toBe('dark knight')
    expect(corrected('dark', 'The Dark Knight')).toBeNull()
    expect(corrected('greys anatmy', "Grey's Anatomy")).toBe('greys anatomy')
    // "jhon" is fixed but "wck" is too short to be sure of, so the whole name is the better search.
    expect(corrected('jhon wck', 'John Wick')).toBeNull()
  })

  it('puts the exact name first', () => {
    expect(first('dark')).toBe('Dark')
    expect(closeness('dark', 'Dark')).toBeGreaterThan(closeness('dark', 'The Dark Knight'))
  })

  it.each(['car', 'them', 'dark 2', 'the r', 'zzzzqqqq', 'dark matter', '&', ''])('%j finds nothing', (typed) => expect(closest(typed, vault)).toEqual([]))
})
