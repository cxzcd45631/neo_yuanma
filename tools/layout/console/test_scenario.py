"""Offline checks for replay comparison and the embedded report."""
import tempfile
import unittest
from pathlib import Path

from scenario import render, stable


class ScenarioTest(unittest.TestCase):
    def test_instance_numbers_and_order(self):
        a = {"type": 1, "x": 2, "items": {"1": {"type": "23.0", "count": 1}}}
        b = {"type": 1, "x": 3}
        c = {**a, "items": {"5": a["items"]["1"]}}
        left = stable({"actors": {"4": a, "5": b}})
        self.assertEqual(left, stable({"actors": {"1": b, "2": c}}))
        self.assertNotEqual(left, stable({"actors": {"1": b, "2": c, "3": c}}))
        self.assertNotEqual(left, stable({"actors": {"1": b, "2": {**c, "x": 4}}}))

    def test_report_text(self):
        with tempfile.TemporaryDirectory() as tmp:
            render(Path(tmp), {"checkpoint": "private-save", "film": {"save":"frame-save", "steps":[]}, "name": "</script><img>"})
            text = (Path(tmp) / "index.html").read_text()
            self.assertNotIn("private-save", text)
            self.assertNotIn("frame-save", text)
            self.assertNotIn("</script><img>", text)
            self.assertIn(r"\u003c/script>", text)
