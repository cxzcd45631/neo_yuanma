// Explicit playable subgraph of encounters.xml. Keep the original response
// requirements, probabilities and positive/negative condition references.
export function importStory({ rows, events, conditions, modifier, pngUrl }) {
  const ids = new Set([
    ...Array.from({ length: 27 }, (_, i) => 812 + i), 886, 887, 888, 889,
    2, 3, 4, 6, 7, 8, 11, 12, 14, 15, 16, 17, 19, 20, 21, 22, 24, 66, 68, 107,
    108, 1320, 2115, 2116, 2117, 27, 84, 85, 86, 88, 89, 98, 129, 70, 2250,
    2251, 2252, 134, 1190, 1191, 766, 787, 778, 779, 780, 1022, 936, 933, 931,
    939, 938, 941, 942, 943, 945, 935, 1124, 1106, 1107, 1108, 1109, 1110, 1111,
    1113, 1114, 1115, 1116, 1117, 1118, 1119, 1120, 1121, 1122, 1173, 1175,
    1176, 1907, 1908, 1909, 1910, 1911, 1912, 1913, 2094, 2100, 2103, 1925, 1914,
    1926, 1927, 1929, 1930, 1933, 2092, 1936, 1937, 1938, 1939, 1940, 1941,
    1942, 1943, 1944, 2160, 2186, 2091, 1945, 1946, 1948, 1949, 1953, 1954,
    1955, 1956, 1965, 1966, 1967, 1968, 1970, 1971, 1972, 1975, 1976, 1979,
    1982, 1983, 1984, 1985, 1988, 1991, 1916, 2018, 2022, 2023, 2024, 2025, 2026,
    2027, 2028, 2029, 2030, 2031, 2036, 2037, 2038, 2039, 2040, 2041, 2042,
    2043, 2044, 2054, 2055, 2056, 2057, 2058, 2059, 2099, 2088, 2061, 2066,
    2050, 2051, 2068, 2069, 2072, 2077, 2080, 2089, 2090, 2185, 2198,
  ])
  const triggers = Object.values(rows('encountertriggers'))
    .filter((r) => ids.has(r.nEncounterID))
    .map((r) => ({
      id: r.nEncounterID,
      unique: !!r.bUnique,
      area: r.bLocBased ? r.aArea.split(',').map(Number) : [],
      terrain: r.bHexBased ? String(r.aHexTypes).split(',').map(Number) : [],
    }))
  // Expand all continuations of the randomized one-shot events, including
  // low probability branches outside the sequential range of encounter IDs.
  const roots = Object.values(rows('encountertriggers'))
    .filter((r) => r.strName?.startsWith('me_'))
    .map((r) => r.nEncounterID)
  const moral = new Set(roots)
  for (const id of moral) {
    ids.add(id)
    for (const part of String(events[id].aResponses ?? '').split(',')) {
      const target = Number(part.split('=')[1]?.split('x')[0])
      if (target > 1) moral.add(target)
    }
  }
  const pictures = {}
  const numbers = (v) =>
    String(v ?? '')
      .split(',')
      .map(Number)
      .filter((n) => n && n !== 1)
  const nodes = {},
    effects = {}
  for (const id of ids) {
    const r = events[id]
    const edges = []
    for (const entry of String(r.aResponses ?? '').split(',')) {
      const [needs, result] = entry.split('=')
      if (!result) continue
      const [dest, weight] = result.split('x').map(Number)
      if (dest === id || (dest !== 1 && !ids.has(dest))) continue
      edges.push({
        needs: needs
          .split('+')
          .filter(Boolean)
          .map((t) => t.split('x')[0]),
        dest,
        weight,
      })
    }
    const flags = numbers(r.aConditions)
    for (const f of flags.filter((f) => f > 0)) {
      const c = conditions[f]
      effects[f] = {
        name: c.strName,
        fatal: !!c.bFatal,
        cut: modifier(f, 'WoundCut'),
        blunt: modifier(f, 'WoundBruise'),
        heat: modifier(f, 'fCoreTemp'),
        morality: modifier(f, 'm_nMorality'),
        cash: modifier(f, 'Money'),
        loss: modifier(f, 'LoseRandomItem'),
        clear: modifier(f, 'LoseAllItems'),
        sleep: modifier(f, 'fSleepDebt'),
        food: modifier(f, 'fFoodDebt'),
        water: modifier(f, 'fWaterDebt'),
        summary: c.bDisplayGameOver
          ? String(c.strDesc ?? '').replaceAll('&lt;us&gt;', '你')
          : '',
      }
    }
    if (r.strImg && r.strImg !== 'EncBlank.png')
      pictures[r.strImg] ??= pngUrl(r.strImg)
    nodes[id] = {
      title: r.strName ?? '',
      body: String(r.strDesc ?? '')
        .replaceAll('&lt;', '<')
        .replaceAll('&gt;', '>')
        .replaceAll('&amp;', '&'),
      pic: r.strImg,
      pre: numbers(r.aPreConditions),
      flags,
      edges,
      loot: r.nTreasureID,
      removeLoot: r.nRemoveTreasureID,
    }
  }
  const ingredients = rows('ingredients', 'nID')
  const requirements = {}
  for (const scene of Object.values(nodes)) {
    for (const { needs } of scene.edges)
      for (const key of needs) {
        if (key.includes('.')) continue
        const r = ingredients[key]
        const props = (v) =>
          String(v ?? '')
            .split(',')
            .map(Number)
            .filter(Boolean)
        requirements[key] = {
          name: r.strName,
          required: props(r.strRequiredProps),
          forbidden: props(r.strForbidProps),
        }
      }
  }
  return { nodes, effects, triggers, roots, pictures, requirements }
}
