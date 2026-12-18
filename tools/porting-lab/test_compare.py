"""Protocol and negative controls. No Flash installation needed."""

import unittest
from copy import deepcopy
from compare import Invalid, ROUTE, compare, difference, invariant, normalize


def toggle(side):
    rows = []

    def add(phase, data=None):
        rows.append(dict(run="test", v=1, seq=len(rows) + 1, phase=phase, data=data))

    add("hello")
    if side == "as3":
        for name in ("loaded", "menu", "newGame"):
            add(name)
        for click in (1, 2):
            add("skills", dict(click=click))
    for node, key in ROUTE:
        add("choice", dict(node=node, key=key))
    s = dict(
        running=False,
        hidden=False,
        ap=5,
        reserve=1,
        runEnabled=True,
        x=20,
        y=164,
        food=0,
        water=0,
        debt=0,
        time=0,
    )
    add("ready", s.copy())
    for i in (1, 2):
        tag = dict(step=i, action="run")
        add("before", dict(tag, state=s.copy()))
        add("accepted", tag)
        s["running"] = not s["running"]
        add("settled", dict(tag, state=s.copy(), extra={}))
    s.update(reserve=0, runEnabled=False)
    tag = dict(step=3, action="disabled")
    add("before", dict(tag, state=s.copy()))
    add("rejected", dict(tag, state=s.copy(), reason="disabled"))
    add("done")
    return rows


class Protocol(unittest.TestCase):
    def setUp(self):
        self.left = toggle("as3")
        self.right = toggle("web")

    def result(self):
        return compare(self.left, self.right, "test", "run-toggle")

    def test_success(self):
        self.assertEqual(self.result()[0], 0)

    def test_first_difference(self):
        self.right[-7]["data"]["state"]["ap"] = 4
        code, d = self.result()
        self.assertEqual((code, d["step"], d["field"]), (1, 1, "after.ap"))

    def test_duplicate(self):
        self.right.insert(10, self.right[10])
        with self.assertRaises(Invalid):
            self.result()

    def test_missing_done(self):
        self.right.pop()
        with self.assertRaises(Invalid):
            self.result()

    def test_same_noop(self):
        for side in (self.left, self.right):
            side[-7]["data"]["state"]["running"] = False
        self.assertEqual(self.result()[0], 1)

    def test_wrong_run(self):
        self.right[0]["run"] = "old"
        with self.assertRaises(Invalid):
            self.result()

    def test_missing_value(self):
        self.left[-7]["data"]["state"]["ap"] = None
        with self.assertRaises(Invalid):
            self.result()

    def test_initial_difference(self):
        self.right[7]["data"]["ap"] = 0
        self.assertEqual(self.result()[0], 3)

    def test_misordered_action(self):
        self.right[-2]["data"]["step"] = 1
        with self.assertRaises(Invalid):
            self.result()

    def test_quantity_and_container_identity(self):
        p = dict(item="55.4", count=3, children=[])
        q = dict(p, count=10)
        tree = dict(piles=[dict(item="11.5", count=1, children=[p, q])])
        r = deepcopy(tree)
        r["piles"][0]["children"].reverse()
        normalize(r)
        self.assertIsNone(difference(tree, r))
        r["piles"].append(r["piles"][0]["children"].pop())
        self.assertIsNotNone(difference(tree, r))

    def test_false_not_zero(self):
        self.assertIsNotNone(difference({"ap": False}, {"ap": 0}))

    def test_missed_hour(self):
        self.assertFalse(invariant("end", dict(time=0), dict(time=0), {}))
