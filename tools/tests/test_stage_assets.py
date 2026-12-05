import json, subprocess, sys, tempfile, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TOOL = ROOT / 'tools' / 'stage_assets.py'


class StageAssetsTest(unittest.TestCase):
    def setUp(self):
        self.d = Path(tempfile.mkdtemp())
        (self.d / 'data').mkdir()
        (self.d / 'data' / 'ui-icons.json').write_text(json.dumps({'icons': {'a.x': 'icon_a', 'b.y': 'icon_b', 'c.z': 'icon_a'}}))
        (self.d / 'data' / 'brands.json').write_text(json.dumps({'brands': [
            {'id': 'one', 'logo': 'logo_one'}, {'id': 'two'}, {'id': 'three', 'logo': 'https://example.test/x.png'}]}))
        for n in ('ui', 'brands'):
            (self.d / n).mkdir()
        (self.d / 'ui' / 'icon_a.png').write_bytes(b'A')
        (self.d / 'ui' / 'unused.png').write_bytes(b'U')
        (self.d / 'brands' / 'logo_one.png').write_bytes(b'L')

    def run_tool(self, *extra):
        return subprocess.run([sys.executable, '-I', str(TOOL), str(self.d / 'out'), '--root', str(self.d),
                               '--ui', str(self.d / 'ui'), '--brands', str(self.d / 'brands'), *extra],
                              capture_output=True, text=True)

    def test_copies_only_referenced_names_and_reports_missing(self):
        r = self.run_tool()
        self.assertEqual(r.returncode, 1, r.stdout)  # icon_b is missing
        self.assertIn('missing  ui/icon_b.png', r.stderr)
        out = self.d / 'out'
        self.assertEqual((out / 'ui' / 'icon_a.png').read_bytes(), b'A')
        self.assertEqual((out / 'brands' / 'logo_one.png').read_bytes(), b'L')
        self.assertFalse((out / 'ui' / 'unused.png').exists())  # not referenced by the config
        self.assertEqual(sorted(p.name for p in (out / 'brands').iterdir()), ['logo_one.png'])  # URL logos and no-logo brands are skipped

    def test_allow_missing_and_dry_run(self):
        self.assertEqual(self.run_tool('--allow-missing', '--dry-run').returncode, 0)
        self.assertFalse((self.d / 'out').exists())
        self.assertEqual(self.run_tool('--allow-missing').returncode, 0)
        self.assertTrue((self.d / 'out' / 'ui' / 'icon_a.png').exists())


if __name__ == '__main__':
    unittest.main()
