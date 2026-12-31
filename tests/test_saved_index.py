import unittest
from scripts.saved_index import tables, letters, costs, booth_conditions, facility_requirements
from scripts.catalog import load, DATA


class SavedIndexTests(unittest.TestCase):
    def test_facility_requirements(self):
        cell = dict(text='+10,000', images=['/icons/Rating.png/revision/1'])
        self.assertEqual(costs({'Requirements': cell}), {'conditions': [{'type':'stars', 'min':10000}]})
        self.assertEqual(costs({'Price': cell}), {})
        self.assertEqual(costs({'Requirements': dict(cell, images=['/icons/Cod.png'])}), {})
        plants = {'Tree': [{'id':'facility:tree', 'zhHans':'树'}]}
        self.assertFalse(facility_requirements('Mature Tree / Mature Unknown', plants))
        rules = facility_requirements('Mature Tree', plants)
        self.assertEqual(rules[0]['id'], 'facility:tree')
        self.assertIn('已成熟', rules[1]['label'])
        self.assertEqual(facility_requirements('Cellphone Promo', {})[0]['type'], 'manual')

    def test_booth_alternatives_and_requirements(self):
        cell = {'text': 'Ray, Sea Urchin / Shiba / 10,000', 'images': ['/a/Rating.png/revision']}
        guests = {'Shiba': ['guest:shiba']}
        self.assertEqual(booth_conditions(cell, guests), [
            {'type': 'entry', 'id': 'guest:shiba'}, {'type': 'stars', 'min': 10000},
            {'type': 'fish', 'any': ['鳐鱼', '海胆']}])
        self.assertFalse(booth_conditions(cell, {}))
        self.assertFalse(booth_conditions(cell, {'Shiba': ['a', 'b']}))
        self.assertFalse(booth_conditions(dict(cell, images=[]), guests))

    def test_facility_and_poster_links(self):
        entries = {x['id']: x for x in load(DATA/'catalog.json')}
        related = {c['id'] for x in entries.values() for c in x.get('conditions', [])
                   if c['type'] == 'entry'}
        for old, new in [('sweet-love','sweet-love'), ('dream-table','reverie-table'),
                         ('dream-coffee','reverie-coffee-bar'), ('dream-fence','reverie-fence')]:
            self.assertNotIn('facility:cn-' + old, related | entries.keys())
            self.assertIn('facility:' + new, related)
        poster = entries['poster:milky-sincerity']
        self.assertIn('演出', poster['channels'])
        self.assertEqual({entries[c['id']]['kind'] for c in poster['conditions']
                          if c['type'] == 'entry'}, {'performer', 'facility'})

    def test_facility_names_and_guest_sources(self):
        entries = {x['id']: x for x in load(DATA/'catalog.json')}
        names = [x['zhHans'] for x in entries.values() if x['kind'] == 'facility']
        self.assertEqual(len(set(names)), len(names))
        self.assertIn('露台聚会', entries['guest:mad-hatter']['channels'])
        self.assertIn('扭蛋机玩偶', entries['guest:painter-penguin-doll']['channels'])
        self.assertIn('春季花朵', entries['guest:duke-swallow']['channels'])
        self.assertIn({'type':'entry', 'id':'facility:fine-wooden-table'}, entries['guest:wolf']['conditions'])
        self.assertIn('https://kikinote.net/160179', entries['guest:wolf']['source'])

    def test_sheep_guest_identities(self):
        entries = {x['id']: x for x in load(DATA/'catalog.json')}
        self.assertEqual(entries['guest:sheep']['zhHans'], '绵羊')
        self.assertEqual(entries['guest:sheepie']['zhHans'], '咩咩')
        self.assertIn('春季花朵', entries['guest:sheepie']['channels'])
        self.assertIn({'type':'entry','id':'guest:sheepie'}, entries['memento:old-map']['conditions'])
        self.assertIn({'type':'entry','id':'guest:sheep'}, entries['costume:knitted-beanie']['conditions'])
        owned = load(DATA/'default-collection.json')['ownedIds']
        self.assertIn('guest:sheep', owned)
        self.assertNotIn('guest:sheepie', owned)
        slots = [key for page in load(DATA/'catalog-order.json')['regularGuestPages']
                 for row in page for key in row if key]
        self.assertEqual(slots[13], 'guest:sheep')

    def test_factual_fields_only(self):
        source = """<h2>Stove</h2><table><tr><th>Name</th><th>Price</th><th>Requirements</th></tr>
        <tr><td><br>Cloud</td><td><img src="https://example.org/Cod.png">1,200</td>
        <td><img src="https://example.org/Rating.png">200</td></tr></table>"""
        heading, name, _, cells = next(tables(source))
        self.assertEqual((heading, name), ('Stove','Cloud'))
        self.assertEqual(costs(cells), {'price':{'amount':1200,'currency':'鱼干'},
                                        'conditions':[{'type':'stars','min':200}]})
        cells['Requirements']['images'] = []
        self.assertNotIn('conditions', costs(cells))

    def test_nested_letter_group(self):
        source = """<h1><span id="Customers.27_Letters"></span></h1>
        <h2><span class="mw-headline" id="a"><a>Fox</a></span></h2>
        <h3>Fox 2</h3><table><tr><th>Combination(s)</th></tr></table>"""
        name, section, family, _ = next(letters(source))
        self.assertEqual((name, section, family), ('Fox 2','guests','Fox'))

    def test_catalog_references_survive_import(self):
        entries = {x['id']: x for x in load(DATA/'catalog.json')}
        slots = [key for page in load(DATA/'catalog-order.json')['regularGuestPages']
                 for row in page for key in row if key]
        self.assertTrue(all(entries[key]['kind']=='guest' for key in slots))
        self.assertTrue(set(load(DATA/'default-collection.json')['ownedIds']) <= entries.keys())
        self.assertEqual(entries['letter:luckys-letter']['letterSection'], 'staff')
        self.assertTrue(entries['special:otter-dodo']['hiddenUntilUnlock'])
        self.assertIn('guest:monk-vulture', entries)
        self.assertIn('recipe:christmas-tree-salad', entries)

    def test_inference_has_direct_evidence_and_no_duplicate_targets(self):
        index = {x['id']: x for x in load(DATA/'catalog.json')}
        for entry in index.values():
            if 'inferenceIds' not in entry:
                continue
            targets = entry['inferenceIds']
            self.assertEqual(len(targets), len(set(targets)))
            self.assertIn('https://kikinote.net/160179', entry['source'])
            for key in targets:
                self.assertIn(index[key]['kind'], ('letter','facility','recipe'))
                self.assertIn({'type':'entry','id':key}, entry['conditions'])
        self.assertIn('recipe:taiyaki', index['guest:white-bunny']['inferenceIds'])
        self.assertEqual(index['recipe:cola-takeout']['recipeSection'], '外卖')
        self.assertEqual(index['recipe:cola']['recipeSection'], '现做')
