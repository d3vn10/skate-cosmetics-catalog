import os, sys, tempfile, time, unittest
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import apply_models, prepare_models  # noqa: E402


def opts(**kw):
    base = dict(compress='meshopt', texture_compress='webp', texture_size=1024, size=[], simplify_ratio=0.0,
                simplify_error=0.0001, extra=[], overwrite=False)
    base.update(kw)
    return SimpleNamespace(**base)


def touch(path, data=b'glTF'):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


class PrepareModelsTest(unittest.TestCase):
    def test_args_defaults_and_options(self):
        a = prepare_models.optimize_args(opts(), 1024)
        self.assertEqual(a[:6], ['--compress', 'meshopt', '--texture-compress', 'webp', '--texture-size', '1024'])
        self.assertIn('--simplify', a)
        self.assertEqual(a[a.index('--simplify') + 1], 'false')
        a = prepare_models.optimize_args(opts(compress='none', texture_compress='none', simplify_ratio=0.5,
                                              extra=['--join=false']), 512)
        self.assertEqual(a[1], 'false')
        self.assertEqual(a[3], 'false')
        self.assertIn('--simplify-ratio', a)
        self.assertEqual(a[-1], '--join=false')

    def test_size_rules(self):
        sizes = prepare_models.parse_sizes(['build-kit/=2048', 'hats=256'])
        self.assertEqual(prepare_models.texture_size('items/build-kit/rail', sizes, 1024), 2048)
        self.assertEqual(prepare_models.texture_size('items/cust_hats/x', sizes, 1024), 256)
        self.assertEqual(prepare_models.texture_size('items/decks/x', sizes, 1024), 1024)
        with self.assertRaises(ValueError):
            prepare_models.parse_sizes(['nope'])

    def test_plan_filters_names_and_skips_fresh(self):
        with tempfile.TemporaryDirectory() as d:
            src, dst = Path(d, 'raw'), Path(d, 'web')
            touch(src / 'items/cust_hats/a.glb')
            touch(src / 'items/cust_hats/b.gltf')
            touch(src / 'items/.hidden/c.glb')
            touch(src / 'items/readme.txt')
            jobs = prepare_models.plan(src, dst, opts())
            self.assertEqual([j[2] for j in jobs], ['items/cust_hats/a', 'items/cust_hats/b'])
            self.assertTrue(str(jobs[1][1]).endswith('b.glb'))
            jobs = prepare_models.plan(src, dst, opts(), names={'items/cust_hats/a'})
            self.assertEqual([j[2] for j in jobs], ['items/cust_hats/a'])

            out = dst / 'items/cust_hats/a.glb'
            touch(out)
            later = time.time() + 5
            os.utime(out, (later, later))
            args = prepare_models.optimize_args(opts(), 1024)
            stamp = {'items/cust_hats/a': args}
            self.assertEqual(prepare_models.plan(src, dst, opts(), {'items/cust_hats/a'}, stamp)[0][4], 'skip')
            self.assertEqual(prepare_models.plan(src, dst, opts(texture_size=512), {'items/cust_hats/a'}, stamp)[0][4], 'convert')
            self.assertEqual(prepare_models.plan(src, dst, opts(overwrite=True), {'items/cust_hats/a'}, stamp)[0][4], 'convert')


class ApplyModelsTest(unittest.TestCase):
    def manifest(self):
        return {'game': {'name': 'x'}, 'items': [
            {'id': 'a', 'gamePath': 'items/cust_hats/Own_Hat_A'},
            {'id': 'b', 'gamePath': 'items/decks/deck_b', 'gameModel': 'old'},
            {'id': 'c'},
        ]}

    def test_keys_from_folder_and_list(self):
        with tempfile.TemporaryDirectory() as d:
            touch(Path(d, 'items/cust_hats/own_hat_a.glb'))
            touch(Path(d, 'items/.x/hidden.glb'))
            touch(Path(d, 'notes.txt'))
            self.assertEqual(apply_models.model_keys(d), {'items/cust_hats/own_hat_a'})
            lst = Path(d, 'list.txt')
            lst.write_text('# comment\nitems/decks/deck_b.glb\n\nitems/x\n', encoding='utf-8')
            self.assertEqual(apply_models.model_keys(lst), {'items/decks/deck_b', 'items/x'})

    def test_apply_exact_case_insensitive_and_clears(self):
        m = self.manifest()
        linked, unmatched = apply_models.apply(m, {'items/cust_hats/own_hat_a', 'items/nothing'}, base='3d', ext='glb')
        self.assertEqual(linked, 1)
        self.assertEqual(unmatched, ['items/nothing'])
        self.assertEqual(m['items'][0]['gameModel'], 'items/cust_hats/own_hat_a')
        self.assertNotIn('gameModel', m['items'][1])
        self.assertEqual(m['game']['modelBase'], '3d')
        self.assertEqual(m['game']['modelExt'], 'glb')

    def test_other_key_field(self):
        m = self.manifest()
        linked, _ = apply_models.apply(m, {'c'}, key_field='id')
        self.assertEqual(linked, 1)
        self.assertEqual(m['items'][2]['gameModel'], 'c')
        self.assertNotIn('modelBase', m['game'])


if __name__ == '__main__':
    unittest.main()
