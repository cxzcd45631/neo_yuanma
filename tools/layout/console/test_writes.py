import re
import unittest

from writes import SOURCE, inventory, split


class WriteSitesTest(unittest.TestCase):
    def test_compound(self):
        self.assertEqual(split("a[b][c[d++]] += delta;"), ("", "a[b]", "c[d++]", " += delta"))
        self.assertEqual(split("delete d[k];"), ("delete ", "d", "k", ""))
        self.assertEqual(split("++this.m[k];"), ("++", "this.m", "k", ""))
        self.assertIsNone(split("if(a[b] == c)"))
        self.assertIsNone(split("v = a[b++];"))

    def test_original_tree(self):
        indexed = dotted = 0
        for file in SOURCE.rglob("*.as"):
            source = file.read_text()
            sites = list(inventory(source))
            seen = {line for line, _, _ in sites}
            for number, statement in enumerate(source.splitlines(), 1):
                if re.search(r"\]\s*(?:[-+*/%&|^]?=[^=]|\+\+|--)", statement):
                    self.assertIn(number, seen, f"{file}:{number}")
            indexed += sum(not dot for _, _, dot in sites)
            dotted += sum(bool(dot) for _, _, dot in sites)
        self.assertEqual((indexed, dotted), (1332, 26))
