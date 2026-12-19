import unittest

from search_catalog import build_catalog


class SearchCatalogTest(unittest.TestCase):
    def test_location_mapping_and_recursive_tables(self):
        data = build_catalog()
        locations = {row['item']: row for row in data['locations']}
        self.assertEqual(len(locations), 15)
        self.assertEqual(locations['103.6']['encounter'], '55')
        self.assertEqual(locations['103.8']['loot'], ['48'])
        self.assertEqual(locations['103.11']['loot'], ['574'])
        self.assertEqual(locations['103.10']['type'], '0')
        self.assertEqual(sum(r['type'] == '1' for r in locations.values()), 14)
        self.assertIn('578', data['treasureTables'])
        self.assertEqual(len(data['terrain']), 37)
        self.assertEqual(len(data['treasureTables']), 109)
        self.assertIn('392', data['treasureTables'])  # battery contents
        self.assertEqual(data['treasureTables']['196']['bSuppress'], '1')


if __name__ == '__main__':
    unittest.main()
