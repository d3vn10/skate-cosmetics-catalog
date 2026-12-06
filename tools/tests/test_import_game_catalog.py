import json, subprocess, sys, tempfile, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TOOL = ROOT / 'tools' / 'import_game_catalog.py'


def game_item(path, item_type='DelMarCustomizationItemData', fields=None, refs=()):
    return {'path': path, 'item_type': item_type, 'fields': fields or {},
            'references': [{'name': n, 'type': 'TextureAsset', 'depth': 2, 'via': '',
                            'texture': {'width': w, 'height': w}} for n, w in refs]}


class ImportTest(unittest.TestCase):
    def run_tool(self, cats, links=None, overrides=None, manifest=None):
        d = Path(tempfile.mkdtemp())
        args = [sys.executable, '-I', str(TOOL), '--manifest', str(d / 'm.json'), '--out', str(d / 'out.json')]
        (d / 'm.json').write_text(json.dumps(manifest or {
            'game': {'notes': 'x'}, 'categories': [{'id': 'tops', 'name': 'Tops'}],
            'rarities': [{'id': 'unconfirmed', 'name': 'Unconfirmed'}],
            'items': [{'id': 'tops_curated', 'name': 'Curated Tee', 'category': 'tops', 'rarity': 'unconfirmed', 'price': None}]}))
        for label, items in cats:
            (d / f'{label}.json').write_text(json.dumps({'items': items}))
            args += ['--catalog', f'{label}={d / (label + ".json")}']
        if links:
            (d / 'l.json').write_text(json.dumps(links)); args += ['--links', str(d / 'l.json')]
        if overrides:
            (d / 'o.json').write_text(json.dumps(overrides)); args += ['--overrides', str(d / 'o.json')]
        r = subprocess.run(args, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        return json.loads((d / 'out.json').read_text()), d, args

    def test_merge_categories_names_thumbs(self):
        a = [game_item('items/cust_tops/own_gen_shirt_cropcrewneck_00001')]
        b = a + [
            game_item('items/cust_tops/own_gen_shirt_cropcrewneck_00002'),
            game_item('items/cust_socks/own_sock_adidas_midcalfmedium_00001',
                      refs=[('thumbnail/tool/own_sock_adidas_midcalfmedium_00001', 256),
                            ('thumbnail/tool/own_sock_adidas_midcalfmedium_00001_lrg', 768)]),
            game_item('items/bkrails/own_bkrails_x_00001', 'BuildKitItemData', {'DisplayName': 'Flat Rail'})]
        out, *_ = self.run_tool([('60929', a), ('61013', b)])
        items = {i['gamePath']: i for i in out['items'] if 'gamePath' in i}
        self.assertEqual(len(out['items']), 5)
        self.assertEqual(out['items'][0]['id'], 'tops_curated')
        sock = items['items/cust_socks/own_sock_adidas_midcalfmedium_00001']
        self.assertEqual(sock['category'], 'socks')
        self.assertEqual(sock['name'], 'Adidas Midcalfmedium')
        self.assertEqual(sock['gameThumb'], 'thumbnail/tool/own_sock_adidas_midcalfmedium_00001')
        self.assertTrue(sock['gameThumbLarge'].endswith('_lrg'))
        self.assertIn('only-in-61013', sock['tags'])
        self.assertEqual(sock['rarity'], 'unconfirmed'); self.assertIsNone(sock['price'])
        self.assertEqual(items['items/bkrails/own_bkrails_x_00001']['name'], 'Flat Rail')
        self.assertEqual(items['items/bkrails/own_bkrails_x_00001']['nameSource'], 'game')
        t1 = items['items/cust_tops/own_gen_shirt_cropcrewneck_00001']
        self.assertEqual(t1['name'], 'Shirt Cropcrewneck (1)')   # duplicate names get the variant number
        self.assertEqual(t1['gameBuilds'], ['60929', '61013'])
        self.assertTrue(any(c['id'] == 'socks' for c in out['categories']))

    def test_idempotent_links_overrides(self):
        a = [game_item('items/cust_tops/own_gen_shirt_a_00001')]
        out, d, args = self.run_tool([('61013', a)], links={'tops_curated': 'items/cust_tops/own_gen_shirt_a_00001'},
                                     overrides={})
        self.assertEqual(len(out['items']), 1)
        self.assertEqual(out['items'][0]['origin'], 'curated-linked')
        # re-run on its own output: same result, no duplicates; then drop the link and a game item appears
        args2 = [x if x != str(d / 'm.json') else str(d / 'out.json') for x in args]
        subprocess.run(args2, check=True, capture_output=True)
        again = json.loads((d / 'out.json').read_text())
        self.assertEqual(len(again['items']), 1)
        i = args2.index('--links'); del args2[i:i + 2]
        subprocess.run(args2, check=True, capture_output=True)
        final = json.loads((d / 'out.json').read_text())
        self.assertEqual(len(final['items']), 2)
        self.assertNotIn('gamePath', final['items'][0])

    def test_image_base_option(self):
        a = [game_item('items/cust_tops/own_gen_shirt_a_00001')]
        out, d, args = self.run_tool([('61013', a)])
        self.assertNotIn('imageBase', out['game'])
        subprocess.run(args + ['--image-base', 'img'], check=True, capture_output=True)
        self.assertEqual(json.loads((d / 'out.json').read_text())['game']['imageBase'], 'img')

    def test_override_sets_fields(self):
        p = 'items/cust_hats/own_headwearcostume_gen_hatdemon_00001'
        out, *_ = self.run_tool([('61013', [game_item(p)])], overrides={p: {'name': 'Demon Hat', 'rarity': 'epic', 'price': 900}})
        it = [i for i in out['items'] if i.get('gamePath') == p][0]
        self.assertEqual((it['name'], it['rarity'], it['price']), ('Demon Hat', 'epic', 900))

    def test_duplicate_names_are_made_unique(self):
        items = [
            # generic one-word game names are ignored in favour of the path
            game_item('items/bkprops/own_bkbounceable_generic_balloonduck_00001', 'BuildKitItemData', {'DisplayName': 'balloon'}),
            game_item('items/bkprops/own_bkbounceable_generic_balloonxmas_00001', 'BuildKitItemData', {'DisplayName': 'balloon'}),
            # same model, same number, only the kind word differs
            game_item('items/boardtapecolors0/own_deckgripcolor_gen_popsicle_00017'),
            game_item('items/boardtapetextures/own_deckgripcutout_gen_popsicle_00017'),
            # collides with a curated item's name
            game_item('items/cust_tops/own_topshirt_gen_curatedtee_00001'),
            # CustomizationItemId with underscores is tidied
            game_item('items/boardtapetextures/own_x_00001', fields={'CustomizationItemId': 'pattern_003'}),
        ]
        manifest = {'game': {}, 'categories': [{'id': 'tops', 'name': 'Tops'}, {'id': 'griptape', 'name': 'Griptape'}],
                    'rarities': [{'id': 'unconfirmed', 'name': 'U'}],
                    'items': [{'id': 'tops_curated', 'name': 'Curatedtee', 'category': 'tops', 'rarity': 'unconfirmed', 'price': None}]}
        out, *_ = self.run_tool([('61013', items)], manifest=manifest)
        by = {i['gamePath'].rsplit('/', 1)[-1]: i for i in out['items'] if 'gamePath' in i}
        self.assertEqual(by['own_bkbounceable_generic_balloonduck_00001']['name'], 'Balloonduck')
        self.assertEqual(by['own_bkbounceable_generic_balloonxmas_00001']['name'], 'Balloonxmas')
        self.assertEqual(by['own_deckgripcolor_gen_popsicle_00017']['name'], 'Deckgripcolor Popsicle (17)')
        self.assertEqual(by['own_deckgripcutout_gen_popsicle_00017']['name'], 'Deckgripcutout Popsicle (17)')
        self.assertEqual(by['own_x_00001']['name'], 'Pattern 003')
        # every (category, name) pair is unique, curated items included
        pairs = [(i['category'], i['name']) for i in out['items']]
        self.assertEqual(len(pairs), len(set(pairs)), pairs)
        self.assertNotEqual(by['own_topshirt_gen_curatedtee_00001']['name'], 'Curatedtee')


class UnparsedBuildTest(unittest.TestCase):
    def test_unparsed_newer_build_and_file_name_thumbs(self):
        import os
        d = Path(tempfile.mkdtemp())
        old = {'items': [game_item('items/tops/own_topshirt_a_00001', refs=[('thumbnail/tool/own_topshirt_a_00001', 256)])]}
        new = {'items': [
            {'path': 'items/tops/own_topshirt_a_00001', 'item_type': 'unparsed', 'fields': {'parse_error': 'x'}, 'references': []},
            {'path': 'items/tops/own_topshirt_b_00001', 'item_type': 'unparsed', 'fields': {'parse_error': 'x'}, 'references': []},
            {'path': 'items/tops/own_topshirt_c_00001', 'item_type': 'unparsed', 'fields': {'parse_error': 'x'}, 'references': []}]}
        (d / 'old.json').write_text(json.dumps(old)); (d / 'new.json').write_text(json.dumps(new))
        (d / 'tex.tsv').write_text('name\trid\nthumbnail/tool/own_topshirt_b_00001\t1\nthumbnail/tool/own_topshirt_b_00001_lrg\t2\n')
        (d / 'm.json').write_text(json.dumps({'game': {}, 'categories': [{'id': 'tops', 'name': 'Tops'}], 'rarities': [], 'items': []}))
        r = subprocess.run([sys.executable, '-I', str(TOOL), '--manifest', str(d / 'm.json'), '--out', str(d / 'o.json'),
                            '--catalog', f'61013={d / "old.json"}', '--catalog', f'61201={d / "new.json"}',
                            '--textures', str(d / 'tex.tsv')], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        by = {i['gamePath'].rsplit('/', 1)[1]: i for i in json.loads((d / 'o.json').read_text())['items']}
        a, b, c = by['own_topshirt_a_00001'], by['own_topshirt_b_00001'], by['own_topshirt_c_00001']
        self.assertEqual(a['gameItemType'], 'DelMarCustomizationItemData')       # parsed 61013 data kept
        self.assertEqual(a['gameThumb'], 'thumbnail/tool/own_topshirt_a_00001')
        self.assertNotIn('gameThumbSource', a)
        self.assertEqual((b['gameThumb'], b['gameThumbLarge'], b['gameThumbSource']),
                         ('thumbnail/tool/own_topshirt_b_00001', 'thumbnail/tool/own_topshirt_b_00001_lrg', 'file-name'))
        self.assertEqual(b['gameBuilds'], ['61201'])
        self.assertNotIn('gameThumb', c)                                       # no listed texture: nothing guessed


if __name__ == '__main__':
    unittest.main()
