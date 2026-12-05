import sys, tempfile, unittest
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

    def test_wrangler_list(self):
        d = Path(tempfile.mkdtemp())
        (d / 'thumbnail/tool').mkdir(parents=True)
        (d / 'thumbnail/tool/a.webp').write_bytes(b'x')
        lst = upload_images.wrangler_list(d)
        self.assertEqual([e['key'] for e in lst], ['thumbnail/tool/a.webp'])
        self.assertTrue(lst[0]['file'].endswith('a.webp'))
        self.assertEqual(upload_images.main([str(d), '--bucket', 'bk', '--wrangler', '--dry-run']), 0)


if __name__ == '__main__':
    unittest.main()
