import json, sys, tempfile, unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import prepare_images, upload_images  # noqa: E402


class FakeS3:
    def __init__(self, existing=None):
        self.objects = dict(existing or {})
        self.puts = []

    def list_objects_v2(self, **kw):
        return {'Contents': [{'Key': k, 'Size': v} for k, v in self.objects.items() if k.startswith(kw.get('Prefix', ''))],
                'IsTruncated': False}

    def put_object(self, Bucket, Key, Body, ContentType):
        self.puts.append((Bucket, Key, ContentType, len(Body.read())))


class ImageTools(unittest.TestCase):
    def test_prepare_and_upload(self):
        from PIL import Image
        d = Path(tempfile.mkdtemp())
        (d / 'png/thumbnail/tool').mkdir(parents=True)
        Image.new('RGBA', (64, 64), (10, 200, 30, 255)).save(d / 'png/thumbnail/tool/a_1.png')
        Image.new('RGBA', (64, 32), (10, 20, 30, 255)).save(d / 'png/thumbnail/tool/b_2_lrg.png')
        self.assertEqual(prepare_images.main([str(d / 'png'), str(d / 'webp'), '--max-dim', '16']), 0)
        out = d / 'webp/thumbnail/tool/a_1.webp'
        self.assertTrue(out.exists())
        with Image.open(out) as im:
            self.assertEqual(im.size, (16, 16))
        with Image.open(d / 'webp/thumbnail/tool/b_2_lrg.webp') as im:
            self.assertEqual(im.size, (16, 8))
        # second run converts nothing
        self.assertEqual(prepare_images.main([str(d / 'png'), str(d / 'webp')]), 0)

        size_b = (d / 'webp/thumbnail/tool/b_2_lrg.webp').stat().st_size
        s3 = FakeS3({'thumbnail/tool/b_2_lrg.webp': size_b})
        upload_images.main([str(d / 'webp'), '--bucket', 'bk'], client=s3)
        self.assertEqual([p[1] for p in s3.puts], ['thumbnail/tool/a_1.webp'])   # b is already there
        self.assertEqual(s3.puts[0][2], 'image/webp')
        s3.puts.clear()
        upload_images.main([str(d / 'webp'), '--bucket', 'bk', '--dry-run'], client=s3)
        self.assertEqual(s3.puts, [])

    def test_optimize_options(self):
        import json
        from PIL import Image
        d = Path(tempfile.mkdtemp())
        (d / 'png/t').mkdir(parents=True)
        im = Image.new('RGBA', (100, 100), (0, 0, 0, 0))
        im.paste((200, 10, 10, 255), (20, 20, 80, 60))
        im.save(d / 'png/t/x_lrg.png')
        Image.new('RGBA', (100, 100), (5, 5, 5, 255)).save(d / 'png/t/x.png')
        Image.new('RGBA', (10, 10), (5, 5, 5, 255)).save(d / 'png/t/unused.png')
        (d / 'm.json').write_text(json.dumps({'items': [{'gameThumb': 't/x', 'gameThumbLarge': 't/x_lrg'}]}))
        args = [str(d / 'png'), str(d / 'out'), '--size', '_lrg$=50', '--max-dim', '20',
                '--names-from', str(d / 'm.json'), '--trim']
        self.assertEqual(prepare_images.main(args), 0)
        self.assertFalse((d / 'out/t/unused.webp').exists())
        with Image.open(d / 'out/t/x.webp') as o:
            self.assertEqual((o.size, o.mode), ((20, 20), 'RGB'))      # opaque -> no alpha
        with Image.open(d / 'out/t/x_lrg.webp') as o:
            self.assertEqual(o.size, (50, 33))                          # trimmed 60x40, then 50 wide
            self.assertEqual(o.mode, 'RGB')                             # trimmed area is opaque
        mtime = (d / 'out/t/x.webp').stat().st_mtime_ns
        prepare_images.main(args)
        self.assertEqual((d / 'out/t/x.webp').stat().st_mtime_ns, mtime)  # same settings: kept
        prepare_images.main(args + ['--quality', '50'])
        self.assertNotEqual((d / 'out/t/x.webp').stat().st_mtime_ns, mtime)  # new settings: redone

    def test_wrangler_list(self):
        d = Path(tempfile.mkdtemp())
        (d / 'thumbnail/tool').mkdir(parents=True)
        (d / 'thumbnail/tool/a.webp').write_bytes(b'x')
        lst = upload_images.wrangler_list(d)
        self.assertEqual([e['key'] for e in lst], ['thumbnail/tool/a.webp'])
        self.assertTrue(lst[0]['file'].endswith('a.webp'))
        self.assertEqual(upload_images.main([str(d), '--bucket', 'bk', '--wrangler', '--dry-run']), 0)


class WranglerBatches(unittest.TestCase):
    def test_batches_retry_and_resume(self):
        d = Path(tempfile.mkdtemp())
        for n in range(5):
            (d / f'{n}.webp').write_bytes(b'x' * (n + 1))
        calls, fail = [], {1}          # second call fails once
        def runner(cmd):
            calls.append(json.loads(Path(cmd[cmd.index('--filename') + 1]).read_text()))
            return 1 if len(calls) - 1 in fail else 0
        self.assertEqual(upload_images.run_wrangler(d, 'bk', '', False, batch=2, retries=1, wait=0, runner=runner), 0)
        self.assertEqual([len(c) for c in calls], [2, 2, 2, 1])   # batch 2 sent twice
        calls.clear()
        self.assertEqual(upload_images.run_wrangler(d, 'bk', '', False, batch=2, wait=0, runner=runner), 0)
        self.assertEqual(calls, [])                                # all recorded
        (d / '0.webp').write_bytes(b'changed')
        upload_images.run_wrangler(d, 'bk', '', False, batch=2, wait=0, runner=runner)
        self.assertEqual([[e['key'] for e in c] for c in calls], [['0.webp']])
        self.assertNotIn('.uploaded-bk.json', [e['key'] for e in upload_images.wrangler_list(d)])

    def test_gives_up(self):
        d = Path(tempfile.mkdtemp()); (d / 'a.webp').write_bytes(b'x')
        self.assertEqual(upload_images.run_wrangler(d, 'bk', '', False, retries=1, wait=0, runner=lambda c: 1), 1)
        self.assertFalse((d / '.uploaded-bk.json').exists())


if __name__ == '__main__':
    unittest.main()
