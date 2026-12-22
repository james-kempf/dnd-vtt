"""Routes a magic item (as items_magic.py parses it) into the weapons, armor or gear list of data/seed/items.json.

A magic item is a weapon, armor or gear entry that also carries rarity, itemType, attunement, attunementReq,
description and (weapons and armor) `bonus`. An item that names one base weapon or armor ("Weapon (longsword)",
"Armor (plate)") copies that item's stats; one that does not ("Weapon (any sword)", "Armor (light, medium, or
heavy)") is `generic`: the character picks the base on the sheet. Ammunition has no attack of its own, so it is gear.
"""
import re

# One entry per bonus for the "+1, +2, or +3" families: (new id suffix, bonus, rarity). Rarities as the DMG gives them.
SPLITS = {
    'weapon-1-2-or-3': ('Weapon', 'weapon-{n}', [(1, 'uncommon'), (3, 'very rare')]),  # the book's +2 is `weapon-2`
    'armor-1-2-or-3': ('Armor', 'armor-{n}', [(1, 'rare'), (2, 'very rare'), (3, 'legendary')]),
    'shield-1-2-or-3': ('Shield', 'shield-{n}', [(1, 'uncommon'), (2, 'rare'), (3, 'very rare')]),
    'ammunition-1-2-or-3': ('Ammunition', 'ammunition-{n}', [(1, 'uncommon'), (2, 'rare'), (3, 'very rare')]),
    'wand-of-the-war-mage-1-2-or-3': ('Wand of the War Mage', 'wand-of-the-war-mage-{n}', [(1, 'uncommon'), (2, 'rare'), (3, 'very rare')]),
}
SPLIT_TEXT = {
    'weapon-1-2-or-3': '+{n} bonus to attack and damage rolls made with this magic weapon.',
    'armor-1-2-or-3': '+{n} bonus to AC while wearing this armor.',
    'shield-1-2-or-3': 'While holding this shield, you have a +{n} bonus to AC. This bonus is in addition to the shield\'s normal bonus to AC.',
    'ammunition-1-2-or-3': '+{n} bonus to attack and damage rolls made with this piece of magic ammunition. Once it hits a target, the ammunition is no longer magical.',
    'wand-of-the-war-mage-1-2-or-3': 'While holding this wand, you gain a +{n} bonus to spell attack rolls. In addition, you ignore half cover when making a spell attack.',
}

TYPE_FIX = {'Wondrous Item': 'Wondrous item', 'SCROLL OF PROTECTION Armor (Shield)': 'Armor (shield)'}
BASE_ALIAS = {'scale mail': 'scale-mail', 'chain mail': 'chain-mail', 'chain shirt': 'chain-shirt', 'plate': 'plate', 'shield': 'shield'}
# Items whose text states a different damage type than the base weapon's.
DAMAGE_TYPE = {'sun-blade': 'radiant'}
# A +N in the text that is not a flat bonus (grows with runes, applies only to ranged attacks, comes from a neighbouring
# OCR'd entry): left to the description.
NO_BONUS = {'moonblade', 'pariahs-shield', 'vicious-weapon', 'arrow-catching-shield'}
# Fixes for OCR damage the book scan cannot yield, applied to the parsed item before routing (so a re-import keeps them).
# Descriptions are the 2014 DMG text, cleaned against the roll20 compendium (Sentinel Shield) or the DMG (the rest: roll20
# serves the 2024 wording for Vicious Weapon and Mace of Smiting).
DESCRIPTION_FIX = {
    'sentinel-shield': 'While holding this shield, you have advantage on initiative rolls and Wisdom (Perception) checks. The shield is emblazoned with a symbol of an eye.',
    'vicious-weapon': "When you roll a 20 on your attack roll with this magic weapon, the target takes an extra 7 damage of the weapon's type.",
}
# Sun Blade is a longsword that is also finesse (DMG).
EXTRA_PROPERTIES = {'sun-blade': ['finesse']}
# Items the scan cannot yield (empty OCR): parsed-item shaped, routed like the rest. Roll20: Melee weapon (martial, scimitar),
# very rare (requires attunement), Melee Attacks +2 / Melee Damage +2, finesse, light.
MANUAL_ITEMS = [
    dict(id='scimitar-of-speed', name='Scimitar of Speed', rarity='very rare', itemType='Weapon (scimitar)', attunement=True,
         description='You gain a +2 bonus to attack and damage rolls made with this magic weapon. In addition, you can make one attack with it as a bonus action on each of your turns.', book='dmg14'),
]

# --- Description cleaning ---------------------------------------------------------------------------------------------
# The scans put page furniture (running heads, art captions, the next entry's title and text) into the middle or the
# end of an entry. `clean_description` strips it in two layers: generic patterns, then CLEAN_OPS per item id. Every op is
# a literal match that is gone after it has run, so cleaning clean text, or cleaning twice, changes nothing.
# Op kinds: ('rep', old, new) replaces every occurrence; ('range', start, end) deletes from `start` up to (not
# including) `end`; ('cut', marker) deletes `marker` and everything after it (the next entry's text); ('tail', marker, new)
# replaces `marker` and everything after it; ('span', start, end, new) replaces from `start` up to `end` with `new`; ('end', marker) deletes `marker` only at the very end;
# ('endrep', marker, new) replaces `marker` only at the very end.
PAGE_HEAD_RE = re.compile(r"\s*\b[CG]?HAPTER[ .]?\d\s*[|}:\\]*\s*(?:TREASURES?|FREASURE|MAGICAL MISCELLANY|MAGIC ITEMS|DUNGEON MASTER'S TOOLS)\b(?:\s+\d{3}\b)*", re.I)
# OCR slips that are unambiguous in any item text: "1|" and "expend |" for a 1, "Ona 1" for "On a 1", "toa" for "to a".
OCR_SLIPS = [(re.compile(r'(?<=expend )\| |(?<=weighs )\| '), '1 '), (re.compile(r'(?<=\d)\| '), ' '),
             (re.compile(r'\bOna (?=\d)'), 'On a '), (re.compile(r'\btoa (?=maximum|Tiny|minimum)'), 'to a '),
             # A small word glued to the article ("ona", "Asa", "bya"): matched only as a whole token followed by a space, so
             # "Ina"/"tota"/"data" style words are untouched. The dataset has no real word of these forms.
             (re.compile(r'\b(on|as|in|to|if|and|with|by|of)a (?=\S)', re.I), lambda m: m.group(1) + ' a '),
             (re.compile(r'(?<=\dd\d) \u2014 (?=\d)'), ' - '),  # "1d4 \u2014 1": the minus sign OCR'd as an em dash
             (re.compile(r"\bl-inch\b"), '1-inch'), (re.compile(r'\bist-level\b'), '1st-level'), (re.compile(r'(?<![\w])/ight\b'), 'light'),
             (re.compile(r'\bemotionl(?!ess)\b'), 'emotionless'), (re.compile(r"Fraz- Urb'luu"), "Fraz-Urb'luu"),
             (re.compile(r'\bIfyou\b'), 'If you')]
# Bullets: OCR renders the book's bullet as "\u00ab", "\u00a2", "\u00bb", or a "+"/"-" after a sentence end or colon.
BULLET_RES = [(re.compile(r'(?<=\s)[\u00ab\u00a2\u00bb](?=\s)'), '\u2022'), (re.compile(r'(?<=[:.)]) [+-] (?=[A-Z])'), ' \u2022 ')]
# attunement prefix the scan leaves on a description: "(+3) (requires attunement by a wizard)"; "(+3)" is a rarity-bonus label
ATTUNE_PREFIX_RE = re.compile(r'^\s*(?:\(\+\d\)\s*)?(?:\(requires attunement(?:\s+(by[^)]*))?\)\s*)?')
SPELL_LEVEL_TABLES = ("1st-level spells (d6): 1 burning hands, 2 chaos bolt (see chapter 2), 3 color spray, 4 faerie fire, 5 fog cloud, 6 thunderwave. "
                      "2nd-level spells (d6): 1 blur, 2 gust of wind, 3 heat metal, 4 Melf's acid arrow, 5 scorching ray, 6 shatter. "
                      "3rd-level spells (d6): 1 fear, 2 feign death, 3 fireball, 4 gaseous form, 5 sleet storm, 6 stinking cloud. "
                      "4th-level spells (d4): 1 confusion, 2 conjure minor elementals, 3 Evard's black tentacles, 4 ice storm. "
                      "5th-level spells (d4): 1 animate objects, 2 cloudkill, 3 cone of cold, 4 flame strike.")
CLEAN_OPS = {
    'sword-of-answering': [('cut', ' Pia RDM')],
    'sword-of-life-stealing': [('cut', ' SworD OF SHARPNESS'), ('rep', 'an extra 1 necrotic', 'an extra 1d6 necrotic'), ('rep', 'Ye also gain', 'You also gain')],
    'devotees-censer': [('rep', " Devoree's CENSER", ''), ('rep', '1d 8', '1d8')],
    'mind-blade': [('rep', 'mind | blade', 'mind blade')],
    'dragon-scale-mail': [('cut', ' DEMON Armor')],
    'mariners-armor': [('cut', ' MEDALLION oF THOUGHTS')],
    'alchemy-jug': [('cut', ' x rs ')],
    'bag-of-tricks': [
        ('rep', '© Bac oF Tricks Beir oF St Giant StRe Bett oF DWARVENKIND Gray BAG OF TRICKS d&8 Creature d&8 = Creature', 'Gray bag: d8 Creature d8 Creature'),
        ('rep', 'Rust BAG OF TRICKS d&8 Creature d8 Creature ] Rat', 'Rust bag: d8 Creature d8 Creature 1 Rat'),
        ('rep', 'TAN BAG OF TRICKS d&8 Creature d&8 = Creature', 'Tan bag: d8 Creature d8 Creature'),
        ('rep', '3. +Badger', '3 Badger'), ('rep', '3. Mastiff', '3 Mastiff'), ('rep', '2 ~ Ape', '2 Ape'), ('rep', '‘Tiger', 'Tiger')],
    'bead-of-force': [('rep', ' Boors oF ELVENKIND', '')],
    'boots-of-speed': [('cut', ' X Boots OF THE')],
    'bracers-of-archery': [('cut', ' Brazier of COMMANDING')],
    'carpet-of-flying': [('cut', ' ins af > |'), ('rep', 'Bimraaie', '5 ft. x 7 ft.')],
    'cloak-of-the-manta-ray': [('cut', ' CLOAK OF THE Manta Ray')],
    'deck-of-illusions': [('rep', "Dancinc Swore Daern's INSTANT Fortress > | ", ''), ('rep', 'Eight of clubs Ore', 'Eight of clubs Orc')],
    'dust-of-sneezing-and-choking': [('rep', ' DriFrGciose Dust oF SNEEZING AND CHOKING', ''), ('rep', 'The /esser restoration', 'The lesser restoration')],
    'elemental-gem': [('rep', ' > v= ys" } e GOLOEN LIoNs ad ee S al', '')],
    'eversmoking-bottle': [('rep', ' EVERSMOKING Bort.e Ivory Goats', '')],
    'eyes-of-the-eagle': [('cut', ' OpsiDiAN StTeeo')],
    'folding-boat': [('rep', ' Frame TONGUE', ''), ('cut', ' ‘Frost BRAND')],
    'helm-of-brilliance': [('rep', ' When you hit with TAMMER OF THUNDERBOLTS Heim oF Brilliance HELM oF',
        " When you hit with an attack using the blazing weapon, the target takes an extra 1d6 fire damage. The flames last until you use a bonus action to speak the command word again or until you drop or stow the weapon. "
        "Roll a d20 if you are wearing the helm and take fire damage as a result of failing a saving throw against a spell. On a roll of 1, the helm emits beams of light from its remaining gems. "
        "Each creature within 60 feet of the helm other than you must succeed on a DC 17 Dexterity saving throw or be struck by a beam, taking radiant damage equal to the number of gems in the helm. The helm and its gems are then destroyed.")],
    'horn-of-blasting': [('rep', ' Ho.y AvEeNGER i Horn oF BLASTING', '')],
    'immovable-rod': [('cut', ' Doss Lute')],
    'ioun-stone': [('rep', ' ANSTRUTH Harpe Cui Lyre', ''), ('rep', 'cast the loun Stones IRON Banes oF Bitarro spell', 'cast the spell'),
                   ('rep', 'An Joun stone is named after Loun', 'An Ioun stone is named after Ioun'), ('rep', 'types of Toun stone', 'types of Ioun stone')],
    'iron-bands-of-bilarro': [('end', ' i \\')],
    'manual-of-golems': [('rep', 'MIRROR OF F ay To create', 'To create'), ('rep', 'shown on Lire TRAPPING the table', 'shown on the table')],
    'mirror-of-life-trapping': [('range', ' MANUAL OF FLESH', ' If the mirror traps')],
    'necklace-of-adaptation': [('cut', ' NECKLACE OF Prayer Beans')],
    'nolzurs-marvelous-pigments': [('rep', ' NECKLACE OF ADAPTATION', '')],
    'oil-of-etherealness': [('rep', ' i838 N 184 PEeERtapT OF Wounpd CLosure', '')],
    'philter-of-love': [('cut', ' Pipes oF HAUNTING')],
    'potion-of-healing': [('rep', ' WwW 188', ' Potion of ... Rarity HP Regained Healing Common 2d4 + 2 Greater healing Uncommon 4d4 + 4 Superior healing Rare 8d4 + 8 Supreme healing Very rare 10d4 + 20')],
    'ring-of-animal-influence': [('cut', " Quaat's FEATHER TOKENS"),
        ('rep', '(save DC 13) + Fear (save DC 13), targeting only beasts that have an Intelligence of 3 or lower + Speak', '(save DC 13) \u2022 Fear (save DC 13), targeting only beasts that have an Intelligence of 3 or lower \u2022 Speak')],
    'ring-of-invisibility': [('rep', ' RING OF MINO SHIELOING', '')],
    'ring-of-shooting-stars': [('rep', 'as an . action', 'as an action'), ('rep', ' Fire ReESsisTANCE RING oF Seert StorinG',
        " sphere, the sphere discharges lightning at that creature and disappears. That creature must make a DC 15 Dexterity saving throw. On a failed save, the creature takes lightning damage based on the number of spheres you created. "
        "Spheres Lightning Damage 4 2d4 3 2d6 2 5d4 1 4d12 Shooting Stars. You can expend 1 to 3 charges as an action. For every charge you expend, you launch a glowing mote of light from the ring at a point you can see within 60 feet of you. "
        "Each creature within a 15-foot cube originating from that point is showered in sparks and must make a DC 15 Dexterity saving throw, taking 5d4 fire damage on a failed save, or half as much damage on a successful one.")],
    'ring-of-the-ram': [('rep', 'an object you can The ring makes', "an object you can see within 60 feet of you that isn't being worn or carried. The ring makes")],
    'robe-of-stars': [('rep', 'Daily at dusk, 145) removed', 'Daily at dusk, 1d6 removed')],
    'pariahs-shield': [('rep', "normal bonus to AC, When", "normal bonus to AC. When")],
    'robe-of-useful-items': [('rep', ': + Dagger + Bullseye lantern (filled and lit) + Steel mirror + 10-foot pole - Hempen rope (50 feet, coiled) + Sack In',
                              ': \u2022 Dagger \u2022 Bullseye lantern (filled and lit) \u2022 Steel mirror \u2022 10-foot pole \u2022 Hempen rope (50 feet, coiled) \u2022 Sack. In')],
    'robe-of-eyes': [('rep', ' CHAPTER 7 Rose of Eves FREAS( RE Rose of Stars', ''), ('rep', 'for /ight', 'for light'), ('rep', 'wearing this robe A light', 'wearing this robe. A light')],
    'rod-of-absorption': [('rep', 'you can convert 3 levels stored in the rod into a 3rd-level spell slot.', 'you can use 3 levels stored in the rod as a 3rd-level spell slot.'), ('rep', 'spell Rose oF Userut Items Roo oF ABSORPTION Rose oF THE ARCHMAG! Roo oF RucersHip Roo oF Loro.y MicHr',
        "spell slots, up to a maximum of 5th level. You use the stored levels in place of your slots, but otherwise cast the spell as normal. For example, you can use 3 levels stored in the rod as a 3rd-level spell slot.")],
    'sovereign-glue': [('cut', ' SPELL SCROLL'), ('rep', 'oF with a wish', 'or with a wish')],
    'staff-of-charming': [('rep', ' SraFr oF Fire STAFF OF CHARMING SovereIGcn Glue', '')],
    'staff-of-fire': [('rep', 'roll ad20', 'roll a d20')],
    'staff-of-the-magi': [('cut', ' Srarr OF THE PYTHON')],
    'talisman-of-ultimate-evil': [('cut', ' Tome OF LEADERSHIP')],
    'wand-of-binding': [('rep', ' UNIVERSAL', ''), ('rep', ' Peene', ''), ('rep', ' Wane oF BINDING WAND OF Enemy DETECTION Wand OF FEAR Wand oF PotyvmorPH CQHAPTER.7 | TREASURE', '')],
    'wand-of-lightning-bolts': [('rep', 'WANED OF LIGHTNING Bouts ', ''), ('rep', 'use en action', 'use an action'), ('rep', 'Ughtning bolt', 'lightning bolt'), ('rep', 'tmerease', 'increase')],
    'wand-of-magic-detection': [('rep', 'WAND oF MaGic DeTecTION ', '')],
    'wind-fan': [('rep', 'cast the Susi of wind spell', 'cast the gust of wind spell')],
    'orb-of-dragonkind': [('rep', ' Ors oF DRAGONKIND Eve ano Hanno OF VECNA', ''), ('rep', 'as long 2s', 'as long as'), ('rep', 'from i.', 'from it.')],
    'perfume-of-bewitching': [('cut', ' ~ \\ 138')],
    'wand-of-smiles': [('end', ' - | i“')],
    'amulet-of-the-devout': [('rep', '(+3) (requires attunement by a cleric or paladin) ', '')],
    'astromancy-archive': [('rep', 'You canuse', 'You can use'), ('rep', 'When acreature', 'When a creature')],
    'baba-yagas-mortar-and-pestle': [('rep', 'that,cement', 'that cement'), ('rep', "youcan't", "you can't"), ('rep', '6-inchlong', '6-inch-long')],
    'cauldron-of-rebirth': [('rep', ' CauLORON OF REBIRTH', ''), ('rep', 'a Suitable component', 'a suitable component')],
    'crook-of-rao': [('rep', ' Crook of Rao +.', '')],
    'crystalline-chronicle': [('rep', ' CRYSTALLINE ay', " spellbook for you, with its spells and other writing psychically encoded within it. "
        "While you are holding the crystal, you can use it as a spellcasting focus for your wizard spells, and you know the mage hand, mind sliver (appears in this book), and message cantrips if you don't already know them. "
        "The crystal has 3 charges, and it regains 1d3 expended charges daily at dawn. You can use the charges in the following ways while holding it: "
        "« If you spend 1 minute studying the information within the crystal, you can expend 1 charge to replace one of your prepared wizard spells with a different spell in the book. "
        "« When you cast a wizard spell, you can expend 1 charge to cast the spell without verbal, somatic, or material components of up to 100 gp value.")],
    'demonomicon-of-iggwilv': [('rep', ' DeEmMONOMICON of Icowitv', ''), ('rep', 'has the follow random', 'has the following random'), ('rep', 'mafic circle', 'magic circle')],
    'elemental-essence-shard': [('rep', 'if your attunement to itends', 'if your attunement to it ends'), ('rep', 'ona spell', 'on a spell')],
    'far-realm-shard': [('rep', ' Lert to RiGuT: Far REALM, Feywito, ANO SWADOWFELL SHARDS', ''), ('rep', 'Youcan use the shard asa', 'You can use the shard as a'), ('rep', 'Cha risma', 'Charisma')],
    'feywild-shard': [('cut', ' FuLMINATING TREATISE'), ('rep', 'concentra tion', 'concentration')],
    'fulminating-treatise': [('rep', 'energycrackles', 'energy crackle')],
    'heart-weavers-primer': [('rep', 'Ifyouspend', 'If you spend')],
    'libram-of-souls-and-flesh': [('rep', 'Ifyou spend', 'If you spend'), ('rep', 'youdeal', 'you deal')],
    'lubas-tarokka-of-souls': [('rep', " Lupa's TAROKKA OF SOULS", ''), ('rep', 'Soulsisa', 'Souls is a'), ('rep', 'But even for her, _ not all', 'But even for her, not all')],
    'outer-essence-shard': [('rep', " Nature's MANTLE", '')],
    'keycharm': [('end', ' Ps')],
    'orb-of-shielding': [('rep', ' OrB OF SHIELDING', '')],
    'illusionists-bracers': [('cut', ' Mizzium Mizzium is')],
    'mizzium-apparatus': [('tail', ' 1ST-LEVEL SPELLS', ' ' + SPELL_LEVEL_TABLES)],
    'voyager-staff': [('cut', ' > \\ —')],
    'bag-of-bounty': [('rep', "if yow're", "if you're")],
}
# Entries cut off at a page break (the rest of the text sits after the running head in the scan) and entries with art captions
# the first pass missed.
_EXTRA_OPS = {
    'sword-of-vengeance': [('rep', 'On a failed sa you must', 'On a failed save, you must'), ('endrep', 'damaged you until =',
        "damaged you until you drop to 0 hit points or it does, or until you can't reach the creature to make a melee attack against it. You can break the curse in the usual ways. "
        "Alternatively, casting banishment on the sword forces the vengeful spirit to leave it. The sword then becomes a +1 weapon with no other properties.")],
    'pariahs-shield': [('end', ' Mooomark Paint')],
    'bag-of-beans': [('end', ' Bac oF DEvOURING')],
    'cap-of-water-breathing': [('endrep', 'create a bubble of air', "create a bubble of air around your head. It allows you to breathe normally underwater. This bubble stays with you until you speak the command word again, the cap is removed, or you are no longer underwater.")],
    'efreeti-bottle': [('endrep', 'unoccupied space within', "unoccupied space within 30 feet of you. See the Monster Manual for the efreeti's statistics. The first time the bottle is opened, the DM rolls to determine what happens. "
        "d100 Effect 01-10 The efreeti attacks you. After fighting for 5 rounds, the efreeti disappears, and the bottle loses its magic. "
        "11-90 The efreeti serves you for 1 hour, doing as you command. Then the efreeti returns to the bottle, and a new stopper contains it. The stopper can't be removed for 24 hours. The next two times the bottle is opened, the same effect occurs. If the bottle is opened a fourth time, the efreeti escapes and disappears, and the bottle loses its magic. "
        "91-00 The efreeti can cast the wish spell three times for you. It disappears when it grants the final wish or after 1 hour, and the bottle loses its magic.")],
    'gem-of-seeing': [('rep', 'Fort next 10 minutes', 'For the next 10 minutes'), ('rep', 'w you peer', 'when you peer'), ('endrep', 'daily at da', 'daily at dawn.')],
    'hewards-handy-haversack': [('endrep', 'tears it, the', "tears it, the haversack ruptures and is destroyed. If the haversack is destroyed, its contents are lost forever, although an artifact always turns up again somewhere. "
        "If the haversack is turned inside out, its contents spill forth, unharmed, and the haversack must be put right before it can be used again. If a breathing creature is placed within the haversack, the creature can survive for up to 10 minutes, after which time it begins to suffocate. "
        "Placing the haversack inside an extradimensional space created by a bag of holding, portable hole, or similar item instantly destroys both items and opens a gate to the Astral Plane. The gate originates where the one item was placed inside the other. "
        "Any creature within 10 feet of the gate is sucked through it and deposited in a random location on the Astral Plane. The gate then closes. The gate is one-way only and can't be reopened.")],
    'talisman-of-pure-good': [('endrep', 'If the target is of evil', "If the target is of evil alignment, a flaming fissure opens under it. The target must succeed on a DC 20 Dexterity saving throw or fall into the fissure and be destroyed, leaving no remains. "
        "The fissure then closes, leaving no trace of its existence. When you expend the last charge, the talisman disperses into motes of golden light and is destroyed.")],
    'gloves-of-missile-snaring': [('end', ' GLoves oF Missile SNARING'), ('rep', 'reaction t reduce', 'reaction to reduce')],
    'goggles-of-night': [('end', ' GoGGLes oF Nicur'), ('rep', 'already have darkvision. wearing', 'already have darkvision, wearing')],
    'necklace-of-prayer-beads': [('end', ' OatHBow'), ('rep', 'd20_~—iBead of...', 'd20 Bead of...'), ('rep', '7-12. Curing', '7-12 Curing')],
    'staff-of-the-woodlands': [('end', ' Sun Biave')],
    'staff-of-thunder-and-lightning': [('endrep', ' SToNe oF Gooo Luck = OF THUNDER m@ LIGHTNING', " Lightning. When you hit with a melee attack using the staff, you can cause the target to take an extra 2d6 lightning damage. "
        "Thunder. When you hit with a melee attack using the staff, you can cause the staff to emit a crack of thunder, audible out to 300 feet. The target you hit must succeed on a DC 17 Constitution saving throw or become stunned until the end of your next turn. "
        "Lightning Strike. You can use an action to cause a bolt of lightning to leap from the staff's tip in a line that is 5 feet wide and 120 feet long. Each creature in that line must make a DC 17 Dexterity saving throw, taking 9d6 lightning damage on a failed save, or half as much damage on a successful one. "
        "Thunderclap. You can use an action to cause the staff to issue a deafening thunderclap, audible out to 600 feet. Each creature within 60 feet of you (not including you) must make a DC 17 Constitution saving throw. On a failed save, a creature takes 2d6 thunder damage and becomes deafened for 1 minute. On a successful save, a creature takes half damage and isn't deafened. "
        "Thunder and Lightning. You can use an action to use the Lightning Strike and Thunderclap properties at the same time. Doing so doesn't expend the daily use of those properties, only the use of this one.")],
    'wand-of-magic-missiles': [('end', ' WAND OF MaGic MissiLes')],
    'staff-of-frost': [('rep', 'hold STAFF OF this staff. Faosy The', 'hold this staff. The'), ('rep', 'you can use. an action', 'you can use an action')],
    'instrument-of-the-bards': [('rep', 'without being attuned My . to it', 'without being attuned to it'), ('rep', 'saving throw or Uy take', 'saving throw or take'), ('rep', 'psychic damage. Ky es You can use', 'psychic damage. You can use'),
                                ('rep', 'and cast ] A] NES SEZBY one of its spells', 'and cast one of its spells'), ('rep', 'has been used to : Yi " frst. } cast a spell', 'has been used to cast a spell'),
                                ('rep', 'again until j ; : ; the next dawn', 'again until the next dawn')],
    'carpet-of-flying': [('rep', '400 |b.', '400 lb.'), ('rep', '600 |b.', '600 lb.'), ('rep', '200 Ib.', '200 lb.'), ('rep', '800 Ib.', '800 lb.')],
    'candle-of-invocation': [('rep', 'd20~— Alignment', 'd20 Alignment')],
    'horn-of-valhalla': [('rep', 'd100 ~— Horn Type', 'd100 Horn Type')],
    'iron-flask': [('rep', 'd100 = Contents', 'd100 Contents'), ('rep', '73-74 = Djinni', '73-74 Djinni')],
    'quaals-feather-token': [('rep', 'd100 ~—- Feather Token', 'd100 Feather Token')],
    'ring-of-resistance': [('rep', '10 ~=Thunder', '10 Thunder')],
    'robe-of-the-archmagi': [('rep', 'Armor Class i= 15', 'Armor Class is 15')],
    'robe-of-useful-items': [('rep', 'd100_— Patch', 'd100 Patch')],
    'rod-of-alertness': [('rep', 'use an action — to cast', 'use an action to cast')],
    'sphere-of-annihilation': [('rep', 'di00_—s- Result', 'd100 Result')],
    'tome-of-leadership-and-influence': [('rep', 'loses i= magic', 'loses its magic')],
    'crook-of-rao': [('rep', 'toarandom', 'to a random')],
    'eldritch-claw-tattoo': [('rep', "your space. ' Magical", 'your space. Magical')],
    'atlas-of-endless-horizons': [('rep', "prepared ' wizard", 'prepared wizard')],
    'alchemical-compendium': [('rep', 'If youspend', 'If you spend')],
    'duplicitous-manuscript': [('rep', 'If youspend', 'If you spend')],
    'wand-of-paralysis': [('end', ' Wand OF Paralysis')],
    'wand-of-polymorph': [('end', ' Wane of Secrets')],
    'cloak-of-many-fashions': [('end', ' > > S <a Th Ps: area ; { ee _—')],
    'instrument-of-illusions': [('end', ' 4')],
    'ruby-of-the-war-mage': [('end', ' ms — >= sS ——— =')],
    'talking-doll': [('end', ' »')],
    'speaking-stone': [('end', ' ProstHeric Limes (Arm) re.')],
    'elemental-essence-shard': [('rep', 'ELEMENTAL ESSENCE SHARDS d4_—_— Property', 'Elemental Essence Shards d4 Property'), ('rep', 'd4_—_— Property', 'd4 Property')],
    'outer-essence-shard': [('rep', 'Outer ESSENCE SHARDS d4_—— Property', 'Outer Essence Shards d4 Property'), ('rep', 'd4_—— Property', 'd4 Property')],
    'guild-signet': [('rep', 'GUILD SIGNET SPELLS', 'Guild Signet Spells')],
}
for _id, _ops in _EXTRA_OPS.items():
    CLEAN_OPS[_id] = CLEAN_OPS.get(_id, []) + _ops
# The Extraplanar Reversal table came out as detached range and result columns. Rebuilt from the Tasha's text: the 61-70 range
# shares a line with the barbed devils row, the other three ranges (26-45, 46-60, 71-80) take the remaining rows in order.
CLEAN_OPS['crook-of-rao'] += [('span', ' EXTRAPLANAR REVERSAL d100 Effect', " Iggwilv's Curse. When the Crook",
    " d100 Effect 1-25 A portal to a random plane opens. The portal closes after 5 minutes. 26-45 2d4 imps and 2d4 quasits appear. 46-60 1d8 succubi/incubi appear. "
    "61-70 1d10 barbed devils and 1d10 vrocks appear. 71-80 1 arcanoloth, 1 night hag, and 1 rakshasa appear. 81-85 1 ice devil and 1 marilith appear. "
    "86-90 1 balor and 1 pit fiend appear. At the DM's discretion, a portal opens into the presence of an archdevil or demon lord instead, then closes after 5 minutes. "
    "91-00 Iggwilv's Curse (see the Iggwilv's Curse property).")]
# Whole-description replacements for entries the scan cannot be repaired piecemeal (the rope's text is interleaved with
# the Scroll of Protection, Saddle of the Cavalier, Scarab of Protection and Sending Stones columns; the wand's d100 table
# came out as separate range and effect columns). Text is the DMG's.
WAND_OF_WONDER_TABLE = [
    ('01-05', 'You cast slow.'), ('06-10', 'You cast faerie fire.'),
    ('11-15', 'You are stunned until the start of your next turn, believing something awesome just happened.'),
    ('16-20', 'You cast gust of wind.'),
    ('21-25', "You cast detect thoughts on the target you chose. If you didn't target a creature, you instead take 1d6 psychic damage."),
    ('26-30', 'You cast stinking cloud.'),
    ('31-33', 'Heavy rain falls in a 60-foot radius centered on the target. The area becomes lightly obscured. The rain falls until the start of your next turn.'),
    ('34-36', "An animal appears in the unoccupied space nearest the target. The animal isn't under your control and acts as it normally would. Roll a d100 to determine which animal appears. On a 01-25, a rhinoceros appears; on a 26-50, an elephant appears; and on a 51-100, a rat appears. See the Monster Manual for the animal's statistics."),
    ('37-46', 'You cast lightning bolt.'),
    ('47-49', 'A cloud of 600 oversized butterflies fills a 30-foot radius centered on the target. The area becomes heavily obscured. The butterflies remain for 10 minutes.'),
    ('50-53', "You enlarge the target as if you had cast enlarge/reduce. If the target can't be affected by that spell or if you didn't target a creature, you become the target."),
    ('54-58', 'You cast darkness.'),
    ('59-62', 'Grass grows on the ground in a 60-foot radius centered on the target. If grass is already there, it grows to ten times its normal size and remains overgrown for 1 minute.'),
    ('63-65', "An object of the DM's choice disappears into the Ethereal Plane. The object must be neither worn nor carried, within 120 feet of the target, and no larger than 10 feet in any dimension."),
    ('66-69', 'You shrink yourself as if you had cast enlarge/reduce on yourself.'),
    ('70-79', 'You cast fireball.'), ('80-84', 'You cast invisibility on yourself.'),
    ('85-87', 'Leaves grow from the target. If you chose a point in space as the target, leaves sprout from the creature nearest to that point. Unless they are picked off, the leaves turn brown and fall off after 24 hours.'),
    ('88-90', "A stream of 1d4 x 10 gems, each worth 1 gp, shoots from the wand's tip in a line 30 feet long and 5 feet wide. Each gem deals 1 bludgeoning damage, and the total damage of the gems is divided equally among all creatures in the line."),
    ('91-95', 'A burst of colorful shimmering light extends from you in a 30-foot radius. You and each creature in the area that can see must succeed on a DC 15 Constitution saving throw or become blinded for 1 minute. A creature can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.'),
    ('96-97', "The target's skin turns bright blue for 1d10 days. If you chose a point in space, the creature nearest to that point is affected."),
    ('98-00', "If you targeted a creature, it must make a DC 15 Constitution saving throw. If you didn't target a creature, you become the target and must make the saving throw. If the saving throw fails by 5 or more, the target is instantly petrified. On any other failed save, the target is restrained and begins to turn to stone. While restrained in this way, the target must repeat the saving throw at the end of its next turn, becoming petrified on a failure or ending the effect on a success. The petrification lasts until the target is freed by the greater restoration spell or similar magic."),
]
DESCRIPTION_FIX.update({
    'ring-of-elemental-command': "This ring is linked to one of the four Elemental Planes. The DM chooses or randomly determines the linked plane. While wearing this ring, you have advantage on attack rolls against elementals from the linked plane, and they have disadvantage on attack rolls against you. In addition, you have access to properties based on the linked plane. "
        "The ring has 5 charges. It regains 1d4 + 1 expended charges daily at dawn. Spells cast from the ring have a save DC of 17. "
        "Ring of Air Elemental Command. You can expend 2 of the ring's charges to cast dominate monster on an air elemental. In addition, when you fall, you descend 60 feet per round and take no damage from falling. You can also speak and understand Auran. "
        "If you help slay an air elemental while attuned to the ring, you gain access to the following additional properties: \u2022 You have resistance to lightning damage. \u2022 You have a flying speed equal to your walking speed and can hover. "
        "\u2022 You can cast the following spells from the ring, expending the necessary number of charges: chain lightning (3 charges), gust of wind (2 charges), or wind wall (1 charge). "
        "Ring of Earth Elemental Command. You can expend 2 of the ring's charges to cast dominate monster on an earth elemental. In addition, you can move in difficult terrain that is composed of rubble, rocks, or dirt as if it were normal terrain. You can also speak and understand Terran. "
        "If you help slay an earth elemental while attuned to the ring, you gain access to the following additional properties: \u2022 You have resistance to acid damage. "
        "\u2022 You can move through solid earth or rock as if those areas were difficult terrain. If you end your turn there, you are shunted out to the nearest unoccupied space you last occupied. "
        "\u2022 You can cast the following spells from the ring, expending the necessary number of charges: stone shape (2 charges), stoneskin (3 charges), or wall of stone (3 charges). "
        "Ring of Fire Elemental Command. You can expend 2 of the ring's charges to cast dominate monster on a fire elemental. In addition, you have resistance to fire damage. You can also speak and understand Ignan. "
        "If you help slay a fire elemental while attuned to the ring, you gain access to the following additional properties: \u2022 You are immune to fire damage. "
        "\u2022 You can cast the following spells from the ring, expending the necessary number of charges: burning hands (1 charge), fireball (2 charges), and wall of fire (3 charges). "
        "Ring of Water Elemental Command. You can expend 2 of the ring's charges to cast dominate monster on a water elemental. In addition, you can stand on and walk across liquid surfaces as if they were solid ground. You can also speak and understand Aquan. "
        "If you help slay a water elemental while attuned to the ring, you gain access to the following additional properties: \u2022 You can breathe underwater and have a swimming speed equal to your walking speed. "
        "\u2022 You can cast the following spells from the ring, expending the necessary number of charges: create or destroy water (1 charge), control water (3 charges), ice storm (2 charges), or wall of ice (3 charges).",
    'sun-blade': "This item appears to be a longsword hilt. While grasping the hilt, you can use a bonus action to cause a blade of pure radiance to spring into existence, or make the blade disappear. While the blade exists, this magic longsword has the finesse property. "
                 "If you are proficient with shortswords or longswords, you are proficient with the sun blade. You gain a +2 bonus to attack and damage rolls made with this weapon, which deals radiant damage instead of slashing damage. When you hit an undead with it, that target takes an extra 1d8 radiant damage. "
                 "The sword's luminous blade emits bright light in a 15-foot radius and dim light for an additional 15 feet. The light is sunlight. While the blade persists, you can use an action to expand or reduce its radius of bright and dim light by 5 feet each, to a maximum of 30 feet each or a minimum of 10 feet each.",
    'rope-of-entanglement': "This rope is 30 feet long and weighs 3 pounds. If you hold one end of the rope and use an action to speak its command word, the other end darts forward to entangle a creature you can see within 20 feet of you. The target must succeed on a DC 15 Dexterity saving throw or become restrained. "
                            "You can release the creature by using a bonus action to speak a second command word. A target restrained by the rope can use an action to make a DC 15 Strength or Dexterity check (target's choice). On a success, the creature is no longer restrained by the rope. "
                            "The rope has AC 20 and 20 hit points. It regains 1 hit point every 5 minutes as long as it has at least 1 hit point. If the rope drops to 0 hit points, it is destroyed.",
    'wand-of-wonder': "This wand has 7 charges. While holding it, you can use an action to expend 1 of its charges and choose a target within 120 feet of you. The target can be a creature, an object, or a point in space. Roll d100 and consult the following table to discover what happens. "
                      "If the effect causes you to cast a spell from the wand, the spell's save DC is 15. If the spell normally has a range expressed in feet, its range becomes 120 feet if it isn't already. If an effect covers an area, you must center the spell on and include the target. "
                      "If an effect has multiple possible subjects, the DM randomly determines which ones are affected. The wand regains 1d6 + 1 expended charges daily at dawn. If you expend the wand's last charge, roll a d20. On a 1, the wand crumbles into dust and is destroyed. d100 Effect "
                      + ' '.join(f'{r} {t}' for r, t in WAND_OF_WONDER_TABLE),
})


def clean_description(item_id, text):
    """Strips scan furniture from one description (see CLEAN_OPS). Idempotent; clean text comes back unchanged."""
    text = PAGE_HEAD_RE.sub(' ', text).rstrip()
    text = re.sub(r'\s{2,}', ' ', text)
    for rx, repl in OCR_SLIPS:
        text = rx.sub(repl, text)
    for op in CLEAN_OPS.get(item_id, []):
        if op[0] == 'rep':
            text = text.replace(op[1], op[2])
        elif op[0] == 'cut':
            if op[1] in text:
                text = text[:text.index(op[1])]
        elif op[0] == 'tail':
            if op[1] in text:
                text = text[:text.index(op[1])] + op[2]
        elif op[0] == 'span':
            a = text.find(op[1])
            b = text.find(op[2], a) if a >= 0 else -1
            if b >= 0:
                text = text[:a] + op[3] + text[b:]
        elif op[0] == 'end':
            text = text.removesuffix(op[1])
        elif op[0] == 'endrep':
            if text.endswith(op[1]):
                text = text[:-len(op[1])] + op[2]
        else:
            a = text.find(op[1])
            b = text.find(op[2], a) if a >= 0 else -1
            if b >= 0:
                text = text[:a] + text[b:]
    for rx, repl in BULLET_RES:
        text = rx.sub(repl, text)
    return text.strip()


def fix_attunement(item):
    """Moves a leading "(requires attunement ...)" off the description onto attunement/attunementReq and unbreaks hyphenated
    requirements ("war- forged"). Returns a new dict; idempotent."""
    item = dict(item)
    m = ATTUNE_PREFIX_RE.match(item['description'])
    if m.end():
        item['description'] = item['description'][m.end():]
        if '(requires attunement' in m.group(0):
            item['attunement'] = True
        if m.group(1):
            item['attunementReq'] = m.group(1).strip()
    if item.get('attunementReq'):
        item['attunementReq'] = re.sub(r'(?<=\w)- (?=[a-z])', '', item['attunementReq'])
    return item


WEAPON_BONUS_RE = re.compile(r'(?<![\w+])\+(\d) (?:bonus to attack and damage|weapon\b)|acting as a \+(\d) weapon', re.I)
ARMOR_BONUS_RE = re.compile(r'\+(\d) bonus to (?:AC|Armor Class)(?! for every)', re.I)


def clean_type(t):
    if t.startswith('Rod.'):
        return 'Rod'
    return TYPE_FIX.get(t, t)


def bonus_of(item, kind):
    if item['id'] in NO_BONUS:
        return None
    m = (WEAPON_BONUS_RE if kind == 'weapons' else ARMOR_BONUS_RE).search(item['description'])
    return int(next(g for g in m.groups() if g)) if m else None


def _magic(item, itype, bonus, generic):
    """The magic fields in file order (`attunement` only when true)."""
    d = {'rarity': item['rarity'], 'itemType': itype}
    if item['attunement']:
        d['attunement'] = True
    if item.get('attunementReq'):
        d['attunementReq'] = item['attunementReq']
    if bonus:
        d['bonus'] = bonus
    if generic:
        d['generic'] = True
    d['description'] = item['description']
    if item.get('book'):
        d['book'] = item['book']
    return d


def route(item, base):
    """-> (list name, entry). `base` is {'weapons': {id: def}, 'armor': {...}} of the plain items."""
    item = fix_attunement({**item, 'description': DESCRIPTION_FIX.get(item['id']) or clean_description(item['id'], item['description'])})
    itype = clean_type(item['itemType'])
    head = {'id': item['id'], 'name': item['name']}
    m = re.match(r'(weapon|armor)\s*\((.*)\)\s*$', itype, re.I)
    inner = m.group(2).strip().lower() if m else ''
    if not m or inner in ('arrow', 'any ammunition'):
        return 'gear', {**head, 'cost': '', 'weight': 0, **_magic(item, itype, None, False)}
    kind = 'weapons' if m.group(1).lower() == 'weapon' else 'armor'
    bid = BASE_ALIAS.get(inner, re.sub(r'[^a-z0-9]+', '-', inner).strip('-'))
    plain = base[kind].get(bid)
    generic = plain is None
    bonus = bonus_of(item, kind)
    if kind == 'weapons':
        stats = ({'cost': '', 'damage': '', 'damageType': '', 'weight': 0, 'properties': [], 'category': ''} if generic else
                 {'cost': '', **{k: plain[k] for k in ('damage', 'damageType', 'weight', 'properties', 'category')}})  # mastery stays with the plain weapon: it is chosen by weapon id
        for prop in EXTRA_PROPERTIES.get(item['id'], []):
            if prop not in stats['properties']:
                stats['properties'] = [*stats['properties'], prop]
        if item['id'] in DAMAGE_TYPE:
            stats['damageType'] = DAMAGE_TYPE[item['id']]
    else:
        stats = ({'type': 'light', 'cost': '', 'ac': 0, 'dexCap': None, 'strReq': 0, 'stealthDisadv': False, 'weight': 0} if generic else
                 {'type': plain['type'], 'cost': '', **{k: plain[k] for k in ('ac', 'dexCap', 'strReq', 'stealthDisadv', 'weight')}})
    return kind, {**head, **stats, **_magic(item, itype, bonus, generic)}


def route_all(items, base):
    """Routes many items, splitting the "+1, +2, or +3" families. -> {'weapons': [], 'armor': [], 'gear': []}."""
    out = {'weapons': [], 'armor': [], 'gear': []}
    for it in items:
        if it['id'] in SPLITS:
            name, idfmt, steps = SPLITS[it['id']]
            for n, rarity in steps:
                it2 = {**it, 'id': idfmt.format(n=n), 'name': f'{name}, +{n}', 'rarity': rarity, 'attunement': it['id'].startswith('wand'),
                       'description': SPLIT_TEXT[it['id']].format(n=n)}
                if it['id'].startswith('wand'):
                    it2['attunementReq'] = 'by a spellcaster'
                    it2['itemType'] = 'Wand'
                kind, e = route(it2, base)
                out[kind].append(e)
            continue
        kind, e = route(it, base)
        out[kind].append(e)
    return out


def known_ids(items_json):
    """Every id in items.json plus the ids of the "+1, +2, or +3" originals once split, so a re-run skips them."""
    ids = {x['id'] for k in ('weapons', 'armor', 'gear') for x in items_json[k]}
    ids |= {orig for orig, (_, idfmt, steps) in SPLITS.items() if all(idfmt.format(n=n) in ids for n, _ in steps)}
    return ids
