"""List XML entries requiring manual review. A reference is not proof of gameplay parity."""
from collections import Counter
from pathlib import Path
import re
import xml.etree.ElementTree as ET

root = Path(__file__).resolve().parents[1]


def rows(name):
    doc = ET.fromstring((root.parents[1] / 'data' / (name + '.xml')).read_text())
    return [{col.attrib['name']: col.text or '' for col in row.findall('column')}
            for row in doc.iter('table') if row.get('name') == name]


def report(label, entries):
    print(label, len(entries), ' '.join(map(str, entries)))


code = '\n'.join(path.read_text() for path in root.glob('*.ts'))
for name in ('itemtypes', 'attackmodes', 'conditions', 'recipes', 'encounters', 'encountertriggers'):
    print(name, len(rows(name)))

# Include the two separate opening/re-entry paths in the review list.
match = re.search(r'const supported\s*=\s*\[([\d,\s]+)\]', (root / 'places.ts').read_text())
supported = set(map(int, match[1].split(',')))
triggers = [r for r in rows('encountertriggers') if r['nEncounterID'] != '1']
missing = [r['id'] for r in triggers if 'me_' not in r['strName'] and int(r['id']) not in supported]
print('非空触发器已登记', len(triggers)-len(missing), '/', len(triggers))
report('单独处理或未登记的触发器', missing)
fields = Counter(field.strip() for row in rows('conditions')
                 for field in row.get('aFieldNames','').split(',') if field.strip())
report('源码没有同名标识的条件字段（可能另有实现）',
       sorted(f for f in fields if not re.search(r'\b'+re.escape(f)+r'\b', code)))
report('没有消耗配置的远程模式',
       [r['id'] for r in rows('attackmodes') if r['nType']=='1' and not r.get('strChargeProfiles')])
modes = {r['id'] for r in rows('attackmodes')}
refs = {pair.split('=')[-1] for row in rows('itemtypes') for pair in row.get('aAttackModes','').split(',') if pair}
report('物品引用的未知攻击模式', sorted(refs-modes))
