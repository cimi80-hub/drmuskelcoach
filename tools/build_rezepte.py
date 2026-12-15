#!/usr/bin/env python3
"""Baut rezepte.json – Fitness-Rezepte für Dr. Muskel Coach (Ernährung › Rezepte).

Nährwerte = Summe der BLS-4.0-Zutaten (wie eingewogen, roh bzw. wie angegeben) / Portionen.
Gewürze ohne nennenswerte Energie (Salz, Pfeffer, Kräuter getrocknet) stehen ohne Code in der Liste.
Bilder: rezepte/img/<id>.jpg (optional – fehlt das Bild, zeigt die App eine Farbkachel mit Emoji).

Aufruf: python3 tools/build_rezepte.py
"""
import json, os, datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
bls = json.load(open(os.path.join(ROOT, 'lebensmittel-bls.json')))
COLS = bls['cols']; BLS = {r[0]: dict(zip(COLS, r)) for r in bls['rows']}
N = ['kcal', 'p', 'c', 'f', 'sug', 'fib', 'salt']

# Kurzschlüssel → BLS-Code
K = {
 'hafer': 'C133000', 'magerquark': 'M713100', 'skyr': 'M710100', 'koerniger': 'M711100', 'banane': 'F503100',
 'heidelbeere': 'F304100', 'himbeere': 'F302100', 'erdbeere': 'F301100', 'apfel': 'F110100', 'mango': 'F516100',
 'ananas': 'F501100', 'kiwi': 'F514100', 'dattel': 'F504400', 'zitronensaft': 'F601600', 'limette': 'F602600',
 'milch15': 'M111200', 'mandeldrink': 'H800000', 'joghurt01': 'M141100', 'joghurt35': 'M141300', 'ei': 'E111100',
 'eiklar': 'E113100', 'chia': 'H480100', 'leinsamen': 'H410400', 'walnuss': 'H120100', 'mandel': 'H210100',
 'cashew': 'H170100', 'kuerbiskern': 'H310100', 'erdnussmus': 'H110800', 'honig': 'S120000', 'ahorn': 'S151100',
 'kakao': 'S713000', 'vkbrot': 'B121000', 'vktoast': 'B111200', 'proteinbrot': 'B881100', 'tortilla': 'B783012',
 'reis': 'C352000', 'vkreis': 'C351000', 'reis_gek': 'C352032', 'nudeln': 'E401000', 'vknudeln': 'E510000',
 'quinoa': 'C118000', 'buchweizen': 'C322000', 'bulgur': 'C119100', 'couscous': 'C119200', 'kartoffel': 'K110100',
 'suesskartoffel': 'K420100', 'rlinse': 'H730000', 'kichererbse_k': 'G770432', 'kidney_k': 'H742902',
 'mais_k': 'G570902', 'edamame': 'G750100', 'haehnchen': 'V416100', 'pute': 'V486100', 'rinderhack': 'U010100',
 'rinderhuefte': 'U284100', 'rinderfilet': 'U211100', 'lachs': 'T410100', 'thunfisch_k': 'T121902',
 'kabeljau': 'T204100', 'garnele': 'T753100', 'tofu': 'H861000', 'putenaufschnitt': 'W561000',
 'feta': 'M012200', 'mozzarella_l': 'M0A1000', 'parmesan': 'M306400', 'ziegenfrischkaese': 'M7A1600',
 'frischkaese_l': 'M827100', 'olivenoel': 'Q120000', 'rapsoel': 'Q180000', 'kokosmilch': 'H154000',
 'brokkoli': 'G312100', 'spinat': 'G211100', 'tomate': 'G561100', 'tomate_dose': 'G568900', 'tmark': 'R160000',
 'zwiebel': 'G480100', 'fruehlingszw': 'G482100', 'knoblauch': 'G490100', 'paprika': 'G543100', 'zucchini': 'G582100',
 'karotte': 'G620100', 'gurke': 'G520100', 'champignon': 'K701100', 'avocado': 'F502100', 'rucola': 'G130100',
 'romana': 'G107100', 'feldsalat': 'G104100', 'kuerbis': 'G581000', 'gbohne': 'G710100', 'erbse_tk': 'G760200',
 'ingwer': 'R211200', 'petersilie': 'G250100', 'basilikum': 'G061000', 'schnittlauch': 'G081100',
 'sojasauce': 'R143000', 'senf': 'R132000', 'balsamico': 'R125000', 'bruehe': 'R821000', 'sesam': 'H420100',
 'weizenmehl': 'C214200', 'dinkelvk': 'C235000', 'backpulver': 'R421100', 'tahin': 'Q901000', 'rotkohl': 'G341100',
 'granatapfel': 'F506100', 'apfelessig': 'R123100',
}
for k, c in K.items():
    assert c in BLS, (k, c)

CAT = {
 'fruehstueck': ('Frühstück', 'Breakfast'), 'mittag': ('Mittagessen', 'Lunch'), 'abend': ('Abendessen', 'Dinner'),
 'snack': ('Snacks', 'Snacks'), 'suess': ('Süßes & Desserts', 'Sweets & desserts'), 'meal': ('Meal Prep', 'Meal prep'),
}

# Rezept: id, cat, minuten, portionen, emoji, farbe, tags, name_de, name_en,
#   ings [(key|None, g, de, en)], steps_de, steps_en
R = []
def r(*a): R.append(a)

r('protein-porridge', 'fruehstueck', 10, 1, '🥣', '#c08457', ['high-protein', 'vegetarisch'],
  'Protein-Porridge mit Beeren', 'Protein porridge with berries',
  [('hafer', 60, 'Haferflocken', 'rolled oats'), ('milch15', 200, 'Milch 1,5 %', 'milk 1.5 %'),
   ('magerquark', 150, 'Magerquark', 'low-fat quark'), ('heidelbeere', 80, 'Heidelbeeren', 'blueberries'),
   ('honig', 10, 'Honig', 'honey'), ('walnuss', 10, 'Walnüsse', 'walnuts')],
  ['Haferflocken mit der Milch aufkochen und 3–4 Min. unter Rühren quellen lassen.', 'Vom Herd nehmen und den Magerquark unterrühren.', 'Mit Beeren, Honig und gehackten Walnüssen toppen.'],
  ['Bring the oats and milk to a boil and simmer for 3–4 min, stirring.', 'Take off the heat and stir in the quark.', 'Top with berries, honey and chopped walnuts.'])

r('overnight-oats', 'fruehstueck', 5, 1, '🫙', '#d9a066', ['high-protein', 'vegetarisch', 'meal-prep'],
  'Overnight Oats Banane-Erdnuss', 'Banana peanut overnight oats',
  [('hafer', 50, 'Haferflocken', 'rolled oats'), ('skyr', 150, 'Skyr', 'skyr'), ('milch15', 100, 'Milch 1,5 %', 'milk 1.5 %'),
   ('chia', 10, 'Chiasamen', 'chia seeds'), ('banane', 100, 'Banane', 'banana'), ('erdnussmus', 15, 'Erdnussmus', 'peanut butter')],
  ['Haferflocken, Skyr, Milch und Chiasamen in einem Glas verrühren.', 'Über Nacht (mind. 4 Std.) in den Kühlschrank stellen.', 'Morgens mit Bananenscheiben und Erdnussmus servieren.'],
  ['Stir oats, skyr, milk and chia seeds together in a jar.', 'Refrigerate overnight (at least 4 h).', 'Serve with sliced banana and peanut butter.'])

r('ruehrei-spinat', 'fruehstueck', 10, 1, '🍳', '#e6b422', ['high-protein', 'low-carb', 'vegetarisch'],
  'Rührei mit Spinat & Vollkornbrot', 'Scrambled eggs with spinach & rye bread',
  [('ei', 120, '2 Eier', '2 eggs'), ('eiklar', 66, '2 Eiklar', '2 egg whites'), ('spinat', 60, 'Babyspinat', 'baby spinach'),
   ('tomate', 80, 'Tomate', 'tomato'), ('rapsoel', 5, 'Rapsöl', 'rapeseed oil'), ('vkbrot', 50, '1 Scheibe Vollkornbrot', '1 slice wholegrain rye bread'),
   (None, 0, 'Salz, Pfeffer', 'salt, pepper')],
  ['Öl in einer Pfanne erhitzen, Spinat kurz zusammenfallen lassen.', 'Eier und Eiklar verquirlen, würzen und in die Pfanne geben.', 'Bei mittlerer Hitze stocken lassen, dabei sanft rühren.', 'Mit Tomate und Vollkornbrot servieren.'],
  ['Heat the oil in a pan and wilt the spinach.', 'Whisk eggs and egg whites, season and pour into the pan.', 'Cook over medium heat, stirring gently, until set.', 'Serve with tomato and rye bread.'])

r('protein-pancakes', 'fruehstueck', 15, 1, '🥞', '#e8a33d', ['high-protein', 'vegetarisch'],
  'Protein-Pancakes mit Beeren', 'Protein pancakes with berries',
  [('hafer', 50, 'Haferflocken (gemahlen)', 'oats (ground)'), ('magerquark', 125, 'Magerquark', 'low-fat quark'),
   ('ei', 60, '1 Ei', '1 egg'), ('eiklar', 66, '2 Eiklar', '2 egg whites'), ('backpulver', 3, 'Backpulver', 'baking powder'),
   ('rapsoel', 3, 'Öl für die Pfanne', 'oil for the pan'), ('himbeere', 80, 'Himbeeren', 'raspberries'), ('ahorn', 10, 'Ahornsirup', 'maple syrup')],
  ['Haferflocken fein mahlen, mit Quark, Ei, Eiklar und Backpulver glatt rühren.', 'Pfanne mit wenig Öl auspinseln, kleine Pancakes 2 Min. je Seite backen.', 'Mit Himbeeren und Ahornsirup servieren.'],
  ['Grind the oats and mix with quark, egg, egg whites and baking powder until smooth.', 'Brush a pan with a little oil and cook small pancakes 2 min per side.', 'Serve with raspberries and maple syrup.'])

r('skyr-bowl', 'fruehstueck', 5, 1, '🍓', '#e05a6b', ['high-protein', 'vegetarisch', 'schnell'],
  'Skyr-Bowl mit Früchten & Nüssen', 'Skyr bowl with fruit & nuts',
  [('skyr', 250, 'Skyr', 'skyr'), ('erdbeere', 100, 'Erdbeeren', 'strawberries'), ('kiwi', 70, '1 Kiwi', '1 kiwi'),
   ('hafer', 20, 'Haferflocken', 'oats'), ('mandel', 10, 'Mandeln', 'almonds'), ('honig', 8, 'Honig', 'honey')],
  ['Skyr cremig rühren und in eine Schale geben.', 'Obst klein schneiden und darauf verteilen.', 'Mit Haferflocken, gehackten Mandeln und Honig toppen.'],
  ['Stir the skyr until creamy and put it in a bowl.', 'Chop the fruit and spread it on top.', 'Top with oats, chopped almonds and honey.'])

r('avocado-toast-ei', 'fruehstueck', 10, 1, '🥑', '#6a994e', ['vegetarisch'],
  'Avocado-Toast mit pochiertem Ei', 'Avocado toast with poached egg',
  [('vkbrot', 100, '2 Scheiben Vollkornbrot', '2 slices wholegrain rye bread'), ('avocado', 70, '½ Avocado', '½ avocado'),
   ('ei', 120, '2 Eier', '2 eggs'), ('zitronensaft', 5, 'Zitronensaft', 'lemon juice'), ('tomate', 50, 'Tomate', 'tomato'),
   (None, 0, 'Chiliflocken, Salz, Pfeffer', 'chili flakes, salt, pepper')],
  ['Brot rösten. Avocado mit Zitronensaft, Salz und Pfeffer zerdrücken.', 'Eier in siedendem Essigwasser 3–4 Min. pochieren.', 'Avocado aufs Brot streichen, Tomate und Ei darauflegen, mit Chili bestreuen.'],
  ['Toast the bread. Mash the avocado with lemon juice, salt and pepper.', 'Poach the eggs in simmering vinegar water for 3–4 min.', 'Spread avocado on the toast, add tomato and egg, sprinkle with chili.'])

r('menemen-fit', 'fruehstueck', 15, 2, '🍅', '#d1495b', ['high-protein', 'vegetarisch', 'türkisch'],
  'Menemen (Fit-Version)', 'Menemen (lean version)',
  [('ei', 240, '4 Eier', '4 eggs'), ('tomate', 300, 'Tomaten', 'tomatoes'), ('paprika', 120, 'Spitzpaprika', 'pointed pepper'),
   ('zwiebel', 50, '½ Zwiebel', '½ onion'), ('olivenoel', 8, 'Olivenöl', 'olive oil'), ('feta', 30, 'Feta', 'feta'),
   (None, 0, 'Pul Biber, Salz', 'pul biber, salt')],
  ['Zwiebel und Paprika in Olivenöl 4 Min. andünsten.', 'Gewürfelte Tomaten zugeben und 5 Min. einkochen.', 'Eier hineingeben und unter Rühren cremig stocken lassen.', 'Mit Feta und Pul Biber bestreuen.'],
  ['Sauté onion and pepper in olive oil for 4 min.', 'Add diced tomatoes and simmer 5 min.', 'Add the eggs and stir until creamy and set.', 'Sprinkle with feta and pul biber.'])

r('haehnchen-reis-brokkoli', 'mittag', 25, 2, '🍗', '#f4a259', ['high-protein', 'meal-prep'],
  'Hähnchen, Reis & Brokkoli', 'Chicken, rice & broccoli',
  [('haehnchen', 300, 'Hähnchenbrustfilet', 'chicken breast'), ('reis', 140, 'Basmatireis (roh)', 'basmati rice (dry)'),
   ('brokkoli', 300, 'Brokkoli', 'broccoli'), ('olivenoel', 10, 'Olivenöl', 'olive oil'), ('sojasauce', 15, 'Sojasauce', 'soy sauce'),
   (None, 0, 'Paprikapulver, Knoblauchpulver, Salz', 'paprika, garlic powder, salt')],
  ['Reis nach Packungsangabe kochen.', 'Hähnchen würfeln, würzen und in Öl 6–8 Min. rundum braten.', 'Brokkoli 5 Min. dämpfen.', 'Alles auf 2 Boxen/Teller verteilen und mit Sojasauce beträufeln.'],
  ['Cook the rice according to the packet.', 'Dice and season the chicken, fry in oil for 6–8 min.', 'Steam the broccoli for 5 min.', 'Divide into 2 boxes/plates and drizzle with soy sauce.'])

r('lachs-suesskartoffel', 'abend', 30, 2, '🐟', '#f28c6b', ['high-protein', 'glutenfrei'],
  'Ofenlachs mit Süßkartoffel & grünen Bohnen', 'Baked salmon with sweet potato & green beans',
  [('lachs', 250, 'Lachsfilet', 'salmon fillet'), ('suesskartoffel', 400, 'Süßkartoffel', 'sweet potato'),
   ('gbohne', 250, 'Grüne Bohnen', 'green beans'), ('olivenoel', 10, 'Olivenöl', 'olive oil'), ('zitronensaft', 10, 'Zitronensaft', 'lemon juice'),
   (None, 0, 'Dill, Salz, Pfeffer', 'dill, salt, pepper')],
  ['Ofen auf 200 °C vorheizen. Süßkartoffel in Spalten schneiden, mit der Hälfte des Öls mischen und 15 Min. backen.', 'Lachs würzen, mit Zitrone beträufeln und dazulegen; weitere 12 Min. backen.', 'Bohnen 6 Min. in Salzwasser garen, mit restlichem Öl schwenken.'],
  ['Preheat oven to 200 °C. Cut sweet potato into wedges, toss with half the oil and bake 15 min.', 'Season the salmon, drizzle with lemon, add to the tray and bake 12 more min.', 'Boil the beans 6 min in salted water and toss with the remaining oil.'])

r('chili-con-carne', 'meal', 40, 4, '🌶️', '#b23a48', ['high-protein', 'meal-prep', 'glutenfrei'],
  'Chili con Carne (mager)', 'Lean chili con carne',
  [('rinderhack', 500, 'Rinderhack', 'ground beef'), ('kidney_k', 250, 'Kidneybohnen (abgetropft)', 'kidney beans (drained)'),
   ('mais_k', 140, 'Mais (abgetropft)', 'sweetcorn (drained)'), ('tomate_dose', 800, 'Tomaten (Dose)', 'canned tomatoes'),
   ('paprika', 200, 'Paprika', 'bell pepper'), ('zwiebel', 100, 'Zwiebel', 'onion'), ('knoblauch', 10, 'Knoblauch', 'garlic'),
   ('tmark', 30, 'Tomatenmark', 'tomato paste'), ('rapsoel', 5, 'Rapsöl', 'rapeseed oil'),
   (None, 0, 'Kreuzkümmel, Chili, Paprikapulver, Salz', 'cumin, chili, paprika, salt')],
  ['Zwiebel und Knoblauch in Öl anschwitzen, Hack krümelig anbraten.', 'Tomatenmark und Gewürze kurz mitrösten.', 'Paprika und Tomaten zugeben, 20 Min. köcheln.', 'Bohnen und Mais unterheben, 5 Min. ziehen lassen. Hält 4 Tage im Kühlschrank.'],
  ['Sweat onion and garlic in oil, brown the mince.', 'Toast tomato paste and spices briefly.', 'Add pepper and tomatoes, simmer 20 min.', 'Fold in beans and corn, heat 5 min. Keeps 4 days in the fridge.'])

r('puten-wrap', 'mittag', 10, 1, '🌯', '#c9a227', ['high-protein', 'schnell'],
  'Puten-Wrap mit Joghurt-Dressing', 'Turkey wrap with yogurt dressing',
  [('tortilla', 65, '1 Weizentortilla', '1 wheat tortilla'), ('pute', 120, 'Putenbrust', 'turkey breast'),
   ('romana', 40, 'Romanasalat', 'romaine'), ('tomate', 60, 'Tomate', 'tomato'), ('gurke', 50, 'Gurke', 'cucumber'),
   ('joghurt01', 50, 'Magerjoghurt', 'fat-free yogurt'), ('rapsoel', 3, 'Rapsöl', 'rapeseed oil'),
   (None, 0, 'Knoblauch, Salz, Paprikapulver', 'garlic, salt, paprika')],
  ['Putenbrust in Streifen schneiden, würzen und in Öl 5 Min. braten.', 'Joghurt mit etwas Knoblauch und Salz verrühren.', 'Tortilla erwärmen, mit Dressing bestreichen, Salat, Gemüse und Pute darauf, fest einrollen.'],
  ['Slice and season the turkey, fry in oil for 5 min.', 'Mix yogurt with a little garlic and salt.', 'Warm the tortilla, spread with dressing, add salad, veg and turkey and roll up tightly.'])

r('thunfisch-salat', 'mittag', 10, 1, '🥗', '#3a86ff', ['high-protein', 'low-carb', 'schnell'],
  'Thunfisch-Bohnen-Salat', 'Tuna & bean salad',
  [('thunfisch_k', 130, 'Thunfisch im eigenen Saft', 'tuna in water'), ('kidney_k', 80, 'Kidneybohnen', 'kidney beans'),
   ('mais_k', 50, 'Mais', 'sweetcorn'), ('romana', 80, 'Romanasalat', 'romaine'), ('tomate', 100, 'Tomate', 'tomato'),
   ('gurke', 80, 'Gurke', 'cucumber'), ('olivenoel', 8, 'Olivenöl', 'olive oil'), ('apfelessig', 10, 'Apfelessig', 'apple vinegar')],
  ['Salat und Gemüse waschen und klein schneiden.', 'Thunfisch abtropfen lassen, mit Bohnen und Mais zugeben.', 'Mit Öl, Essig, Salz und Pfeffer anmachen.'],
  ['Wash and chop the salad and vegetables.', 'Drain the tuna and add with beans and corn.', 'Dress with oil, vinegar, salt and pepper.'])

r('spinatsalat-ziegenkaese', 'mittag', 15, 2, '🥬', '#5b8c5a', ['vegetarisch', 'low-carb'],
  'Spinatsalat mit Ziegenkäse & Heidelbeeren', 'Spinach salad with goat cheese & blueberries',
  [('spinat', 150, 'Babyspinat', 'baby spinach'), ('ziegenfrischkaese', 60, 'Ziegenfrischkäse', 'goat cheese'),
   ('heidelbeere', 60, 'Heidelbeeren', 'blueberries'), ('walnuss', 15, 'Walnüsse', 'walnuts'), ('olivenoel', 10, 'Olivenöl', 'olive oil'),
   ('senf', 5, 'Senf', 'mustard'), ('honig', 5, 'Honig', 'honey'), ('balsamico', 10, 'Balsamico', 'balsamic vinegar')],
  ['Spinat waschen und trocken schleudern.', 'Öl, Senf, Honig und Balsamico zu einem Dressing verrühren.', 'Spinat mit Dressing mischen, Ziegenkäse zerbröseln, Heidelbeeren und Walnüsse darüber geben.'],
  ['Wash and spin-dry the spinach.', 'Whisk oil, mustard, honey and balsamic into a dressing.', 'Toss spinach with the dressing, crumble the goat cheese and top with blueberries and walnuts.'])

r('buchweizen-bowl', 'mittag', 30, 2, '🥙', '#a1662f', ['vegetarisch', 'meal-prep'],
  'Würzige Buchweizen-Bowl mit Kürbis & Kichererbsen', 'Spiced buckwheat bowl with squash & chickpeas',
  [('buchweizen', 120, 'Buchweizen', 'buckwheat'), ('kuerbis', 300, 'Hokkaido-Kürbis', 'hokkaido squash'),
   ('kichererbse_k', 200, 'Kichererbsen (gekocht)', 'chickpeas (cooked)'), ('spinat', 80, 'Grünkohl/Spinat', 'kale/spinach'),
   ('zwiebel', 60, 'Rote Zwiebel', 'red onion'), ('feta', 50, 'Feta', 'feta'), ('walnuss', 15, 'Walnüsse', 'walnuts'),
   ('olivenoel', 12, 'Olivenöl', 'olive oil'), (None, 0, 'Kreuzkümmel, Paprika, Salz', 'cumin, paprika, salt')],
  ['Ofen auf 200 °C. Kürbis würfeln, mit Kichererbsen, Zwiebel, Öl und Gewürzen 25 Min. rösten.', 'Buchweizen in der doppelten Menge Wasser 12 Min. garen.', 'Alles mit Spinat mischen, mit Feta und Walnüssen bestreuen.'],
  ['Oven 200 °C. Dice the squash and roast with chickpeas, onion, oil and spices for 25 min.', 'Cook buckwheat in twice the amount of water for 12 min.', 'Toss everything with spinach, top with feta and walnuts.'])

r('rindfleisch-pfanne', 'abend', 20, 2, '🥩', '#8d3b2f', ['high-protein', 'low-carb'],
  'Rindfleisch-Gemüse-Pfanne', 'Beef & vegetable stir-fry',
  [('rinderhuefte', 300, 'Rinderhüfte', 'beef rump'), ('brokkoli', 200, 'Brokkoli', 'broccoli'), ('paprika', 150, 'Paprika', 'bell pepper'),
   ('champignon', 150, 'Champignons', 'mushrooms'), ('fruehlingszw', 40, 'Frühlingszwiebeln', 'spring onions'),
   ('sojasauce', 30, 'Sojasauce', 'soy sauce'), ('ingwer', 10, 'Ingwer', 'ginger'), ('sesam', 5, 'Sesam', 'sesame'),
   ('rapsoel', 10, 'Rapsöl', 'rapeseed oil')],
  ['Rindfleisch in dünne Streifen schneiden und in heißem Öl 2 Min. scharf anbraten, herausnehmen.', 'Gemüse und Ingwer 5 Min. bissfest braten.', 'Fleisch zurückgeben, mit Sojasauce ablöschen, mit Sesam und Frühlingszwiebeln bestreuen.'],
  ['Slice the beef thinly, sear in hot oil for 2 min and remove.', 'Stir-fry vegetables and ginger for 5 min.', 'Return the beef, add soy sauce, sprinkle with sesame and spring onions.'])

r('vollkornnudeln-bolognese', 'abend', 30, 3, '🍝', '#c0392b', ['high-protein', 'meal-prep'],
  'Vollkornnudeln Bolognese', 'Wholegrain spaghetti bolognese',
  [('vknudeln', 240, 'Vollkornnudeln (roh)', 'wholegrain pasta (dry)'), ('rinderhack', 400, 'Rinderhack', 'ground beef'),
   ('tomate_dose', 400, 'Tomaten (Dose)', 'canned tomatoes'), ('karotte', 100, 'Karotte', 'carrot'), ('zwiebel', 80, 'Zwiebel', 'onion'),
   ('knoblauch', 6, 'Knoblauch', 'garlic'), ('tmark', 20, 'Tomatenmark', 'tomato paste'), ('parmesan', 15, 'Parmesan', 'parmesan'),
   (None, 0, 'Oregano, Basilikum, Salz', 'oregano, basil, salt')],
  ['Zwiebel, Knoblauch und Karotte fein würfeln, mit dem Hack krümelig braten.', 'Tomatenmark kurz mitrösten, Tomaten und Kräuter zugeben, 20 Min. köcheln.', 'Nudeln al dente kochen, mit Soße und Parmesan servieren.'],
  ['Finely dice onion, garlic and carrot and brown with the mince.', 'Toast the tomato paste, add tomatoes and herbs and simmer 20 min.', 'Cook pasta al dente and serve with sauce and parmesan.'])

r('garnelen-zucchini', 'abend', 15, 2, '🍤', '#ef8354', ['high-protein', 'low-carb', 'schnell'],
  'Knoblauch-Garnelen mit Zucchini-Nudeln', 'Garlic prawns with zucchini noodles',
  [('garnele', 300, 'Garnelen', 'prawns'), ('zucchini', 400, 'Zucchini', 'zucchini'), ('tomate', 150, 'Cocktailtomaten', 'cherry tomatoes'),
   ('knoblauch', 8, 'Knoblauch', 'garlic'), ('olivenoel', 12, 'Olivenöl', 'olive oil'), ('zitronensaft', 10, 'Zitronensaft', 'lemon juice'),
   ('parmesan', 10, 'Parmesan', 'parmesan'), (None, 0, 'Chili, Petersilie, Salz', 'chili, parsley, salt')],
  ['Zucchini zu Spiralen schneiden.', 'Knoblauch in Öl anschwitzen, Garnelen 3 Min. braten.', 'Zucchini und Tomaten zugeben, 2 Min. schwenken, mit Zitrone, Chili und Parmesan servieren.'],
  ['Spiralize the zucchini.', 'Sweat garlic in oil, fry the prawns 3 min.', 'Add zucchini and tomatoes, toss 2 min, finish with lemon, chili and parmesan.'])

r('tofu-curry', 'abend', 25, 3, '🍛', '#f2a541', ['vegan', 'vegetarisch'],
  'Tofu-Gemüse-Curry mit Reis', 'Tofu vegetable curry with rice',
  [('tofu', 400, 'Tofu natur', 'firm tofu'), ('kokosmilch', 200, 'Kokosmilch', 'coconut milk'), ('brokkoli', 200, 'Brokkoli', 'broccoli'),
   ('paprika', 150, 'Paprika', 'bell pepper'), ('karotte', 100, 'Karotte', 'carrot'), ('zwiebel', 60, 'Zwiebel', 'onion'),
   ('reis', 180, 'Basmatireis (roh)', 'basmati rice (dry)'), ('ingwer', 10, 'Ingwer', 'ginger'), ('rapsoel', 8, 'Rapsöl', 'rapeseed oil'),
   (None, 0, 'Currypulver, Kurkuma, Salz', 'curry powder, turmeric, salt')],
  ['Reis kochen. Tofu würfeln und in Öl goldbraun braten.', 'Zwiebel, Ingwer und Currypulver anschwitzen, Gemüse 3 Min. mitbraten.', 'Kokosmilch und 100 ml Wasser zugeben, 8 Min. köcheln, Tofu unterheben.'],
  ['Cook the rice. Dice the tofu and fry in oil until golden.', 'Sweat onion, ginger and curry powder, add veg for 3 min.', 'Add coconut milk and 100 ml water, simmer 8 min, fold in the tofu.'])

r('linsen-suppe', 'mittag', 30, 3, '🍲', '#e07a5f', ['vegan', 'vegetarisch', 'türkisch', 'meal-prep'],
  'Rote-Linsen-Suppe (Mercimek)', 'Red lentil soup (Mercimek)',
  [('rlinse', 200, 'Rote Linsen', 'red lentils'), ('karotte', 120, 'Karotte', 'carrot'), ('kartoffel', 120, 'Kartoffel', 'potato'),
   ('zwiebel', 80, 'Zwiebel', 'onion'), ('tmark', 20, 'Tomatenmark', 'tomato paste'), ('olivenoel', 12, 'Olivenöl', 'olive oil'),
   ('bruehe', 10, 'Gemüsebrühe (Pulver)', 'vegetable stock (powder)'), ('zitronensaft', 15, 'Zitronensaft', 'lemon juice'),
   (None, 0, 'Kreuzkümmel, Pul Biber, Minze', 'cumin, pul biber, mint')],
  ['Zwiebel in Öl andünsten, Tomatenmark kurz mitrösten.', 'Linsen, gewürfelte Karotte und Kartoffel mit 1,2 l Wasser und Brühe 20 Min. kochen.', 'Fein pürieren, mit Kreuzkümmel abschmecken, mit Zitrone und Pul Biber servieren.'],
  ['Sweat onion in oil and toast the tomato paste.', 'Add lentils, diced carrot and potato, 1.2 l water and stock; simmer 20 min.', 'Blend smooth, season with cumin, serve with lemon and pul biber.'])

r('tavuk-sis-bulgur', 'abend', 30, 2, '🍢', '#d68c45', ['high-protein', 'türkisch'],
  'Tavuk Şiş mit Bulgur & Çoban Salat', 'Chicken shish with bulgur & shepherd salad',
  [('haehnchen', 300, 'Hähnchenbrust', 'chicken breast'), ('joghurt35', 60, 'Joghurt (Marinade)', 'yogurt (marinade)'),
   ('tmark', 15, 'Paprikamark/Tomatenmark', 'pepper/tomato paste'), ('bulgur', 120, 'Bulgur', 'bulgur'),
   ('tomate', 150, 'Tomaten', 'tomatoes'), ('gurke', 120, 'Gurke', 'cucumber'), ('zwiebel', 40, 'Zwiebel', 'onion'),
   ('petersilie', 15, 'Petersilie', 'parsley'), ('olivenoel', 12, 'Olivenöl', 'olive oil'), ('zitronensaft', 10, 'Zitronensaft', 'lemon juice')],
  ['Hähnchen würfeln, mit Joghurt, Mark, Salz und Gewürzen mind. 15 Min. marinieren, auf Spieße stecken.', 'Spieße in Grillpfanne oder Ofen 10–12 Min. grillen.', 'Bulgur mit doppelter Menge Wasser 10 Min. quellen lassen.', 'Tomate, Gurke, Zwiebel und Petersilie würfeln, mit Öl und Zitrone mischen.'],
  ['Dice the chicken, marinate with yogurt, paste, salt and spices for 15+ min, thread onto skewers.', 'Grill in a grill pan or oven for 10–12 min.', 'Soak bulgur in twice the water for 10 min.', 'Dice tomato, cucumber, onion and parsley, dress with oil and lemon.'])

r('kabeljau-ofengemuese', 'abend', 30, 2, '🐠', '#4d908e', ['high-protein', 'low-carb', 'glutenfrei'],
  'Kabeljau auf Ofengemüse', 'Cod on roasted vegetables',
  [('kabeljau', 300, 'Kabeljaufilet', 'cod fillet'), ('zucchini', 200, 'Zucchini', 'zucchini'), ('paprika', 200, 'Paprika', 'bell pepper'),
   ('tomate', 150, 'Cocktailtomaten', 'cherry tomatoes'), ('zwiebel', 60, 'Rote Zwiebel', 'red onion'), ('olivenoel', 12, 'Olivenöl', 'olive oil'),
   ('zitronensaft', 10, 'Zitronensaft', 'lemon juice'), (None, 0, 'Thymian, Salz, Pfeffer', 'thyme, salt, pepper')],
  ['Ofen auf 200 °C. Gemüse in Stücke schneiden, mit Öl und Gewürzen 15 Min. rösten.', 'Kabeljau würzen, auf das Gemüse legen und 12 Min. garen.', 'Mit Zitronensaft beträufeln.'],
  ['Oven 200 °C. Cut the vegetables and roast with oil and seasoning for 15 min.', 'Season the cod, place on the veg and bake 12 min.', 'Drizzle with lemon juice.'])

r('quinoa-salat-feta', 'meal', 20, 3, '🫑', '#90be6d', ['vegetarisch', 'meal-prep', 'glutenfrei'],
  'Quinoa-Salat mit Feta & Gemüse', 'Quinoa salad with feta & vegetables',
  [('quinoa', 180, 'Quinoa', 'quinoa'), ('gurke', 200, 'Gurke', 'cucumber'), ('paprika', 150, 'Paprika', 'bell pepper'),
   ('tomate', 200, 'Tomaten', 'tomatoes'), ('kichererbse_k', 150, 'Kichererbsen', 'chickpeas'), ('feta', 100, 'Feta', 'feta'),
   ('olivenoel', 15, 'Olivenöl', 'olive oil'), ('zitronensaft', 20, 'Zitronensaft', 'lemon juice'), ('petersilie', 15, 'Petersilie', 'parsley')],
  ['Quinoa gründlich waschen und 15 Min. in doppelter Menge Wasser garen, abkühlen lassen.', 'Gemüse würfeln, mit Kichererbsen und Quinoa mischen.', 'Mit Öl, Zitrone, Salz und Petersilie anmachen, Feta darüber bröseln.'],
  ['Rinse quinoa and cook in twice the water for 15 min, let cool.', 'Dice the veg and mix with chickpeas and quinoa.', 'Dress with oil, lemon, salt and parsley and crumble feta on top.'])

r('haehnchen-curry-meal', 'meal', 30, 4, '🍛', '#e9c46a', ['high-protein', 'meal-prep'],
  'Hähnchen-Curry Meal Prep', 'Chicken curry meal prep',
  [('haehnchen', 600, 'Hähnchenbrust', 'chicken breast'), ('kokosmilch', 200, 'Kokosmilch', 'coconut milk'),
   ('tomate_dose', 400, 'Tomaten (Dose)', 'canned tomatoes'), ('spinat', 150, 'Spinat', 'spinach'), ('zwiebel', 100, 'Zwiebel', 'onion'),
   ('knoblauch', 8, 'Knoblauch', 'garlic'), ('ingwer', 10, 'Ingwer', 'ginger'), ('reis', 280, 'Basmatireis (roh)', 'basmati rice (dry)'),
   ('rapsoel', 10, 'Rapsöl', 'rapeseed oil'), (None, 0, 'Garam Masala, Curry, Salz', 'garam masala, curry, salt')],
  ['Reis kochen. Hähnchen würfeln und in Öl anbraten.', 'Zwiebel, Knoblauch, Ingwer und Gewürze zugeben, 2 Min. rösten.', 'Tomaten und Kokosmilch zugeben, 15 Min. köcheln, am Ende Spinat unterheben.', 'Auf 4 Boxen verteilen – hält 4 Tage im Kühlschrank.'],
  ['Cook the rice. Dice and brown the chicken in oil.', 'Add onion, garlic, ginger and spices, toast 2 min.', 'Add tomatoes and coconut milk, simmer 15 min, stir in spinach at the end.', 'Divide into 4 boxes – keeps 4 days in the fridge.'])

r('putenhack-reis', 'meal', 25, 3, '🍚', '#bc6c25', ['high-protein', 'meal-prep'],
  'Burrito-Bowl mit Pute', 'Turkey burrito bowl',
  [('pute', 450, 'Putenbrust (gehackt)', 'turkey breast (minced)'), ('reis', 180, 'Reis (roh)', 'rice (dry)'),
   ('kidney_k', 200, 'Kidneybohnen', 'kidney beans'), ('mais_k', 140, 'Mais', 'sweetcorn'), ('paprika', 150, 'Paprika', 'bell pepper'),
   ('tomate', 150, 'Tomaten', 'tomatoes'), ('avocado', 80, 'Avocado', 'avocado'), ('limette', 15, 'Limettensaft', 'lime juice'),
   ('rapsoel', 8, 'Rapsöl', 'rapeseed oil'), (None, 0, 'Taco-Gewürz, Salz', 'taco seasoning, salt')],
  ['Reis kochen. Pute mit Gewürzen in Öl krümelig braten, Paprika 3 Min. mitbraten.', 'Bohnen und Mais erwärmen.', 'In Schalen anrichten, mit Tomate, Avocado und Limettensaft toppen.'],
  ['Cook the rice. Brown the turkey with spices in oil, add pepper for 3 min.', 'Warm beans and corn.', 'Arrange in bowls, top with tomato, avocado and lime juice.'])

r('ofen-kartoffel-quark', 'abend', 45, 2, '🥔', '#d4a373', ['vegetarisch', 'high-protein', 'glutenfrei'],
  'Ofenkartoffel mit Kräuterquark', 'Baked potato with herb quark',
  [('kartoffel', 600, 'Kartoffeln', 'potatoes'), ('magerquark', 250, 'Magerquark', 'low-fat quark'), ('milch15', 40, 'Milch', 'milk'),
   ('schnittlauch', 15, 'Schnittlauch', 'chives'), ('gurke', 100, 'Gurke', 'cucumber'), ('rapsoel', 6, 'Rapsöl', 'rapeseed oil'),
   (None, 0, 'Salz, Pfeffer, Knoblauch', 'salt, pepper, garlic')],
  ['Kartoffeln waschen, halbieren, mit Öl einreiben und bei 200 °C 35–40 Min. backen.', 'Quark mit Milch glatt rühren, Kräuter, Gurkenwürfel und Gewürze unterrühren.', 'Kartoffeln mit Kräuterquark servieren.'],
  ['Wash and halve the potatoes, rub with oil and bake at 200 °C for 35–40 min.', 'Stir quark with milk until smooth, add herbs, diced cucumber and seasoning.', 'Serve the potatoes with the herb quark.'])

r('caprese-haehnchen', 'abend', 25, 2, '🍅', '#e63946', ['high-protein', 'low-carb', 'glutenfrei'],
  'Caprese-Hähnchen aus dem Ofen', 'Baked caprese chicken',
  [('haehnchen', 350, 'Hähnchenbrust', 'chicken breast'), ('mozzarella_l', 100, 'Mozzarella light', 'light mozzarella'),
   ('tomate', 200, 'Tomaten', 'tomatoes'), ('basilikum', 10, 'Basilikum', 'basil'), ('olivenoel', 8, 'Olivenöl', 'olive oil'),
   ('balsamico', 15, 'Balsamico', 'balsamic vinegar'), ('rucola', 60, 'Rucola', 'rocket')],
  ['Ofen auf 200 °C. Hähnchen würzen, in Öl 2 Min. je Seite anbraten.', 'Mit Tomatenscheiben und Mozzarella belegen, 15 Min. backen.', 'Mit Basilikum, Balsamico und Rucola servieren.'],
  ['Oven 200 °C. Season the chicken and sear in oil 2 min per side.', 'Top with tomato slices and mozzarella and bake 15 min.', 'Serve with basil, balsamic and rocket.'])

r('protein-shake-schoko', 'snack', 3, 1, '🥤', '#6f4e37', ['high-protein', 'vegetarisch', 'schnell'],
  'Schoko-Bananen-Quark-Shake', 'Chocolate banana quark shake',
  [('magerquark', 200, 'Magerquark', 'low-fat quark'), ('milch15', 250, 'Milch 1,5 %', 'milk 1.5 %'), ('banane', 100, 'Banane', 'banana'),
   ('kakao', 10, 'Kakaopulver (ungesüßt)', 'cocoa powder (unsweetened)'), ('hafer', 20, 'Haferflocken', 'oats')],
  ['Alle Zutaten in den Mixer geben.', '30 Sek. cremig mixen – nach Wunsch mit Eiswürfeln.'],
  ['Put everything into a blender.', 'Blend for 30 s until creamy – add ice if you like.'])

r('huettenkaese-snack', 'snack', 3, 1, '🥒', '#81b29a', ['high-protein', 'low-carb', 'vegetarisch', 'schnell'],
  'Körniger Frischkäse mit Gemüsesticks', 'Cottage cheese with veggie sticks',
  [('koerniger', 200, 'Körniger Frischkäse', 'cottage cheese'), ('gurke', 100, 'Gurke', 'cucumber'), ('karotte', 100, 'Karotte', 'carrot'),
   ('paprika', 80, 'Paprika', 'bell pepper'), (None, 0, 'Schnittlauch, Pfeffer', 'chives, pepper')],
  ['Gemüse in Sticks schneiden.', 'Frischkäse mit Schnittlauch und Pfeffer würzen und zum Dippen servieren.'],
  ['Cut the vegetables into sticks.', 'Season the cottage cheese with chives and pepper and serve as a dip.'])

r('hummus-gemuese', 'snack', 10, 4, '🫘', '#c2a878', ['vegan', 'vegetarisch'],
  'Hummus mit Gemüse', 'Hummus with vegetables',
  [('kichererbse_k', 400, 'Kichererbsen (gekocht)', 'chickpeas (cooked)'), ('tahin', 40, 'Tahin', 'tahini'),
   ('zitronensaft', 30, 'Zitronensaft', 'lemon juice'), ('olivenoel', 15, 'Olivenöl', 'olive oil'), ('knoblauch', 5, 'Knoblauch', 'garlic'),
   ('karotte', 200, 'Karotten', 'carrots'), ('gurke', 200, 'Gurke', 'cucumber'), (None, 0, 'Kreuzkümmel, Salz', 'cumin, salt')],
  ['Kichererbsen mit Tahin, Zitrone, Knoblauch, Gewürzen und 50 ml Eiswasser fein pürieren.', 'Mit Olivenöl beträufeln.', 'Mit Gemüsesticks servieren – hält 4 Tage gekühlt.'],
  ['Blend chickpeas with tahini, lemon, garlic, spices and 50 ml ice water until smooth.', 'Drizzle with olive oil.', 'Serve with veggie sticks – keeps 4 days chilled.'])

r('edamame-snack', 'snack', 8, 1, '🫛', '#52b788', ['vegan', 'high-protein', 'schnell'],
  'Edamame mit Meersalz', 'Edamame with sea salt',
  [('edamame', 150, 'Edamame (gepalt, TK)', 'edamame (shelled, frozen)'), (None, 0, 'Meersalz, Chili', 'sea salt, chili')],
  ['Edamame 4–5 Min. in Salzwasser kochen.', 'Abgießen, mit Meersalz und Chili bestreuen.'],
  ['Boil the edamame in salted water for 4–5 min.', 'Drain and sprinkle with sea salt and chili.'])

r('proteinbrot-lachs', 'snack', 5, 1, '🍞', '#ff8fa3', ['high-protein', 'schnell'],
  'Proteinbrot mit Frischkäse & Pute', 'Protein bread with cream cheese & turkey',
  [('proteinbrot', 80, '2 Scheiben Eiweißbrot', '2 slices protein bread'), ('frischkaese_l', 40, 'Frischkäse light', 'light cream cheese'),
   ('putenaufschnitt', 60, 'Putenbrustaufschnitt', 'turkey breast slices'), ('gurke', 50, 'Gurke', 'cucumber'), ('rucola', 15, 'Rucola', 'rocket')],
  ['Brot mit Frischkäse bestreichen.', 'Mit Pute, Gurkenscheiben und Rucola belegen.'],
  ['Spread the bread with cream cheese.', 'Top with turkey, cucumber slices and rocket.'])

r('quark-dessert', 'suess', 5, 1, '🍨', '#ffafcc', ['high-protein', 'vegetarisch', 'schnell'],
  'Vanille-Quark mit Himbeeren', 'Vanilla quark with raspberries',
  [('magerquark', 250, 'Magerquark', 'low-fat quark'), ('milch15', 30, 'Milch', 'milk'), ('himbeere', 100, 'Himbeeren (TK)', 'raspberries (frozen)'),
   ('honig', 10, 'Honig', 'honey'), (None, 0, 'Vanille, Zimt', 'vanilla, cinnamon')],
  ['Quark mit Milch, Honig und Vanille cremig rühren.', 'Himbeeren antauen lassen und darüber geben.'],
  ['Stir quark with milk, honey and vanilla until creamy.', 'Let the raspberries thaw slightly and spoon over.'])

r('nicecream', 'suess', 5, 1, '🍌', '#f6bd60', ['vegan', 'vegetarisch', 'glutenfrei'],
  'Bananen-Nicecream mit Erdnuss', 'Banana nice cream with peanut',
  [('banane', 200, 'Banane (gefroren)', 'banana (frozen)'), ('mandeldrink', 40, 'Mandeldrink', 'almond drink'),
   ('erdnussmus', 15, 'Erdnussmus', 'peanut butter'), ('kakao', 5, 'Kakaopulver', 'cocoa powder')],
  ['Gefrorene Bananenstücke mit Mandeldrink im Mixer cremig pürieren.', 'Mit Erdnussmus und Kakao toppen und sofort genießen.'],
  ['Blend frozen banana chunks with almond drink until creamy.', 'Top with peanut butter and cocoa and enjoy right away.'])

r('fitte-lebkuchen', 'suess', 45, 8, '🍪', '#a0522d', ['vegetarisch'],
  'Fitte Lebkuchen', 'Healthy gingerbread cookies',
  [('dinkelvk', 120, 'Dinkel-Vollkornmehl', 'wholegrain spelt flour'), ('mandel', 80, 'gemahlene Mandeln', 'ground almonds'),
   ('magerquark', 100, 'Magerquark', 'low-fat quark'), ('ei', 60, '1 Ei', '1 egg'), ('honig', 60, 'Honig', 'honey'),
   ('kakao', 10, 'Kakaopulver', 'cocoa powder'), ('backpulver', 5, 'Backpulver', 'baking powder'), (None, 0, 'Lebkuchengewürz', 'gingerbread spice')],
  ['Ofen auf 180 °C. Alle Zutaten zu einem Teig verkneten.', 'Teig 1 cm dick ausrollen, Plätzchen ausstechen.', '12–14 Min. backen und auskühlen lassen.'],
  ['Oven 180 °C. Knead all ingredients into a dough.', 'Roll out 1 cm thick and cut out cookies.', 'Bake 12–14 min and let cool.'])

r('apfel-zimt-oats', 'fruehstueck', 10, 1, '🍎', '#c1121f', ['vegetarisch'],
  'Apfel-Zimt-Porridge', 'Apple cinnamon porridge',
  [('hafer', 60, 'Haferflocken', 'rolled oats'), ('milch15', 250, 'Milch 1,5 %', 'milk 1.5 %'), ('apfel', 120, 'Apfel', 'apple'),
   ('walnuss', 10, 'Walnüsse', 'walnuts'), ('honig', 8, 'Honig', 'honey'), (None, 0, 'Zimt', 'cinnamon')],
  ['Apfel reiben, mit Haferflocken, Milch und Zimt 4 Min. köcheln.', 'Mit Walnüssen und Honig servieren.'],
  ['Grate the apple and simmer with oats, milk and cinnamon for 4 min.', 'Serve with walnuts and honey.'])

r('rinderfilet-salat', 'abend', 20, 2, '🥗', '#7f5539', ['high-protein', 'low-carb', 'glutenfrei'],
  'Steak-Salat mit Rucola & Parmesan', 'Steak salad with rocket & parmesan',
  [('rinderfilet', 300, 'Rinderfilet', 'beef fillet'), ('rucola', 80, 'Rucola', 'rocket'), ('feldsalat', 60, 'Feldsalat', 'lamb\'s lettuce'),
   ('tomate', 150, 'Cocktailtomaten', 'cherry tomatoes'), ('parmesan', 20, 'Parmesan', 'parmesan'), ('olivenoel', 12, 'Olivenöl', 'olive oil'),
   ('balsamico', 15, 'Balsamico', 'balsamic vinegar')],
  ['Steak würzen und je Seite 3 Min. scharf braten, 5 Min. ruhen lassen.', 'Salat und Tomaten mit Öl und Balsamico anmachen.', 'Steak in Scheiben schneiden, auf dem Salat anrichten, Parmesan darüber hobeln.'],
  ['Season the steak, sear 3 min per side and rest 5 min.', 'Dress salad and tomatoes with oil and balsamic.', 'Slice the steak, arrange on the salad and shave parmesan over.'])

r('shakshuka', 'fruehstueck', 25, 2, '🍳', '#d62828', ['vegetarisch', 'high-protein', 'glutenfrei'],
  'Shakshuka', 'Shakshuka',
  [('ei', 240, '4 Eier', '4 eggs'), ('tomate_dose', 400, 'Tomaten (Dose)', 'canned tomatoes'), ('paprika', 150, 'Paprika', 'bell pepper'),
   ('zwiebel', 60, 'Zwiebel', 'onion'), ('knoblauch', 6, 'Knoblauch', 'garlic'), ('olivenoel', 10, 'Olivenöl', 'olive oil'),
   ('feta', 30, 'Feta', 'feta'), ('petersilie', 10, 'Petersilie', 'parsley'), (None, 0, 'Kreuzkümmel, Paprika, Chili', 'cumin, paprika, chili')],
  ['Zwiebel, Knoblauch und Paprika in Öl 5 Min. dünsten, Gewürze zugeben.', 'Tomaten zugeben und 10 Min. einkochen.', 'Vier Mulden formen, Eier hineingleiten lassen, zugedeckt 6–8 Min. stocken lassen.', 'Mit Feta und Petersilie servieren.'],
  ['Sauté onion, garlic and pepper in oil for 5 min, add spices.', 'Add tomatoes and simmer 10 min.', 'Make four wells, crack in the eggs and cook covered 6–8 min.', 'Serve with feta and parsley.'])

r('lachs-bowl', 'mittag', 20, 1, '🍣', '#ff7b54', ['high-protein'],
  'Lachs-Poke-Bowl', 'Salmon poke bowl',
  [('lachs', 120, 'Lachs (Sushi-Qualität)', 'salmon (sushi grade)'), ('reis', 70, 'Sushireis (roh)', 'sushi rice (dry)'),
   ('edamame', 60, 'Edamame (gepalt)', 'edamame (shelled)'), ('gurke', 80, 'Gurke', 'cucumber'), ('avocado', 50, 'Avocado', 'avocado'),
   ('karotte', 50, 'Karotte', 'carrot'), ('sojasauce', 15, 'Sojasauce', 'soy sauce'), ('sesam', 5, 'Sesam', 'sesame')],
  ['Reis kochen und abkühlen lassen.', 'Lachs würfeln und mit Sojasauce marinieren.', 'Reis in eine Schale geben, Lachs, Edamame, Gemüse und Avocado darauf anrichten, mit Sesam bestreuen.'],
  ['Cook the rice and let it cool.', 'Dice the salmon and marinate in soy sauce.', 'Put rice in a bowl, arrange salmon, edamame, veg and avocado on top, sprinkle with sesame.'])

r('couscous-haehnchen', 'mittag', 20, 2, '🥘', '#e9a03b', ['high-protein'],
  'Couscous-Pfanne mit Hähnchen', 'Couscous pan with chicken',
  [('haehnchen', 250, 'Hähnchenbrust', 'chicken breast'), ('couscous', 120, 'Couscous', 'couscous'), ('zucchini', 150, 'Zucchini', 'zucchini'),
   ('paprika', 150, 'Paprika', 'bell pepper'), ('erbse_tk', 80, 'Erbsen (TK)', 'peas (frozen)'), ('olivenoel', 10, 'Olivenöl', 'olive oil'),
   ('bruehe', 5, 'Gemüsebrühe', 'vegetable stock'), (None, 0, 'Ras el Hanout, Salz, Minze', 'ras el hanout, salt, mint')],
  ['Couscous mit 200 ml heißer Brühe übergießen, 5 Min. quellen lassen.', 'Hähnchen würfeln und mit Gewürzen in Öl anbraten, Gemüse 4 Min. mitbraten.', 'Couscous unterheben und mit Minze servieren.'],
  ['Pour 200 ml hot stock over the couscous and let it swell 5 min.', 'Dice the chicken and fry with spices in oil, add veg for 4 min.', 'Fold in the couscous and serve with mint.'])

r('eiweiss-muffins', 'snack', 25, 6, '🧁', '#f4a261', ['high-protein', 'low-carb', 'meal-prep', 'vegetarisch'],
  'Gemüse-Ei-Muffins', 'Veggie egg muffins',
  [('ei', 360, '6 Eier', '6 eggs'), ('eiklar', 130, '4 Eiklar', '4 egg whites'), ('spinat', 80, 'Spinat', 'spinach'),
   ('paprika', 100, 'Paprika', 'bell pepper'), ('tomate', 80, 'Tomaten', 'tomatoes'), ('feta', 60, 'Feta', 'feta'),
   (None, 0, 'Salz, Pfeffer, Oregano', 'salt, pepper, oregano')],
  ['Ofen auf 180 °C. Gemüse klein schneiden und in ein Muffinblech (12 Mulden) verteilen.', 'Eier und Eiklar verquirlen, würzen und darüber gießen, Feta darüber bröseln.', '20 Min. backen. Halten 4 Tage im Kühlschrank (2 Muffins = 1 Portion).'],
  ['Oven 180 °C. Chop the veg and divide into a 12-cup muffin tin.', 'Whisk eggs and whites, season, pour over and crumble feta on top.', 'Bake 20 min. Keep 4 days in the fridge (2 muffins = 1 serving).'])

r('cashew-energyballs', 'suess', 15, 6, '🟤', '#8d6e63', ['vegan', 'vegetarisch', 'glutenfrei'],
  'Dattel-Cashew-Energy-Balls', 'Date cashew energy balls',
  [('dattel', 120, 'Datteln (entsteint)', 'dates (pitted)'), ('cashew', 80, 'Cashewkerne', 'cashews'), ('hafer', 40, 'Haferflocken', 'oats'),
   ('kakao', 10, 'Kakaopulver', 'cocoa powder'), (None, 0, 'Prise Salz', 'pinch of salt')],
  ['Alle Zutaten im Mixer zu einer klebrigen Masse verarbeiten.', '12 Kugeln formen (2 Kugeln = 1 Portion) und 30 Min. kühlen.'],
  ['Blend everything into a sticky mass.', 'Roll into 12 balls (2 balls = 1 serving) and chill 30 min.'])

r('gruene-bohnen-haehnchen-ofen', 'abend', 35, 2, '🍠', '#e76f51', ['high-protein', 'glutenfrei'],
  'Hähnchen-Süßkartoffel-Blech', 'Chicken & sweet potato tray bake',
  [('haehnchen', 300, 'Hähnchenbrust', 'chicken breast'), ('suesskartoffel', 350, 'Süßkartoffel', 'sweet potato'),
   ('brokkoli', 250, 'Brokkoli', 'broccoli'), ('zwiebel', 80, 'Rote Zwiebel', 'red onion'), ('olivenoel', 15, 'Olivenöl', 'olive oil'),
   ('joghurt01', 100, 'Magerjoghurt (Dip)', 'fat-free yogurt (dip)'), (None, 0, 'Paprika, Knoblauch, Salz', 'paprika, garlic, salt')],
  ['Ofen auf 210 °C. Süßkartoffel würfeln, mit Öl und Gewürzen 10 Min. backen.', 'Hähnchenwürfel, Brokkoli und Zwiebel dazugeben, weitere 18 Min. backen.', 'Mit Knoblauch-Joghurt-Dip servieren.'],
  ['Oven 210 °C. Dice the sweet potato, toss with oil and spices and bake 10 min.', 'Add diced chicken, broccoli and onion and bake 18 more min.', 'Serve with garlic yogurt dip.'])


def build():
    out = []
    for (rid, cat, mins, serv, emoji, color, tags, n_de, n_en, ings, st_de, st_en) in R:
        tot = {k: 0.0 for k in N}; tot_g = 0
        li = []
        for key, g, de, en in ings:
            li.append({'g': g, 'de': de, 'en': en, 'bls': K[key] if key else None})
            if not key: continue
            b = BLS[K[key]]; tot_g += g
            for k in N:
                tot[k] += (b.get(k) or 0) * g / 100
        per = {k: round(tot[k] / serv, 1) for k in N}; per['kcal'] = round(tot['kcal'] / serv)
        out.append({'id': rid, 'cat': cat, 'min': mins, 'serv': serv, 'emoji': emoji, 'color': color, 'tags': tags,
                    'de': n_de, 'en': n_en, 'ings': li, 'steps': {'de': st_de, 'en': st_en},
                    'per': per, 'portionG': round(tot_g / serv), 'img': f'rezepte/img/{rid}.jpg', 'imgOk': os.path.exists(os.path.join(ROOT, 'rezepte', 'img', f'{rid}.jpg'))})
    ids = [x['id'] for x in out]; assert len(ids) == len(set(ids))
    meta = {'source': 'Eigene Rezepte von Dr. Muskel Coach; Nährwerte berechnet aus BLS 4.0 (Max Rubner-Institut 2025)',
            'note': 'Werte pro Portion = Summe der Zutaten (wie eingewogen) / Portionen. Gewürze ohne Energie nicht berechnet.',
            'built': datetime.date.today().isoformat(), 'cats': {k: {'de': v[0], 'en': v[1]} for k, v in CAT.items()}}
    json.dump({'meta': meta, 'recipes': out}, open(os.path.join(ROOT, 'rezepte.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
    print(len(out), 'Rezepte')
    for x in out: print(f"{x['id']:32} {x['per']['kcal']:5} kcal  P{x['per']['p']:5}  C{x['per']['c']:5}  F{x['per']['f']:5}")

build()
