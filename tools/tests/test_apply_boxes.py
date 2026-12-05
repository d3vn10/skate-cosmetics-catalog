import json, subprocess, sys, tempfile, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TOOL = ROOT / 'tools' / 'apply_boxes.py'


class ApplyBoxesTest(unittest.TestCase):
    def run_tool(self, items, boxes, pools=None, extra=()):
        d = Path(tempfile.mkdtemp())
        (d / 'm.json').write_text(json.dumps({'game': {}, 'items': items}))
        (d / 'b.json').write_text(json.dumps(boxes))
        args = [sys.executable, '-I', str(TOOL), '--manifest', str(d / 'm.json'), '--boxes', str(d / 'b.json')]
        if pools is not None:
            (d / 'p.json').write_text(json.dumps(pools)); args += ['--pools', str(d / 'p.json')]
        r = subprocess.run(args + list(extra), capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        return json.loads((d / 'm.json').read_text()), json.loads((d / 'b.json').read_text()), r

    def test_levels_pools_and_rerun(self):
        items = [{'id': 'a', 'gamePath': 'items/tops/own_top_a_00001'}, {'id': 'b'}, {'id': 'c', 'district': {'id': 'x', 'level': 9, 'box': 'old'}}]
        boxes = {'currency': 'rip-chips', 'districts': [{'id': 'hm', 'name': 'Hedgemont', 'firstLevel': 2, 'boxes': [
            {'id': 'hm-staples', 'name': 'Staples Box', 'price': 150, 'poolSize': 2, 'items': ['b']},
            {'id': 'hm-diy', 'name': 'DIY Box', 'price': 250, 'level': 7, 'items': []}]}]}
        pools = [{'district': 'Hedgemont', 'box': 'DIY', 'items': ['own_top_a_00001']}, {'box': 'Nope', 'items': ['b']}]
        m, b, r = self.run_tool(items, boxes, pools, ['--write-boxes'])
        by = {i['id']: i for i in m['items']}
        self.assertEqual(by['b']['district'], {'id': 'hm', 'level': 2, 'box': 'hm-staples'})
        self.assertEqual(by['a']['district'], {'id': 'hm', 'level': 7, 'box': 'hm-diy'})
        self.assertNotIn('district', by['c'])
        self.assertEqual(m['districts'], [{'id': 'hm', 'name': 'Hedgemont', 'icon': ''}])
        self.assertEqual([(x['id'], x['level'], x['poolFound'], x['currency']) for x in m['boxes']],
                         [('hm-staples', 2, 1, 'rip-chips'), ('hm-diy', 7, 1, 'rip-chips')])
        self.assertEqual(b['districts'][0]['boxes'][1]['items'], ['own_top_a_00001'])
        self.assertIn('Nope', r.stderr)

    def test_repo_boxes_file_is_valid(self):
        cfg = json.loads((ROOT / 'data' / 'district_boxes.json').read_text())
        ids = [b['id'] for d in cfg['districts'] for b in d['boxes']]
        self.assertEqual(len(ids), len(set(ids)))
        self.assertEqual([len(d['boxes']) for d in cfg['districts']], [10, 10, 9])


if __name__ == '__main__':
    unittest.main()
