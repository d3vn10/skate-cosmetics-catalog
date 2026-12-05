import sys, unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import apply_flags  # noqa: E402


class ApplyFlagsTest(unittest.TestCase):
    def cfg(self):
        return {'types': {'specialEffects': {'label': 'Special effects'}}, 'items': {
            'items/a': {'specialEffects': {'status': 'confirmed', 'note': 'Fire'}},
            'items/b': {'specialEffects': {'status': 'none'}},
            'items/old': {'specialEffects': {'status': 'suspected', 'note': 'x'}},
        }}

    def test_merge_keeps_human_decisions(self):
        cfg = self.cfg()
        found = {'items/A': {'reason': 'emissive', 'confidence': 'high'},
                 'items/b': {'reason': 'glow', 'confidence': 'medium'},
                 'items/c': {'reason': 'vfx ref', 'confidence': 'low', 'note': 'Glowing eyes'}}
        added, kept, removed = apply_flags.merge(cfg, found, 'specialEffects')
        self.assertEqual((added, kept, removed), (1, 2, 1))
        items = cfg['items']
        self.assertEqual(items['items/a']['specialEffects']['status'], 'confirmed')
        self.assertEqual(items['items/a']['specialEffects']['note'], 'Fire')
        self.assertEqual(items['items/a']['specialEffects']['evidence'], 'emissive')
        self.assertEqual(items['items/b']['specialEffects']['status'], 'none')
        self.assertEqual(items['items/c']['specialEffects'], {'status': 'suspected', 'note': 'Glowing eyes', 'evidence': 'vfx ref', 'confidence': 'low'})
        self.assertNotIn('items/old', items)

    def test_min_confidence_and_new_type(self):
        cfg = {}
        apply_flags.merge(cfg, {'items/x': {'confidence': 'low'}, 'items/y': {'confidence': 'high'}}, 'glow', 'Glow', min_conf='medium')
        self.assertEqual(list(cfg['items']), ['items/y'])
        self.assertEqual(cfg['types']['glow']['label'], 'Glow')
        self.assertEqual(cfg['items']['items/y']['glow']['note'], 'Possible special effect')

    def test_unknown_keys(self):
        cfg = self.cfg()
        manifest = {'items': [{'id': 'x', 'gamePath': 'items/A'}, {'id': 'items/b'}]}
        self.assertEqual(apply_flags.unknown_keys(cfg, manifest), ['items/old'])


if __name__ == '__main__':
    unittest.main()
