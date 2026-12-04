import json, re, sys
U = {
 's1': 'https://www.ea.com/games/skate/skate/news/skate-season-1',
 's2': 'https://www.ea.com/games/skate/skate/news/skate-season-2',
 's3': 'https://www.ea.com/id/games/skate/skate/news/skate-season-3',
 's4': 'https://www.ea.com/games/skate/news/skate-season-4',
 's5': 'https://www.ea.com/games/skate/news/skate-season-5',
 'g6': 'https://www.ea.com/games/skate/news/the-grind-vol-six',
 'db': 'https://www.xbox.com/en-US/games/store/skate-dem-bones-deluxe-pack/9N31BBC5MR5B',
}
D = {'ea':'2025-09-16','s1':'2025-10-07','s2':'2025-12-02','s3':'2026-03-10','s4':'2026-06-02','s5':'2026-09-08'}
SEASON = {'ea':'early-access','s1':'season-1','s2':'season-2','s3':'season-3','s4':'season-4','s5':'season-5'}

categories = [
 ('decks','Decks'),('trucks','Trucks'),('wheels','Wheels'),('griptape','Griptape'),('stickers','Stickers'),
 ('hats','Hats'),('tops','Tops'),('bottoms','Bottoms'),('shoes','Shoes'),('accessories','Accessories'),
 ('hairstyles','Hairstyles'),('costumes','Costumes'),('tattoos','Tattoos'),('gestures','Gestures'),
 ('player-card','Player card (banners, avatars, titles)'),
]
rarities = [
 ('unconfirmed','Unconfirmed','#6b7280'),('uncommon','Uncommon','#22c55e'),('rare','Rare','#3b82f6'),
 ('epic','Epic','#a855f7'),('legendary','Legendary','#f59e0b'),
]
# (name, category, season-key, source, url-key, tags, rarity, description)
FREE='skate.Pass (Standard track)'; PREM='skate.Pass (Premium track)'
FP="Founder's Pack"; FDP="Founder's Deluxe Pack"
DB='Dem Bones Pack'; DBD='Dem Bones Deluxe Pack (Cowboy set)'
rows = [
 ('Fresh Green Stripes Polo','tops','s1',FREE,'s1',['pass-free'],None,''),
 ('Beige Baggy Jorts','bottoms','s1',FREE,'s1',['pass-free'],None,''),
 ('PRMAFLO Puffletic White','shoes','s1',FREE,'s1',['pass-free'],None,''),
 ('Backwards White Baseball Cap','hats','s1',FREE,'s1',['pass-free'],None,''),
 ('Lucky Stripe Cargo Pants','bottoms','s1',FREE,'s1',['pass-free'],None,''),
 ('Jazz Bucket Hat','hats','s1',FREE,'s1',['pass-free'],None,''),
 ('Tie Dye Kitty Baby Tee','tops','s1',PREM,'s1',['pass-premium'],None,''),
 ('Hesh Leather Jacket','tops','s1',PREM,'s1',['pass-premium','hesh'],'legendary','Shown as Legendary in EA\'s Hesh & Fresh preview.'),
 ('Ripped Jeans','bottoms','s1',PREM,'s1',['pass-premium','hesh'],None,''),
 ('Camden Boots','shoes','s1',PREM,'s1',['pass-premium','hesh'],None,''),
 ('Livingston Costume','costumes','s1',PREM,'s1',['pass-premium'],None,'Season 1 Premium track costume.'),
 ('SN8K Wheels','wheels','ea',FREE,'g6',['pass-free'],None,''),
 ('I Know Skate-Fu Deck','decks','ea',FREE,'g6',['pass-free'],None,''),
 ('The Founding Founder','player-card','ea',FP,'g6',['founders','exclusive'],None,'Title. Exclusive; no longer sold after Dec 2, 2025.'),
 ('Founder\'s Varsity Jacket','tops','ea',FP,'g6',['founders','exclusive'],None,'Exclusive; no longer sold after Dec 2, 2025.'),
 ('Motion Capture Suit','costumes','ea',FP,'g6',['founders','mocap'],None,''),
 ('Mocap Deck','decks','ea',FP,'g6',['founders','mocap'],None,''),
 ('Mocap Wheels','wheels','ea',FP,'g6',['founders','mocap'],None,'Name inferred from the pack listing ("Mocap Deck, Wheels, Trucks").'),
 ('Mocap Trucks','trucks','ea',FP,'g6',['founders','mocap'],None,'Name inferred from the pack listing ("Mocap Deck, Wheels, Trucks").'),
 ('Meatman Suit','costumes','ea',FDP,'g6',['founders','meatman'],None,''),
 ('Meatman Deck','decks','ea',FDP,'g6',['founders','meatman'],None,''),
 ('Meatman Wheels','wheels','ea',FDP,'g6',['founders','meatman'],None,'Name inferred from the pack listing.'),
 ('Meatman Trucks','trucks','ea',FDP,'g6',['founders','meatman'],None,'Name inferred from the pack listing.'),
 ('Vans Founders Old Skool','shoes','ea',FDP,'g6',['founders','vans','exclusive'],None,'Deluxe exclusive; no longer sold after Dec 2, 2025.'),
 ('Skate 1 Throwback Tee','tops','ea',FDP,'g6',['founders','throwback'],None,''),
 ('Skate 2 Throwback Tee','tops','ea',FDP,'g6',['founders','throwback'],None,''),
 ('Skate 3 Throwback Tee','tops','ea',FDP,'g6',['founders','throwback'],None,''),
 ('Reginald Costume','costumes','s2',PREM,'s2',['pass-premium','mascot'],None,'Reginald, the Ratty Patty mascot.'),
 ('Crash Out Costume','costumes','s3',PREM,'s3',['pass-premium'],None,''),
 ('Reaper Side','tattoos','s3','skate.Pass, in-game shop or Tattoo Shop','s3',['american-traditional'],None,'American Traditional style tattoo.'),
 ('Four-Eyed Lady','tattoos','s3','skate.Pass, in-game shop or Tattoo Shop','s3',['american-traditional'],None,'American Traditional style tattoo.'),
 ('Fuzzy Scorpion','tattoos','s3','skate.Pass, in-game shop or Tattoo Shop','s3',['diy'],None,'DIY style tattoo.'),
 ('Nike SB Air Force 1 Low','shoes','s4',PREM,'s4',['pass-premium','nike-sb'],None,''),
 ('Dem Bones Costume','costumes','s4',DB,'db',['dem-bones','skate-3'],None,''),
 ('Dem Bones Deck','decks','s4',DB,'db',['dem-bones','skate-3'],None,'The classic deck from Skate 3.'),
 ('Dem Wheels','wheels','s4',DB,'db',['dem-bones'],None,''),
 ('Dem Trucks','trucks','s4',DB,'db',['dem-bones'],None,''),
 ('Cowboy Hat','hats','s4',DBD,'db',['dem-bones','cowboy'],None,''),
 ('Cowboy Button Up','tops','s4',DBD,'db',['dem-bones','cowboy'],None,''),
 ('Blue Cowboy Jeans','bottoms','s4',DBD,'db',['dem-bones','cowboy'],None,''),
 ('Beige Work Boots','shoes','s4',DBD,'db',['dem-bones','cowboy'],None,''),
 ('Home on the Range Deck','decks','s4',DBD,'db',['dem-bones','cowboy'],None,''),
 ('Rattler Wheels','wheels','s4',DBD,'db',['dem-bones','cowboy'],None,''),
 ('Longhorn Rattler Trucks','trucks','s4',DBD,'db',['dem-bones','cowboy'],None,''),
 ('Thrasher Black Longsleeve','tops','s4','Thrasher Starter Pack ($5 USD)','s4',['thrasher','starter-pack'],None,''),
 ('Thrasher Blue Shorts','bottoms','s4','Thrasher Starter Pack ($5 USD)','s4',['thrasher','starter-pack'],None,''),
 ('Thrasher Pharaoh Deck','decks','s4','Thrasher Starter Pack ($5 USD)','s4',['thrasher','starter-pack'],None,''),
 ('Sumo Suit','costumes','s5',PREM,'s5',['pass-premium'],None,''),
 ('Vans x skate. Bucket Hat','hats','s5','Vans Starter Pack ($4.99 USD)','s5',['vans','starter-pack'],None,''),
 ('Vans x skate. Jersey','tops','s5','Vans Starter Pack ($4.99 USD)','s5',['vans','starter-pack'],None,''),
 ('Vans x skate. Jeans','bottoms','s5','Vans Starter Pack ($4.99 USD)','s5',['vans','starter-pack'],None,''),
 ('Vans Rowan 23','shoes','s5','Vans Starter Pack ($4.99 USD)','s5',['vans','starter-pack'],None,''),
]

# Official EA images. Key -> (base URL, caption). Items point at a key in ART_FOR.
B = 'https://drop-assets.ea.com/images/'
IMAGES = {
 's1_90s':    (B+'OhcQtAiRlXw8nNrYXxqJ5/46a0a84456522b1b022747661678e5f1/Season_1_90s_Cropped_02.jpg', 'Season 1 Standard track look (EA promo)'),
 's1_screen2':(B+'7x4z1DankXfrtpEPkKvhZ8/f6ebed31f31d6ac3c6271dc7d6ee32fd/Season_1_Screen_02.jpeg', 'Season 1 skate.Pass look (EA promo)'),
 's1_hesh_ui':(B+'4GI6ZaUb3MRQHwgLWhAJ0B/60652a9c4ea84502a9f28dac020ed0c5/Season_1_Skate_Pass_Page_UI_01_Edited-TC.jpg', 'skate.Pass screen highlighting the Hesh Leather Jacket'),
 's1_punk':   (B+'6vexLBX7KwoHlNGtNWGt3t/4dac2662dfd519c278f7b38aae492b43/Season_1_Premium_Punk.jpg', 'Season 1 Premium track "Hesh" look (EA promo)'),
 's1_seagull':(B+'1CHb9kSZg1XCCnwKh9FhC4/ed06fa539fd6903a0c31dcf2164dc3f4/Season_1_Seagul_03.jpg', 'Livingston costume (EA promo)'),
 'founders':  (B+'18Fnn5LfIrBfk7O1rVYZEX/9c1f28eaa82a85eb7abad3b36b71c236/FOUNDERS_PACK_16_9.png', "Founder's Pack contents (EA infographic)"),
 'founders_dx':(B+'2Tmdgw1LUHCOm77taR4Pgw/10be292e9f91bb7de0022f4af1db5ba6/FOUNDERSDELUXEPACK_16_9.png', "Founder's Deluxe Pack contents (EA infographic)"),
 's2_ratty':  (B+'FrPC0O4jRYHE6srYdh7NW/8d74c007dd1ceab1dc11bfcce0f2fc9a/Skate_Pass_S2_Skater_02.jpg', 'Ratty Patty mascot costume (EA promo)'),
 's3_crash':  (B+'4ea0GE4ExhM0c0Szgjuugh/6d9d439274383126aa8f050c4784cdf7/S3_Crash_Dummy_02__1_.jpg', 'Crash Out costume (EA promo)'),
 'dembones':  (B+'4q1ptvmDeFM6gzNbFWZ3Tr/14b4ad1672c19b687c9d76c6f741c2c9/Copy_of_S4_50_Dollar_Sku_V4_04.jpg', 'Dem Bones costume (EA promo)'),
 'dembones_ig':(B+'6CtSoYFGwkRxlAZaJg5S9W/50b6a5ea3c7bb69fa8a0806980b78351/S04_DemBones_Infographic_3840x2160.jpg', 'Dem Bones and Dem Bones Deluxe contents (EA infographic)'),
 'thrasher':  (B+'HMsJQQtXOdyKJ30Suba6V/062edc3fdbba493b86111def0cfd0e72/StarterPack_3640x2160__1_.jpg', 'Thrasher Starter Pack contents (EA infographic)'),
 's5_sumo':   (B+'hYrp1UYZpAvoUPsMxBcop/ec07e605548da27f9a8f01fe61467b3c/S5_Chase_Item_01_16x9.jpg', 'Sumo suit (EA promo)'),
 'vans_s5':   (B+'3A4EnqUrM5DHCcBUa5gxlE/ab215a942f99bb0018135799397a481a/VansStarterPackV2.jpg', 'Vans x skate. Starter Pack (EA promo)'),
}
# Item name -> image key, or (image key, xPosition, yPosition) to move the square grid crop.
ART_FOR = {
 'Fresh Green Stripes Polo':'s1_90s','Beige Baggy Jorts':'s1_90s','PRMAFLO Puffletic White':'s1_90s','Backwards White Baseball Cap':'s1_90s',
 'Lucky Stripe Cargo Pants':'s1_screen2','Jazz Bucket Hat':'s1_screen2','Tie Dye Kitty Baby Tee':'s1_screen2',
 'Hesh Leather Jacket':'s1_hesh_ui','Ripped Jeans':'s1_punk','Camden Boots':'s1_punk','Livingston Costume':'s1_seagull',
 'The Founding Founder':'founders',"Founder's Varsity Jacket":'founders','Motion Capture Suit':'founders','Mocap Deck':'founders','Mocap Wheels':'founders','Mocap Trucks':'founders',
 'Meatman Suit':'founders_dx','Meatman Deck':'founders_dx','Meatman Wheels':'founders_dx','Meatman Trucks':'founders_dx','Vans Founders Old Skool':'founders_dx',
 'Skate 1 Throwback Tee':'founders_dx','Skate 2 Throwback Tee':'founders_dx','Skate 3 Throwback Tee':'founders_dx',
 'Reginald Costume':'s2_ratty','Crash Out Costume':'s3_crash','Dem Bones Costume':'dembones',
 'Dem Bones Deck':'dembones_ig','Dem Wheels':'dembones_ig','Dem Trucks':'dembones_ig','Cowboy Hat':'dembones_ig','Cowboy Button Up':'dembones_ig',
 'Blue Cowboy Jeans':'dembones_ig','Beige Work Boots':'dembones_ig','Home on the Range Deck':'dembones_ig','Rattler Wheels':'dembones_ig','Longhorn Rattler Trucks':'dembones_ig',
 'Thrasher Black Longsleeve':'thrasher','Thrasher Blue Shorts':'thrasher','Thrasher Pharaoh Deck':'thrasher',
 'Sumo Suit':'s5_sumo','Vans x skate. Bucket Hat':'vans_s5','Vans x skate. Jersey':'vans_s5','Vans x skate. Jeans':'vans_s5','Vans Rowan 23':'vans_s5',
}
THUMB_W, LARGE_W = 480, 1600

def art_urls(url, x=0.5, y=0.5):
    """Grid (square) and item-page (16:9) URLs. EA's image CDN crops and resizes from query
    parameters; other hosts get the plain URL and the page's CSS does the cropping."""
    if 'drop-assets.ea.com' not in url:
        return url, url
    crop = lambda a, b: f'AspectCrop=({a},{b}),xPosition={x},yPosition={y}'
    return (f'{url}?im={crop(1,1)}&w={THUMB_W}&q=90', f'{url}?im={crop(16,9)}&w={LARGE_W}&q=90')

cat_ids={c for c,_ in categories}; rar_ids={r for r,_,_ in rarities}
def slug(s): return re.sub(r'[^a-z0-9]+','_',s.lower()).strip('_')
items=[]
for name,cat,sk,src,uk,tags,rar,desc in rows:
    assert cat in cat_ids, cat
    r = rar or 'unconfirmed'; assert r in rar_ids
    items.append({'id':f'{cat}_{slug(name)}','name':name,'category':cat,'rarity':r,'price':None,
      'currency':'','source':src,'added':D[sk],'tags':[SEASON[sk]]+tags,'description':desc,'sourceUrl':U[uk]})
    a = ART_FOR.get(name)
    if a:
        key, x, y = (a, 0.5, 0.5) if isinstance(a, str) else a
        base, caption = IMAGES[key]
        items[-1]['thumbnail'], items[-1]['thumbnailLarge'] = art_urls(base, x, y)
        items[-1]['artCaption'] = caption
unknown = set(ART_FOR) - {r[0] for r in rows}
assert not unknown, unknown
data={'game':{'name':'skate.','subtitle':'Cosmetics Catalog',
  'notes':'Item names and sources come from EA\'s official season posts and store listings. Per-item rarity and SVB prices are not published, so most items are marked Unconfirmed and have no price. Seasons and the skate.Pass ended on Dec 1, 2026.'},
  'currencies':[{'id':'svb','name':'San Van Bucks'},{'id':'rip-chips','name':'Rip Chips'},{'id':'tix','name':'Tix'}],
  'categories':[{'id':c,'name':n} for c,n in categories],
  'rarities':[{'id':i,'name':n,'color':c} for i,n,c in rarities],'items':items}
assert len({i['id'] for i in items})==len(items)
json.dump(data,open(sys.argv[1],'w'),indent=2,ensure_ascii=False)
print(len(items),'items,',sum('thumbnail' in i for i in items),'with art')
