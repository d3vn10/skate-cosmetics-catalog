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
cat_ids={c for c,_ in categories}; rar_ids={r for r,_,_ in rarities}
def slug(s): return re.sub(r'[^a-z0-9]+','_',s.lower()).strip('_')
items=[]
for name,cat,sk,src,uk,tags,rar,desc in rows:
    assert cat in cat_ids, cat
    r = rar or 'unconfirmed'; assert r in rar_ids
    items.append({'id':f'{cat}_{slug(name)}','name':name,'category':cat,'rarity':r,'price':None,
      'currency':'','source':src,'added':D[sk],'tags':[SEASON[sk]]+tags,'description':desc,'sourceUrl':U[uk]})
data={'game':{'name':'skate.','subtitle':'Cosmetics Catalog',
  'notes':'Item names and sources come from EA\'s official season posts and store listings. Per-item rarity and SVB prices are not published, so most items are marked Unconfirmed and have no price. Seasons and the skate.Pass ended on Dec 1, 2026.'},
  'currencies':[{'id':'svb','name':'San Van Bucks'},{'id':'rip-chips','name':'Rip Chips'},{'id':'tix','name':'Tix'}],
  'categories':[{'id':c,'name':n} for c,n in categories],
  'rarities':[{'id':i,'name':n,'color':c} for i,n,c in rarities],'items':items}
assert len({i['id'] for i in items})==len(items)
json.dump(data,open(sys.argv[1],'w'),indent=2,ensure_ascii=False)
print(len(items),'items')
