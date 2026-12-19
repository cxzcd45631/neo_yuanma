"""Extract original search locations and their referenced treasure tables."""

import argparse
import json
from pathlib import Path

from catalog import rows


def build_catalog():
    encounters = {r['id']: r for r in rows('encounters')}
    items = {r['nGroupID'] + '.' + r['nSubgroupID']: r for r in rows('itemtypes')}
    treasures = {r['id']: r for r in rows('treasuretable')}
    locations = []
    for response in encounters['42']['aResponses'].split(','):
        condition, target = response.split('=', 1)
        code = condition.split('x')[0]
        if not code.startswith('103.'):
            continue
        encounter_id = target.split('x')[0]
        encounter = encounters[encounter_id]
        locations.append({
            'item': code, 'name': items[code]['strDesc'], 'encounter': encounter_id,
            'type': encounter['nType'],
            'image': encounter['strImg'], 'loot': encounter['vLoot'].split(','),
            'lootChance': encounter['fLootChance'],
            'accidentChance': encounter['fAccidentChance'],
            'creatureChance': encounter['fCreatureChance'],
            'accidents': encounter['vAccidents'], 'responses': encounter['aResponses'],
        })
    terrain = [{k: r[k] for k in ('id', 'strName', 'nScavengeInitialID',
                                    'nScavengeItemsIDPerHour', 'vLightLevels')}
               for r in rows('hextypes')]
    roots = {table for loc in locations for table in loc['loot'] if table}
    roots.update(r[k] for r in terrain for k in ('nScavengeInitialID', 'nScavengeItemsIDPerHour'))
    # Include all response tables, such as bonus loot supplied by skills or tools.
    for loc in locations:
        for response in loc['responses'].split(','):
            target = response.split('=', 1)[-1].split('x')[0]
            if target in encounters:
                roots.update(filter(None, encounters[target]['vLoot'].split(',')))
    found, pending = {}, list(roots)
    while pending:
        key = pending.pop()
        if key in found or key == '0':
            continue
        if key not in treasures:
            raise ValueError('Missing treasure table ' + key)
        row = treasures[key]
        found[key] = {k: row[k] for k in ('strName', 'aTreasures', 'bNested', 'bSuppress', 'bIdentify')}
        for group in row['aTreasures'].split(','):
            for rule in group.split('|'):
                child = rule.split('x')[0]
                if child and '.' not in child:
                    pending.append(child)
    return {'locations': locations, 'terrain': terrain,
            'treasureTables': dict(sorted(found.items(), key=lambda pair: int(pair[0])))}


def capture(page, out):
    locations = build_catalog()['locations']
    cases = [dict(encounter=int(loc['encounter']), period=period, items=items)
             for loc in locations if loc['type'] == '1' for period in (2, 5)
             for items in ([], ['23.0'], ['100.0'], ['23.0', '100.0'])]
    result = []
    for start in range(0, len(cases), 12):
        batch = cases[start:start + 12]
        result.extend(page.evaluate(
            "async rows => (await neoLab.request({op:'searchPreview',rows})).rows", batch))
    if len(result) != len(cases):
        raise RuntimeError('Incomplete search preview')
    out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(f'original search previews: {len(result)}', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    data = build_catalog()
    args.out.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(f"locations={len(data['locations'])} terrain={len(data['terrain'])} tables={len(data['treasureTables'])}")
