export const BOT_CLUES = [
  'A memory you almost forgot',
  'Quiet before the storm',
  'Follow the golden thread',
  'Between two worlds',
  'A secret hiding in plain sight',
  'Midnight daydream',
  'Where the road disappears',
  'Too fragile to hold',
  'An unexpected visitor',
  'Echoes of childhood',
  'The door left ajar',
  'Floating above the noise',
  'Lost in translation',
  'A small spark in the dark',
  'Waiting for the tide',
  'Out of place, yet right at home',
  'Wish upon a falling lantern',
  'The calm after midnight',
  'A map to nowhere',
  'Borrowed wings',
  'The clock that forgot to strike',
  'Footprints in stardust',
  'Letters never sent',
  'A bridge made of whispers',
] as const;

export const FALLBACK_CLUE_MODIFIERS = [
  'Quiet',
  'Distant',
  'Borrowed',
  'Paper',
  'Silver',
  'Velvet',
  'Forgotten',
  'Unspoken',
  'Drifting',
  'Lantern',
  'Midnight',
  'Hollow',
] as const;

export const FALLBACK_CLUE_NOUNS = [
  'horizon',
  'compass',
  'lullaby',
  'threshold',
  'passage',
  'mirage',
  'keepsake',
  'harbor',
  'echo',
  'parable',
  'solstice',
  'silhouette',
] as const;

export const STOP_WORDS = new Set([
  'a', 'an', 'the', 'of', 'in', 'on', 'at', 'to', 'for', 'with', 'by', 'from',
  'and', 'or', 'but', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'that', 'this', 'these', 'those', 'it', 'its', 'as', 'into', 'onto', 'about',
  'over', 'under', 'through', 'between', 'not', 'no', 'nor', 'so', 'too', 'very',
  'just', 'your', 'my', 'our', 'their', 'his', 'her', 'you', 'we', 'they',
  'he', 'she', 'who', 'what', 'where', 'when', 'how', 'all', 'some', 'one',
  'yet', 'still', 'upon', 'than', 'then',
]);

export const NON_PLURAL_S_WORDS = new Set([
  'chaos', 'cosmos', 'ethos', 'pathos', 'mythos', 'logos', 'atlas', 'canvas',
  'genius', 'radius', 'pegasus', 'colossus', 'nexus', 'exodus', 'versus',
  'iris', 'axis', 'paris', 'atlantis', 'solaris', 'polaris', 'chrysalis',
  'trellis', 'metropolis', 'mantis', 'ibis', 'debris', 'news', 'series',
  'species', 'lens', 'woods',
]);

export const IRREGULAR_PLURALS = new Set([
  'children', 'people', 'men', 'women', 'feet', 'teeth', 'mice', 'geese',
]);

export const NON_GERUND_ING_WORDS = new Set([
  'thing', 'king', 'ring', 'wing', 'spring', 'string', 'morning', 'evening',
  'ceiling', 'building', 'wedding', 'blessing', 'nothing', 'everything',
  'something', 'anything', 'offspring', 'darling', 'sterling', 'lightning',
  'sibling', 'homecoming',
]);

export const GERUND_FOLLOWING_PARTICLES = new Set([
  'up', 'down', 'out', 'in', 'on', 'off', 'away', 'back', 'go', 'together',
  'alone', 'within', 'someone', 'home', 'still', 'free', 'high', 'low',
  'forward', 'apart', 'closer',
]);

export const TRANSITIVE_GERUNDS = new Set([
  'chasing', 'tracking', 'seeking', 'carrying', 'climbing', 'gathering',
  'hiding', 'counting', 'leaving', 'missing', 'making', 'keeping', 'finding',
  'holding', 'building', 'breaking', 'crossing', 'catching', 'losing',
  'learning', 'forgetting', 'remembering', 'tending', 'weaving', 'planting',
  'mending', 'sharing', 'giving', 'taking', 'saving', 'facing', 'playing',
  'telling', 'watching', 'reading', 'writing', 'choosing', 'laying', 'packing',
  'protecting', 'guarding', 'cradling', 'taming', 'escaping', 'embracing',
  'releasing', 'navigating', 'measuring', 'exploring', 'discovering',
  'rebuilding', 'untangling', 'preserving', 'honoring', 'celebrating',
  'welcoming', 'inviting', 'following', 'defying', 'accepting', 'trusting',
  'questioning', 'imagining', 'forgiving', 'witnessing', 'balancing',
  'bridging', 'anchoring', 'sheltering', 'nurturing', 'awakening',
  'transforming', 'outgrowing', 'overcoming', 'surrendering', 'wandering',
  'daydreaming', 'mourning', 'worldbuilding',
]);

export const ABSTRACT_NOUN_WORDS = new Set([
  'hope', 'love', 'peace', 'time', 'fate', 'joy', 'sorrow', 'grief', 'fear',
  'grace', 'pride', 'greed', 'mercy', 'magic', 'wonder', 'memory', 'warmth',
  'wealth', 'comfort', 'order', 'chaos', 'trust', 'faith', 'truth', 'beauty',
  'safety', 'power', 'glory', 'destiny', 'mystery', 'harmony', 'alchemy',
  'nostalgia', 'melancholy', 'paranoia', 'ephemera', 'wanderlust', 'teamwork',
  'hygge', 'kintsugi', 'survival', 'escape', 'courage', 'marriage', 'heritage',
  'nature', 'pleasure', 'leisure', 'pressure', 'failure', 'rapture', 'culture',
  'discipline', 'music', 'weather', 'perspective', 'legacy', 'luxury', 'duty',
  'envy', 'luck', 'rest', 'sleep', 'play', 'work', 'art', 'life', 'death',
  'light', 'shadow', 'night', 'winter', 'summer', 'spring', 'autumn', 'rain',
  'snow', 'fire', 'water', 'air', 'earth', 'history', 'poetry', 'drama',
  'comedy', 'tragedy', 'irony', 'satire', 'myth', 'folklore', 'knowledge',
  'adventure', 'rivalry', 'ancestry', 'mastery', 'discovery', 'synesthesia',
  'suspense', 'longing', 'awe', 'triumph', 'danger', 'news',
]);

export const PROPER_OR_SPECIAL_THEMES = new Set([
  'aladdin', 'magritte', 'pinocchio', 'rumpelstiltskin', 'narnia', 'thumbelina',
  'nevermore', 'patronus', 'stargate', 'checkmate', 'all-seeing', 'adrift',
  'bittersweet', 'homeward bound', 'young at heart', 'long distance',
  'escape reality', 'huckleberry finn', 'mother nature', 'worlds apart',
  'opposites attract',
]);

export const SKIP_MOOD_WORDS = new Set([
  'fairytale', 'fairy-tale', 'longing', 'coastal', 'elemental',
]);

export const UNCOUNTABLE_OR_SKIP_KEYWORDS = new Set([
  'snow', 'rain', 'mist', 'fog', 'water', 'ice', 'sand', 'dust', 'grass',
  'moss', 'fire', 'smoke', 'steam', 'light', 'sunlight', 'moonlight',
  'starlight', 'darkness', 'night', 'dawn', 'dusk', 'twilight', 'winter',
  'summer', 'autumn', 'weather', 'wind', 'air', 'gold', 'silver', 'brass',
  'copper', 'bronze', 'iron', 'wood', 'stone', 'marble', 'glass', 'paper',
  'silk', 'velvet', 'lace', 'wool', 'ink', 'paint', 'clockwork', 'machinery',
  'architecture', 'furniture', 'treasure', 'nature', 'space', 'time', 'balance',
  'indigo', 'crimson', 'turquoise', 'amber', 'emerald', 'violet', 'glow',
  'rust', 'heights', 'woods', 'venice', 'vintage', 'palette', 'sky', 'horizon',
  'silhouette', 'atmosphere', 'background', 'scenery', 'landscape', 'contrast',
  'symmetry', 'reflection', 'interior', 'exterior',
]);

// Semantic concept clusters so abstract human clues match thematically related cards instead of scoring 0.
export const CONCEPT_GROUPS: readonly (readonly string[])[] = [
  ['dream', 'sleep', 'surreal', 'inception', 'labyrinth', 'maze', 'illusion', 'mirage', 'subconscious', 'spiral', 'daydream', 'slumber', 'vision', 'fantasy', 'ethereal', 'reverie'],
  ['flight', 'fly', 'wing', 'icarus', 'sky', 'cloud', 'heaven', 'stairway', 'ascend', 'climb', 'ladder', 'soar', 'bird', 'feather', 'balloon', 'height', 'angel', 'celestial', 'float', 'airy', 'hubris'],
  ['time', 'clock', 'watch', 'hourglass', 'memory', 'nostalgia', 'deja', 'past', 'history', 'fleeting', 'ephemera', 'timeless', 'undo', 'ctrl', 'rewind', 'repeat', 'loop', 'echo', 'vintage', 'ancient', 'aged'],
  ['morning', 'monday', 'dawn', 'sunrise', 'awake', 'routine', 'beginning', 'coffee', 'teacup', 'fresh'],
  ['sunset', 'dusk', 'twilight', 'golden', 'hour', 'evening', 'amber', 'glow', 'warmth', 'horizon', 'sunlight', 'radiant'],
  ['midnight', 'night', 'moon', 'star', 'dark', 'lantern', 'candle', 'lamp', 'oil', 'vigil', 'shadow', 'nocturnal', 'starlight', 'moonlight'],
  ['mask', 'disguise', 'deception', 'imposter', 'syndrome', 'trojan', 'truman', 'show', 'stage', 'theatre', 'curtain', 'spotlight', 'actor', 'performance', 'facade', 'pretend', 'secret', 'hidden', 'trap', 'ambush'],
  ['mirror', 'reflection', 'twin', 'double', 'duality', 'symmetry', 'shadow', 'opposite', 'echo', 'split', 'identity', 'self'],
  ['fate', 'destiny', 'luck', 'chance', 'fortune', 'chaos', 'murphy', 'law', 'accident', 'misfortune', 'domino', 'butterfly', 'effect', 'cascade', 'ripple', 'consequence', 'dice', 'gamble', 'unpredictable'],
  ['fragile', 'delicate', 'card', 'house', 'tower', 'collapse', 'precarious', 'balance', 'glass', 'paper', 'brittle', 'fall', 'crumble', 'ruin'],
  ['pandora', 'box', 'chest', 'curiosity', 'mystery', 'secret', 'forbidden', 'unlock', 'key', 'door', 'portal', 'threshold', 'rabbit', 'white', 'hare', 'wonderland', 'burrow', 'fairytale', 'magic', 'enchant', 'wonder', 'myth', 'riddle'],
  ['paradox', 'catch', '22', 'dilemma', 'trap', 'cage', 'puzzle', 'jigsaw', 'labyrinth', 'maze', 'impossible', 'knot', 'tangle', 'stuck', 'circle'],
  ['ship', 'theseus', 'boat', 'sailboat', 'vessel', 'sail', 'voyage', 'journey', 'ocean', 'sea', 'harbor', 'compass', 'wander', 'adventure', 'escape', 'drift', 'lighthouse', 'tide', 'wave'],
  ['bridge', 'burn', 'farewell', 'goodbye', 'leave', 'depart', 'parting', 'sever', 'cross', 'ending', 'finale', 'swan', 'elegy', 'passing', 'letting'],
  ['fire', 'flame', 'burn', 'heat', 'fry', 'pan', 'ember', 'ash', 'spark', 'peril', 'danger', 'storm', 'lightning', 'tempest', 'trial', 'fierce'],
  ['music', 'song', 'melody', 'harmony', 'rhapsody', 'bohemian', 'opera', 'symphony', 'concert', 'violin', 'piano', 'instrument', 'note', 'rhythm', 'dance', 'ballet', 'lullaby', 'voice', 'chorus', 'swan', 'art', 'poetry', 'lyrical'],
  ['hope', 'silver', 'lining', 'optimism', 'rainbow', 'gleam', 'light', 'comfort', 'sanctuary', 'shelter', 'cozy', 'home', 'warmth', 'peace', 'serene', 'tranquil', 'gentle', 'calm', 'bliss', 'joy', 'elation', 'happy', 'nine'],
  ['wind', 'second', 'breeze', 'gust', 'breath', 'renewal', 'rebirth', 'resilience', 'courage', 'strength', 'persevere', 'revival', 'bloom', 'sprout', 'spring', 'growth', 'transform', 'metamorphosis', 'rebuild'],
  ['envy', 'greener', 'grass', 'meadow', 'pasture', 'fence', 'fomo', 'longing', 'yearning', 'desire', 'missing', 'solitude', 'lonely', 'alone', 'isolated', 'wistful', 'melancholy', 'sorrow', 'bittersweet', 'poignant', 'outside', 'window', 'distant'],
  ['greed', 'temptation', 'excess', 'bite', 'chew', 'appetite', 'feast', 'hunger', 'ambition', 'overwhelm', 'burden', 'heavy', 'treasure', 'gold', 'crown', 'opulent', 'luxury'],
  ['giant', 'huge', 'colossal', 'elephant', 'room', 'tiny', 'miniature', 'small', 'scale', 'oversized', 'awkward', 'obvious', 'silence', 'quiet', 'unspoken', 'interior'],
  ['stitch', 'thread', 'sew', 'needle', 'mend', 'repair', 'weave', 'tapestry', 'ribbon', 'fabric', 'knit', 'craft', 'patience', 'careful', 'kintsugi', 'fix'],
  ['forest', 'wood', 'tree', 'oak', 'garden', 'flower', 'wildflower', 'blossom', 'petal', 'leaf', 'vine', 'moss', 'nature', 'earth', 'wild', 'meadow', 'root', 'branch'],
  ['winter', 'snow', 'ice', 'frost', 'frozen', 'cold', 'autumn', 'fall', 'rain', 'mist', 'fog', 'weather', 'season'],
  ['child', 'childhood', 'innocence', 'playful', 'toy', 'dollhouse', 'carousel', 'carnival', 'circus', 'whimsical', 'storybook', 'book', 'library', 'page', 'story', 'imagination', 'wonder', 'curious', 'dreamer'],
  ['love', 'romance', 'romantic', 'heart', 'rose', 'tender', 'intimate', 'affection', 'warm', 'embrace', 'together', 'companion', 'bond', 'devotion', 'sweet'],
];
