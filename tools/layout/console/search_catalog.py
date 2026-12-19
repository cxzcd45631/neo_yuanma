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
                elif row['bSuppress'] != '1' and child in items:
                    item = items[child]
                    if item['aCapacities'] and item['nTreasureID']:
                        pending.append(item['nTreasureID'])
    return {'locations': locations, 'terrain': terrain,
            'treasureTables': dict(sorted(found.items(), key=lambda pair: int(pair[0])))}


def capture_drops(page, out):
    cases = [dict(table=t) for t in ['179', '196', '505', '506', '507', '508'] + ['412'] * 12 + ['20', '32', '33', '62', '63', '64', '65']]
    result = page.evaluate("async rows => (await neoLab.request({op:'searchPreview',rows})).rows", cases)
    if [r['table'] for r in result] != [r['table'] for r in cases]:
        raise RuntimeError('Incomplete search drops')
    out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def capture(page, out):
    locations = build_catalog()['locations']
    combinations = [
        [], ['23.0'], ['100.0'], ['23.0', '100.0'],
        ['34.0'], ['34.1'], ['102.3'], ['91.10'], ['91.12'], ['91.11'],
        ['91.4', '91.8'], ['91.12', '91.11'], ['91.10', '23.0', '100.0'],
        ['34.1', '23.0', '91.8'], ['102.3', '91.12', '91.11'],
    ]
    cases = [dict(night=bool({'91.10','102.3'}.intersection(items)), encounter=int(loc['encounter']), period=period, items=items)
             for loc in locations if loc['type'] == '1' for period in (2, 5)
             for items in combinations]
    result = []
    for start in range(0, len(cases), 12):
        batch = cases[start:start + 12]
        result.extend(page.evaluate(
            "async rows => (await neoLab.request({op:'searchPreview',rows})).rows", batch))
    if len(result) != len(cases):
        raise RuntimeError('Incomplete search preview')
    out.write_text('[\n' + ',\n'.join(json.dumps(r, ensure_ascii=False) for r in result) + '\n]' + '\n', encoding='utf8')
    print(f'original search previews: {len(result)}', flush=True)


def capture_refresh(page, out):
    steps = [
        dict(hour=1, visible=False), dict(hour=1, passable=False), dict(hour=1),
        dict(hour=1, take=1), dict(hour=1.5), dict(hour=2), dict(hour=3.25),
        dict(hour=5.25), dict(hour=8), dict(hour=8, take=2), dict(hour=9, take=5),
        dict(hour=410), dict(hour=410, take=5),
    ]
    rows = page.evaluate("async steps => (await neoLab.request({op:'searchRefresh',steps})).rows", steps)
    if len(rows) != len(steps):
        raise RuntimeError('Incomplete refresh capture')
    out.write_text(json.dumps(rows, indent=2) + '\n', encoding='utf8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    data = build_catalog()
    args.out.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(f"locations={len(data['locations'])} terrain={len(data['terrain'])} tables={len(data['treasureTables'])}")
