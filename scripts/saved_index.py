"""Stage factual indexes from user-saved Fandom tables. Never fetch assets or modify player data."""
import argparse
import re
from collections import Counter, defaultdict
from html import unescape
if __package__:
    from .catalog import ROOT, DATA, AREAS, Tables, candidate, load, slug, wiki, write
else:
    from catalog import ROOT, DATA, AREAS, Tables, candidate, load, slug, wiki, write

CACHE = ROOT / ".cache"
# Reviewed links to local IDs. An ambiguous name must stay separate.
LINKS = {
    'guest': dict(zip(['Wolf Magistrate','Anubis','Fox Bride','Granny Meng','Rusty Customer','Colin','Shadowy Bride','Starlight Godmother'],
                      ['wolf-judge','anubis','fox-bride','granny-meng','xiuren-visitor','kelin','shadow-bride','starlight-godmother'])),
    'recipe': dict(zip(['Pineapple Rice','Spicy Crawdads','Bah Kut Teh','Spicy Chicken Skewers','Eight Treasure Rice Pudding','Cookies','Glutinous Rice Cake','Mango Sticky Rice','Banana Boat','Shumai','Pumpkin Soup'],
                       ['pineapple-rice','spicy-crayfish','bak-kut-teh','bobo-chicken','eight-treasure-rice','cookies','brown-sugar-cake','mango-sticky-rice','banana-split','shumai','pumpkin-soup'])),
    'letter': {"Serval's Love Notes 1":'serval-love-notes-1','Old Journal Page 2':'old-notebook-2',
               **{f"Ragdoll's Picture {i}":f'ragdoll-photo-{i}' for i in range(5,8)}},
}
FLOWERS = {'Red Rose':'rose','Seed':'seed','Copper Can':'copperCan','Iron Can':'ironCan','Gold Can':'goldCan','Daisy':'daisy','Rose':'rose','Bluebell':'bluebell','Sunflower':'sunflower','White Rose':'whiteRose',
           'Clover':'clover','Sakura':'sakura','Maple Leaf':'maple','Snowflake':'snowflake'}
HOLIDAYS = {'christmas event':'圣诞节',"children's day event":'儿童节','lunar new year event':'春节','chinese new year event':'春节'}
GROUPS = {'guest':'customers','special':'customers','booth':'customers','performer':'customers',
          'memento':'mementos','costume':'mementos','poster':'mementos'}


def tables(text):
    parser = Tables()
    parser.feed(text)
    for heading, rows in parser.tables:
        if not rows:
            continue
        headers = [cell['text'] for cell in rows[0]]
        if not {'Name','Item','Poster'}.intersection(headers):
            continue
        for row in rows[1:]:
            if len(row) < len(headers) or all(cell['tag']=='th' for cell in row):
                continue
            cells = dict(zip(headers,row))
            values = {k:v['text'].strip(' /') for k,v in cells.items()}
            name = values.get('Name') or values.get('Item') or values.get('Poster')
            if name and slug(name):
                yield heading.removesuffix('[]'), name, values, cells


def letters(text):
    parts = re.split(r'<h1><span (?:class="mw-headline" )?id="([^"]+)">', text)
    for group, chunk in zip(parts[1::2],parts[2::2]):
        section = {'Individual_Letters':'individual','Staff_Letters':'staff',
                   'Customers.27_Letters':'guests','Other_Letters':'other'}.get(group)
        if not section:
            continue
        blocks = re.split(r'<h2>.*?<span class="mw-headline" id="[^"]+">(.*?)</span>', chunk)
        for family, block in zip(blocks[1::2], blocks[2::2]):
            family = re.sub('<[^>]+>', '', family)
            parser = Tables()
            parser.feed(block)
            for heading, rows in parser.tables:
                if rows and rows[0] and rows[0][0]['text']=='Combination(s)':
                    yield heading.removesuffix('[]') or unescape(family), section, unescape(family), rows


def costs(cells):
    result = {}
    for key in ('Cost','Price','Requirement','Requirements'):
        if key not in cells:
            continue
        cell = cells[key]
        value = cell['text'].replace(',','')
        if key.startswith('Requirement'):
            value = value.removeprefix('+')
        if not value.isdigit() or len(cell['images']) != 1:
            continue
        icon = cell['images'][0].split('/revision/')[0].split('/')[-1].lower()
        currency = {'cod.png':'鱼干','plates.png':'盘子','film.png':'胶卷','bells.png':'铃铛','diamonds.png':'钻石'}.get(icon)
        if currency and key in ('Cost','Price'):
            result['price'] = dict(amount=int(value),currency=currency)
        if icon=='rating.png' and key.startswith('Requirement'):
            result['conditions'] = [dict(type='stars',min=int(value))]
    return result


# Inventory labels for matching, not verified in-game names.
BAIT = {
    'Tree Branch':'树枝', 'Clownfish':'小丑鱼', 'Flounder':'比目鱼', 'Jellyfish':'水母',
    'Squid':'鱿鱼', 'Hermit Crab':'寄居蟹', 'Crab':'螃蟹', 'Sea Urchin':'海胆',
    'Butterfly Fish':'蝴蝶鱼', 'Pink Shell':'粉色贝壳', 'Ray':'鳐鱼', 'Goldfish':'金鱼',
    'Starfish':'海星', 'Red Puffer':'红河豚', 'Cuttlefish':'乌贼', 'Shark':'鲨鱼', 'Seahorse':'海马',
}


def booth_conditions(cell, guests):
    bait, conditions = [], []
    for token in re.split(r' / |, ', cell['text'].strip(' /')):
        if token in BAIT:
            bait.append(BAIT[token])
        elif re.fullmatch(r'[0-9]{1,3}(?:,[0-9]{3})+', token) and any('/Rating.png' in u for u in cell['images']):
            conditions.append(dict(type='stars', min=int(token.replace(',', ''))))
        elif len(guests.get(token, [])) == 1:
            conditions.append(dict(type='entry', id=guests[token][0]))
        else:
            return []
    return [*conditions, dict(type='fish', any=bait)] if bait else []


def facility_requirements(text, plants):
    promos = {'Radio Promo':'广播宣传', 'TV Promo':'电视宣传', 'Cellphone Promo':'手机宣传'}
    if text in promos:
        return [dict(type='manual', label='确认已开启' + promos[text])]
    rules = []
    for term in text.split(' / '):
        if not term.startswith('Mature '):
            return []
        matches = plants.get(term[7:], [])
        if len(matches) != 1 or not matches[0].get('zhHans'):
            return []
        plant = matches[0]
        rules.extend([dict(type='entry', id=plant['id']),
                      dict(type='manual', label='确认植物已成熟（' + plant['zhHans'] + '）')])
    return rules


def stage(date):
    sources = {p.name.split(' _ ')[0]:p for p in (ROOT/'import').glob('*.html')}
    def html(name):
        return sources[name].read_text(encoding='utf-8-sig')
    old = {x['id']:x for x in load(DATA/'catalog.json')}
    observed = {x['id']:x for x in load(DATA/'observed.json')}
    corrections = load(DATA/'corrections.json')
    lookup = defaultdict(list)
    for key,x in old.items():
        if x['en']:
            lookup[GROUPS.get(x['kind'],x['kind']),slug(x['en'])].append(key)
    seen, review = set(), []
    def add(kind,name,page,**fields):
        group = GROUPS.get(kind,kind)
        key = slug(name)
        matches = lookup[group,key]
        if kind=='facility':
            matches = [i for i in matches if old[i].get('area')==fields.get('area') or key=='log-plank']
        alias = LINKS.get(kind,{}).get(name)
        if alias:
            matches = [kind+':cn-'+alias]
        if len(matches)>1:
            review.append([page,name,'ambiguous'])
            return
        row = candidate(kind,name,page,date)
        uid = matches[0] if matches else row['id']
        if kind=='facility' and (uid in seen or (uid in old and not matches)):
            prior = old.get(uid) or observed[uid]
            if prior.get('area')!=fields['area'] or prior.get('facilityType')!=fields['facilityType']:
                uid += '-'+slug(page+' '+fields['facilityType'])
                row['id']=uid
        if uid in seen or (uid in old and not matches):
            review.append([page,name,'collision',uid])
            return
        seen.add(uid)
        if uid in old:
            prior = old[uid]
            row = observed.get(uid,{'id':uid})
            if alias and not prior['en']:
                fix = corrections[uid]
                fix.update(en=name,source=list(dict.fromkeys([*fix['source'],wiki(page)])))
                fix['reviewed'] = date
            fields = {k:v for k,v in fields.items() if k not in prior or k in ('letterType','letterSection')}
            if 'conditions' in fields and 'partial' not in prior:
                fields['partial']=True
            if fields:
                row['source'] = list(dict.fromkeys([*prior['source'],wiki(page)]))
                row['reviewed'] = date
        row.update(fields)
        if len(row)>1:
            observed[uid] = row
        return uid

    letter_ids = {}
    for name,section,family,rows in letters(html('Letters')):
        info = {'letterType':'独立信件' if section=='individual' else '系列信件'}
        if section!='individual':
            info.update(series=family,letterSection=section)
        if name.startswith('Permission To Raise Price'):
            info['letterType']='涨价许可'
        combos = []
        for r in rows[2:]:
            items = [x['text'].strip(' /') for x in r]
            if len(items)==3 and all(x in FLOWERS for x in items):
                combos.append([dict(material=FLOWERS[x]) for x in items])
        if combos:
            info['recipes']=combos
        uid = add('letter',name,'Letters',**info)
        if uid:
            letter_ids[name]=uid

    if not letter_ids:
        raise ValueError('No letter tables detected')
    plants = defaultdict(list)
    for entry in old.values():
        if entry.get('facilityType') == 'Plants':
            plants[entry['en']].append(entry)
    guests = defaultdict(list)
    for uid, entry in old.items():
        if entry['kind'] == 'guest' and entry['en']:
            guests[entry['en']].append(uid)
    customers = set()
    customer_rows = list(tables(html('Customers')))
    hidden = {n for h,n,_,_ in customer_rows if h in ('Doll Figures','Battle Pass Doll Customer')
              or 'Event' in h or h.endswith((' Customers',' Customer'))}
    for section,name,v,c in customer_rows:
        if name in customers:
            continue
        customers.add(name)
        kind = {'Special':'special','Performers':'performer','Booth Owners':'booth'}.get(section,'guest')
        is_hidden = name in hidden
        name = {'Rose':'Rose (Customer)','Lucky':'Lucky (Customer)','Rainbow Shop Stationery':'Rainbow Shop Stationary'}.get(name,name)
        info = {}
        if is_hidden:
            info['hiddenUntilUnlock']=True
        tokens = v.get('Flower & Letter Requirement','').split(' / ')
        conditions = [dict(type='entry',id=letter_ids[x]) for x in tokens if x in letter_ids]
        flowers = [dict(material=FLOWERS[x]) for x in tokens if x in FLOWERS]
        if flowers:
            conditions.append(dict(type='flowers',items=flowers))
        if kind == 'booth':
            cell = c.get('Requirement (high -> low %)')
            conditions = booth_conditions(cell, guests) if cell else []
            if not conditions:
                review.append(['Customers',name,'unresolved booth requirements'])
        if conditions:
            info['conditions']=conditions
        if section=='Seasonal' and v.get('Season') in ('Spring','Summer','Autumn','Winter'):
            info['season']=dict(Spring='春',Summer='夏',Autumn='秋',Winter='冬')[v['Season']]
        add(kind,name,'Customers',**info)

    for section,name,v,c in tables(html('Recipes')):
        if section=='Takeout' and name in ('Cola','Yogurt Drink'):
            name+=' (Takeout)'
        add('recipe',name,'Recipes',**costs(c))

    # Use only the master table. Other tables repeat items by acquisition method.
    memo = list(tables(html('Mementos')))
    posters = {n for _,n,v,_ in memo if 'Poster' in v}
    master_names = {n for _,n,v,_ in memo if 'Hidden' in v}
    for name in sorted(posters-master_names):
        review.append(['Mementos',name,'poster missing from master list'])
    for _,name,v,c in memo:
        if v.get('Hidden') not in ('✔','✘'):
            continue
        equips = v.get('Equips','')
        kind = 'poster' if name in posters else 'costume' if equips and not equips.startswith(('-','Can be','Share reward')) else 'memento'
        attrs = {'hiddenUntilUnlock':v['Hidden']=='✔'}
        rules = []
        for part in v.get('Requirements','').split(' / '):
            match = re.fullmatch(r'(Serve|Sell) (.+?) ([\d,]+) times?\.?',part)
            if match:
                action, target, count = match.groups()
                group = 'customers' if action=='Serve' else 'recipe'
                ids = lookup[group,slug(target)]
                if len(ids)==1:
                    item = old[ids[0]]
                    label = item.get('zhHans') or target
                    rules.append(dict(type='manual',label=('接待' if action=='Serve' else '售出')+label+' '+count+' 次'))
        if rules:
            attrs['conditions']=rules
        add(kind,name,'Mementos',**attrs)

    for file in sorted(sources):
        if not file.startswith('Facilities_'):
            continue
        loc = file.removeprefix('Facilities_')
        area = {'Pets':'宠物小屋','Concert':'演出区'}.get(loc,AREAS.get(loc,loc))
        for section,name,v,c in tables(html(file)):
            info = dict(area=area,facilityType=section,**costs(c))
            if v.get('Series') and v['Series']!='-':
                info['series']=v['Series']
            requirement = v.get('Requirements','')
            rules = facility_requirements(requirement, plants)
            if rules:
                info['conditions'] = rules
            elif requirement.startswith('Mature '):
                review.append([file,name,'unresolved plant'])
            req = requirement.lower()
            if 'battle pass' in req:
                info.update(limited=True,notes='通行证活动奖励，开放时间待核对。')
            for pattern,label in HOLIDAYS.items():
                if pattern in req:
                    info.update(limited=True,notes=label+'活动期间开放，具体日期以游戏为准。')
            add('facility',name,'Facilities/'+loc,**info)

    new = seen-old.keys()
    print('New entries:',Counter(observed[k]['kind'] for k in new),'Review:',len(review))
    write(CACHE/'index-review.json',review)
    write(CACHE/'index-observed.json',list(observed.values()),compact_entries=True)
    write(CACHE/'index-corrections.json',corrections)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('date',help='Review date (YYYY-MM-DD)')
    stage(parser.parse_args().date)
